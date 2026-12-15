import { PAGE_SIZE } from '../../api/pageSize';
import './PinPage.scss';
import {
    resolveImageUrl,
    resolveAvatarUrl,
    DEFAULT_AVATAR_URL
} from '../../api/user';
import {
    addPinsToBoard,
    fetchMyDesks,
    fetchBoardPreview,
    createPinComment,
    fetchPinById,
    fetchPinComments,
    fetchPinLikesStatistics,
    fetchPins,
    setPinLiked,
    updatePin,
    deletePin,
} from '../../api/user';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { Comment as CommentComponent } from '../../components/Comment/Comment';
import { Header } from '../../components/Header/Header';
import { bindSubscriptionButton } from '../../components/SubscriptionButton/bindSubscriptionButton';
import template from './PinPage.hbs';
import type { Comment, LikeStatistics, Pin, PinCursor } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage, isApiError } from '../../utils/errors';
const COMMENTS_UNAVAILABLE = 'Чатик пока не работает, но скоро будет :P';

async function copyToClipboard(text: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch { /* fallback ниже */ }
    }
    const input = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    if (!ok) throw new Error('copy failed');
}


/** Страница просмотра одного пина. */
export class PinPage {
    private pinColumns = new PinColumns();
    private mobileLayout = window.matchMedia('(max-width: 1024px)');
    private pageEvents = new AbortController();
    router?: Router;
    pinId: string;
    pin: Pin | null;
    element: DomRoot | null;
    header: Header | null;
    loadingTimer: ReturnType<typeof setTimeout> | null;
    isDestroyed: boolean;
    interactions: Pick<LikeStatistics, 'is_liked' | 'likes_count'>;
    comments: Comment[];
    recommendationsObservers: IntersectionObserver[];
    /**
     * @param {string|number} pinId
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router]
     */
    constructor(pinId: string | number, { router }: { router?: Router } = {}) {
        this.pinId = String(pinId);
        this.router = router;
        this.pin = null;
        this.element = null;
        this.header = null;
        this.loadingTimer = null;
        this.isDestroyed = false;
        this.interactions = { is_liked: false, likes_count: 0 };
        this.comments = [];
        this.recommendationsObservers = [];
    }

    render() {
        const backUrl = this.router?.getBackUrl('/home') || '/home';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({ backUrl, createBoardUrl: `/create-board?pinId=${encodeURIComponent(this.pinId)}` });
        this.element = wrapper.firstElementChild as DomRoot;
        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        this.setupEvents();
        this.loadData();
        return this.element;
    }

    /** Загружает данные пина с сервера. */
    async loadData() {
        this.loadingTimer = setTimeout(() => {
            this.element?.querySelector('#pinLoading')?.removeAttribute('hidden');
        }, 600);

        try {
            this.pin = await fetchPinById(this.pinId);
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.renderPin();
            const authorId = this.pin.author?.user_id || this.pin.creator_id;
            const subscribeButton = this.element.querySelector<HTMLButtonElement>(
                '[data-action="subscribe"]'
            );

            if (authorId && subscribeButton) {
                bindSubscriptionButton({
                    authorId: String(authorId),
                    button: subscribeButton,
                    errorMessage: this.element.querySelector('#pinSubscribeError'),
                    initialSubscribed: this.pin.author?.is_subscribed,
                    router: this.router,
                    signal: this.pageEvents.signal,
                });
            }
            this.loadRecommendations();
            this.loadPinDetails();
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.element.querySelector('#pinLoading').hidden = true;
            this.element.querySelector('#pinError').hidden = false;
            this.element.querySelector('#pinErrorMessage').textContent = getErrorMessage(error) || 'Ошибка загрузки';
        } finally {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
    }


    /** Загружает лайки и комментарии с backend. */
    async loadPinDetails() {
        const [likesResult, commentsResult] = await Promise.allSettled([
            // Используем контрактный метод получения статистики лайков
            fetchPinLikesStatistics(this.pinId),
            fetchPinComments(this.pinId),
        ]);
        if (this.isDestroyed || !this.element?.isConnected) return;

        if (likesResult.status === 'fulfilled') {
            // Наш бэкенд возвращает likes_count и liked_by_me
            this.interactions.likes_count = likesResult.value.likes_count;
            this.interactions.is_liked = Boolean(likesResult.value.liked_by_me ?? likesResult.value.is_liked ?? false);
            this.updateLike();
        } else {
            this.showActionMessage('Не удалось загрузить статистику лайков.');
        }

        if (commentsResult.status === 'fulfilled') {
            this.comments = commentsResult.value;
            this.setCommentComposerEnabled(true);
            this.renderComments();
        } else {
            const error = commentsResult.reason;
            const isMissingEndpoint = isApiError(error) && error.status === 404;
            this.renderCommentsMessage(isMissingEndpoint
                ? COMMENTS_UNAVAILABLE
                : 'Не удалось загрузить комментарии.');
            if (isMissingEndpoint) this.setCommentComposerEnabled(false);
        }
    }

    /** Заполняет основной блок данными пина. */
    renderPin() {
        const img = this.element.querySelector<HTMLImageElement>('#pinMainImage');
        img.src = resolveImageUrl(this.pin.image_url);
        img.alt = this.pin.name || 'Пин';
        img.onerror = () => img.classList.add('pin-main-image--failed');

        const title = this.element.querySelector('#pinTitle');
        const name = this.pin.name || '';
        if (name && !/^pin\s*#?\s*\d+$/i.test(name.trim())) {
            title.textContent = name;
            title.hidden = false;
        } else {
            title.hidden = true;
        }

        const description = this.element.querySelector('#pinDescription');
        description.textContent = this.pin.description || '';
        description.hidden = !this.pin.description;

        const author = this.pin.author;
        const authorId = author?.user_id || this.pin.creator_id;
        const isMyPin = String(authorId) === localStorage.getItem('userId');
        for (const link of this.element.querySelectorAll<HTMLAnchorElement>('#pinChatLink')) {
            link.hidden = isMyPin || !authorId;
            if (authorId) link.href = `/chats?user=${encodeURIComponent(authorId)}`;
        }
        const editPinAction = this.element.querySelector<HTMLButtonElement>('[data-action="edit-pin"]');
        const deletePinAction = this.element.querySelector<HTMLButtonElement>('[data-action="delete-pin"]');

        if (editPinAction) editPinAction.hidden = !isMyPin;
        if (deletePinAction) deletePinAction.hidden = !isMyPin;
        const sheetEdit = this.element.querySelector<HTMLButtonElement>('[data-action="sheet-edit"]');
        const sheetDelete = this.element.querySelector<HTMLButtonElement>('[data-action="sheet-delete"]');

        if (sheetEdit) sheetEdit.hidden = !isMyPin;
        if (sheetDelete) sheetDelete.hidden = !isMyPin;
        const authorName = author?.name?.trim() || author?.user_tag?.trim()
            || (isMyPin ? (localStorage.getItem('userName') || 'Вы') : 'Автор пина');
        this.element.querySelector('#pinAuthorName').textContent = authorName;
        if (authorId) {
            const profileUrl = isMyPin ? '/profile'
                : `/profile/${encodeURIComponent(authorId)}?pinId=${encodeURIComponent(this.pinId)}`;
            this.element.querySelector<HTMLAnchorElement>('#pinAuthorName').href = profileUrl;
            this.element.querySelector<HTMLAnchorElement>('#pinAuthorAvatar').href = profileUrl;
        }

        const avatar = this.element.querySelector('#pinAuthorAvatar');
        const avatarUrl = author ? author.avatar_url : (isMyPin ? localStorage.getItem('userAvatarUrl') : '');
        avatar.replaceChildren();
        const avatarImage = document.createElement('img');
        avatarImage.src = resolveAvatarUrl(avatarUrl);
        avatarImage.alt = '';
        avatarImage.addEventListener('error', () => { avatarImage.src = DEFAULT_AVATAR_URL; }, { once: true });
        avatar.append(avatarImage);
        avatar.classList.add('pin-author-avatar--image');


        this.element.querySelector('#pinLoading').hidden = true;
        this.element.querySelector('#pinLayout').hidden = false;
        this.updateLike();
        this.renderComments();
    }

    /**
     * Две независимые бесконечные ленты рекомендаций
     */
    async loadRecommendations() {

        const sideBox = this.element?.querySelector('#pinSideRecommendations');
        const bottomBox = this.element?.querySelector('#pinBottomRecommendations');
        const sideSentinel = this.element?.querySelector('#pinSideRecommendationsSentinel');
        const bottomSentinel = this.element?.querySelector('#pinBottomRecommendationsSentinel');
        if (!sideBox || !bottomBox || !sideSentinel || !bottomSentinel) return;

        let nextCursor: PinCursor | null = null;
        const queue: Pin[] = [];
        let pagePromise: Promise<void> | null = null;
        let hasMore = true;
        const seen = new Set<string>([this.pinId]);

        sideSentinel.dataset.loadMore = '';
        bottomSentinel.dataset.loadMore = '';
        sideBox.append(sideSentinel);
        bottomBox.append(bottomSentinel);

        const ensureQueue = async () => {
            if (queue.length || !hasMore || this.isDestroyed) return;

            if (!pagePromise) {
                pagePromise = (async () => {
                    const data = await fetchPins(PAGE_SIZE, nextCursor);
                    if (this.isDestroyed || !this.element?.isConnected) return;

                    const raw = data.pins || [];
                    if (!raw.length) {
                        // Конец выдачи: начинаем новый цикл с первой страницы,
                        // чтобы бесконечная лента не останавливалась на последнем пине.
                        if (seen.size <= 1) {
                            hasMore = false;
                            return;
                        }
                        seen.clear();
                        seen.add(this.pinId);
                        nextCursor = null;
                        const restarted = await fetchPins(PAGE_SIZE, null);
                        if (this.isDestroyed || !this.element?.isConnected) return;
                        const restartedPins = restarted.pins || [];
                        if (!restartedPins.length) {
                            hasMore = false;
                            return;
                        }
                        nextCursor = restarted.next_cursor ?? null;
                        const restartedFresh = restartedPins.filter((pin) => !seen.has(String(pin.pin_id)));
                        if (!restartedFresh.length) {
                            hasMore = false;
                            return;
                        }
                        restartedFresh.forEach((pin) => seen.add(String(pin.pin_id)));
                        queue.push(...restartedFresh);
                        return;
                    }

                    nextCursor = data.next_cursor ?? null;
                    let fresh = raw.filter((pin) => !seen.has(String(pin.pin_id)));

                    // Все пины текущего цикла уже показаны: начинаем следующий,
                    // но по-прежнему исключаем открытый пин из рекомендаций.
                    if (!fresh.length) {
                        seen.clear();
                        seen.add(this.pinId);
                        nextCursor = null;
                        const restarted = await fetchPins(PAGE_SIZE, null);
                        if (this.isDestroyed || !this.element?.isConnected) return;
                        const restartedPins = restarted.pins || [];
                        if (!restartedPins.length) {
                            hasMore = false;
                            return;
                        }
                        nextCursor = restarted.next_cursor ?? null;
                        fresh = restartedPins.filter((pin) => !seen.has(String(pin.pin_id)));
                    }

                    if (!fresh.length) {
                        hasMore = false;
                        return;
                    }
                    fresh.forEach((pin) => seen.add(String(pin.pin_id)));
                    queue.push(...fresh);
                })().finally(() => {
                    pagePromise = null;
                });
            }

            await pagePromise;
        };

        const appendBatch = async (container: HTMLElement) => {
            let remaining = PAGE_SIZE;
            while (remaining > 0 && hasMore && !this.isDestroyed && this.element?.isConnected) {
                if (!queue.length) await ensureQueue();
                if (!queue.length) break;
                const portion = queue.splice(0, Math.min(remaining, queue.length));
                this.pinColumns.append(container, portion);
                remaining -= portion.length;
            }
        };

        // Сначала наполняем обе колонки, чтобы лента была видна без прокрутки.
        try {
            await appendBatch(sideBox);
            await appendBatch(bottomBox);
        } catch (error: unknown) {
            console.warn('Не удалось загрузить рекомендации', error);
        }

        if (!('IntersectionObserver' in window) || this.isDestroyed) return;

        const observeFeed = (container: HTMLElement, sentinel: Element): void => {
            const observer = new IntersectionObserver((entries) => {
                if (this.isDestroyed || !sentinel.isConnected) {
                    observer.disconnect();
                    this.recommendationsObservers = this.recommendationsObservers.filter((item) => item !== observer);
                    return;
                }
                if (!entries.some((entry) => entry.isIntersecting)) return;

                appendBatch(container)
                    .catch((error: unknown) => console.warn('Не удалось догрузить рекомендации', error))
                    .finally(() => {
                        // Повторное наблюдение важно, если после вставки карточек
                        // sentinel всё ещё остаётся в зоне rootMargin.
                        if (!this.isDestroyed && sentinel.isConnected) {
                            observer.unobserve(sentinel);
                            observer.observe(sentinel);
                        }
                    });
            }, { rootMargin: '800px 0px' });

            this.recommendationsObservers.push(observer);
            observer.observe(sentinel);
        };

        observeFeed(sideBox, sideSentinel);
        observeFeed(bottomBox, bottomSentinel);
    }

    /** Подключает кнопки лайка, поделиться и комментариев. */
    setupEvents() {
        this.element.querySelector<HTMLButtonElement>('[data-action="like"]').addEventListener('click', () => {
            this.changeLike();
        });

        this.setupMobileDialogs();
        this.element.querySelector('[data-action="share"]').addEventListener('click', () => { this.sharePin(); });

        const saveModal = this.element.querySelector('#pinSaveModal');
        this.element.querySelector<HTMLButtonElement>('[data-action="save"]').addEventListener('click', () => { this.openSaveModal(); });
        this.element.querySelector<HTMLButtonElement>('#pinSaveClose').addEventListener('click', () => { saveModal.hidden = true; });
        saveModal.addEventListener('click', (e) => { if (e.target === saveModal) saveModal.hidden = true; });

        const editModal = this.element.querySelector<HTMLDialogElement>('#pinEditModal');
        const deleteModal = this.element.querySelector('#pinDeleteModal');
        this.element.querySelector('#pinEditClose').addEventListener('click', () => { editModal.close(); });
        this.element.querySelector('#pinEditCancel').addEventListener('click', () => { editModal.close(); });
        editModal.addEventListener('click', (event) => {
            if (event.target !== editModal) return;
            const { left, right, top, bottom } = editModal.getBoundingClientRect();
            if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
                editModal.close();
            }
        });
        this.element.querySelector('#pinEditForm').addEventListener('submit', (event) => { this.saveEditPin(event); });
        this.element.querySelector('#pinDeleteClose').addEventListener('click', () => { deleteModal.hidden = true; });
        this.element.querySelector('#pinDeleteCancel').addEventListener('click', () => { deleteModal.hidden = true; });
        const moreDialog = this.element.querySelector<HTMLDialogElement>('#pinMoreDialog');
        const editPinAction = this.element.querySelector<HTMLButtonElement>('[data-action="edit-pin"]');
        const deletePinAction = this.element.querySelector<HTMLButtonElement>('[data-action="delete-pin"]');

        editPinAction?.addEventListener('click', () => {
            moreDialog?.close();
            this.openEditPin();
        });

        deletePinAction?.addEventListener('click', () => {
            moreDialog?.close();
            deleteModal.hidden = false;
        });

        deleteModal.addEventListener('click', (event) => { if (event.target === deleteModal) deleteModal.hidden = true; });
        this.element.querySelector<HTMLButtonElement>('#pinDeleteConfirm').addEventListener('click', () => { this.deleteCurrentPin(); });

        this.element.querySelector('#pinCommentInput').addEventListener('input', () => this.updateCommentButton());
        this.element.querySelector('#pinCommentForm').addEventListener('submit', (event) => {
            this.submitComment(event);
        });
    }

    private setupMobileDialogs() {
        const commentsDialog = this.element.querySelector<HTMLDialogElement>('#pinCommentsDialog');
        const moreDialog = this.element.querySelector<HTMLDialogElement>('#pinMoreDialog');
        const comments = this.element.querySelector('.pin-comments');
        const inlinePanel = comments.parentElement;

        // Переносим ту же форму, чтобы при повороте экрана сохранился черновик.
        const updateLayout = () => {
            if (this.mobileLayout.matches) {
                this.element.querySelector<HTMLDialogElement>('#pinEditModal').close();
                commentsDialog.append(comments);
            } else {
                commentsDialog.close();
                moreDialog.close();
                inlinePanel.append(comments);
            }
        };
        updateLayout();
        this.mobileLayout.addEventListener('change', updateLayout, { signal: this.pageEvents.signal });

        this.element.querySelector('[data-action="comments"]').addEventListener('click', () => commentsDialog.showModal());
        this.element.querySelector('[data-action="more"]').addEventListener('click', () => moreDialog.showModal());
        for (const dialog of [commentsDialog, moreDialog]) {
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const bounds = dialog.getBoundingClientRect();
                if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) {
                    dialog.close();
                }
            });
        }
    }

    private async copyPinLink() {
        try {
            await copyToClipboard(window.location.href);
            this.showActionMessage('Ссылка скопирована.');
        } catch {
            this.showActionMessage('Не удалось скопировать ссылку.');
        }
    }

    private async sharePin() {
        if (this.mobileLayout.matches && navigator.share) {
            try {
                await navigator.share({ title: this.pin?.name || 'PicKing', url: window.location.href });
                return;
            } catch (error) {
                if (error instanceof DOMException && error.name === 'AbortError') return;
            }
        }
        await this.copyPinLink();
    }

    openEditPin() {
        const authorId = this.pin?.author?.user_id || this.pin?.creator_id;

        if (!this.pin || String(authorId) !== localStorage.getItem('userId')) return;
        if (this.mobileLayout.matches) {
            this.router?.navigateTo(`/pin/${encodeURIComponent(this.pinId)}/edit`);
            return;
        }

        this.element.querySelector<HTMLInputElement>('#pinEditName').value = this.pin.name || '';
        this.element.querySelector<HTMLTextAreaElement>('#pinEditDescription').value = this.pin.description || '';
        this.element.querySelector('#pinEditMessage').hidden = true;
        this.element.querySelector<HTMLDialogElement>('#pinEditModal').showModal();
    }

    async saveEditPin(event: Event): Promise<void> {
        event.preventDefault();
        const submitButton = this.element.querySelector<HTMLButtonElement>('#pinEditSubmit');
        const nameInput = this.element.querySelector<HTMLInputElement>('#pinEditName');
        const descriptionInput = this.element.querySelector<HTMLTextAreaElement>('#pinEditDescription');

        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();
        if (!name) {
            this.showEditMessage('Укажите название пина.');
            return;
        }
        if (name.length > 40) {
            this.showEditMessage('Название пина не должно превышать 40 символов.');
            nameInput.focus();
            return;
        }

        if (description.length > 500) {
            this.showEditMessage('Описание пина не должно превышать 500 символов.');
            descriptionInput.focus();
            return;
        }

        submitButton.disabled = true;
        try {
            const updatedPin = await updatePin(this.pinId, { name, description });
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.pin = { ...this.pin, ...updatedPin };
            this.renderPin();
            this.element.querySelector<HTMLDialogElement>('#pinEditModal').close();
            this.showActionMessage('Пин обновлён.');
        } catch (error: unknown) {
            this.showEditMessage(getErrorMessage(error) || 'Не удалось обновить пин.');
        } finally {
            submitButton.disabled = false;
        }
    }

    showEditMessage(message: string): void {
        const element = this.element?.querySelector('#pinEditMessage');
        if (!element) return;
        element.textContent = message;
        element.hidden = !message;
    }

    async deleteCurrentPin() {
        if (!this.pin || String(this.pin.creator_id) !== localStorage.getItem('userId')) return;
        const button = this.element.querySelector<HTMLButtonElement>('#pinDeleteConfirm');
        button.disabled = true;
        try {
            await deletePin(this.pinId);
            this.router?.navigateBack('/home');
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            button.disabled = false;
            const message = this.element.querySelector('#pinDeleteMessage');
            message.textContent = getErrorMessage(error) || 'Не удалось удалить пин.';
            message.hidden = false;
        }
    }

    async changeLike() {
        if (localStorage.getItem('isAuth') !== 'true') {
            this.showActionMessage('Войдите в аккаунт, чтобы поставить лайк.');
            return;
        }
        const button = this.element.querySelector<HTMLButtonElement>('[data-action="like"]');
        button.disabled = true;
        try {
            const result = await setPinLiked(this.pinId, !this.interactions.is_liked);
            this.interactions.likes_count = result.likes_count;
            this.interactions.is_liked = result.liked_by_me;
            this.updateLike();
            this.showActionMessage('');
        } catch (error: unknown) {
            this.showActionMessage(getErrorMessage(error));
        } finally {
            button.disabled = false;
        }
    }


    /** Отправляет новый комментарий на сервер. */
    async submitComment(event: Event): Promise<void> {
        event.preventDefault();
        const input = this.element.querySelector<HTMLInputElement>('#pinCommentInput');
        const text = input.value.trim();
        if (!text) return;
        const message = this.element.querySelector('#pinCommentError');
        message.hidden = true;

        try {
            const comment = await createPinComment(this.pinId, text);
            this.comments.push(comment);
            input.value = '';
            this.updateCommentButton();
            this.renderComments();
            this.showActionMessage('');
        } catch (error: unknown) {
            if (isApiError(error) && error.status === 404) {
                this.setCommentComposerEnabled(false);
                this.renderCommentsMessage(COMMENTS_UNAVAILABLE);
                return;
            }
            message.textContent = getErrorMessage(error) || 'Не удалось добавить комментарий.';
            message.hidden = false;
        }
    }

    async openSaveModal() {
        if (localStorage.getItem('isAuth') !== 'true') {
            this.showActionMessage('Войдите в аккаунт, чтобы сохранить пин на доску.');
            return;
        }
        const modal = this.element.querySelector('#pinSaveModal');
        const list = this.element.querySelector('#pinSaveList');
        this.showSaveMessage('');
        list.textContent = 'Загружаем доски…';
        modal.hidden = false;

        try {
            const desks = await fetchMyDesks();
            if (this.isDestroyed || !this.element?.isConnected) return;
            list.replaceChildren();
            if (!desks.length) {
                list.textContent = 'У вас пока нет досок.';
                return;
            }
            for (const desk of desks) {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = 'pin-save-option';

                const preview = document.createElement('span');
                preview.className = 'pin-save-preview';

                const name = document.createElement('span');
                name.className = 'pin-save-name';
                name.textContent = desk.name || 'Без названия';

                try {
                    const pins = await fetchBoardPreview(desk.desk_id);

                    if (pins.length && pins[0].image_url) {
                        const image = document.createElement('img');
                        image.src = resolveImageUrl(pins[0].image_url);
                        image.alt = '';
                        image.loading = 'lazy';
                        preview.append(image);
                    }
                } catch {
                    // Если превью не загрузилось, оставляем пустую миниатюру.
                }

                option.append(preview, name);
                option.addEventListener('click', () => { this.saveToBoard(desk.desk_id, option); });
                list.append(option);
            }
        } catch (error: unknown) {
            list.textContent = '';
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось загрузить доски.');
        }
    }

    async saveToBoard(deskId: string | number, option: HTMLButtonElement): Promise<void> {
        option.disabled = true;
        try {
            await addPinsToBoard(deskId, [this.pinId]);
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.element.querySelector('#pinSaveModal').hidden = true;
            const saveBtn = this.element.querySelector<HTMLButtonElement>('[data-action="save"]');
            saveBtn.textContent = 'Сохранено ✓';
            setTimeout(() => { if (!this.isDestroyed && saveBtn) saveBtn.textContent = 'Сохранить'; }, 2000);
        } catch (error: unknown) {
            option.disabled = false;
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось сохранить пин.');
        }
    }

    showSaveMessage(message: string): void {
        const el = this.element?.querySelector('#pinSaveMessage');
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;
    }

    /** Обновляет кнопку лайка по данным сервера. */
    updateLike() {
        const button = this.element?.querySelector<HTMLButtonElement>('[data-action="like"]');
        if (!button) return;
        button.classList.toggle('is-active', Boolean(this.interactions.is_liked));
        button.querySelector('[data-like-count]').textContent = String(this.interactions.likes_count || 0);
        button.setAttribute('aria-pressed', String(Boolean(this.interactions.is_liked)));
    }

    /** Отрисовывает комментарии, полученные с сервера. */
    renderComments() {
        const list = this.element?.querySelector('#pinCommentsList');
        if (!list) return;
        list.replaceChildren();

        this.comments.forEach((comment) => {
            list.append(new CommentComponent({
                author: comment.author || 'Пользователь',
                text: comment.text || '',
            }).render());
        });
        if (!this.comments.length) this.renderCommentsMessage('Пока нет комментариев.');
        this.element.querySelector('#pinCommentsCount').textContent = String(this.comments.length);
    }

    /** Показывает честное состояние вместо пустого списка при ошибке API. */
    renderCommentsMessage(message: string): void {
        const list = this.element?.querySelector('#pinCommentsList');
        if (!list) return;
        list.replaceChildren();
        const state = document.createElement('p');
        state.className = 'pin-comments-empty';
        state.textContent = message;
        list.append(state);
        const count = this.element.querySelector('#pinCommentsCount');
        if (count) count.textContent = String(this.comments.length);
    }

    /** Отключает отправку комментариев, если соответствующего API нет. */
    setCommentComposerEnabled(enabled: boolean): void {
        const input = this.element?.querySelector<HTMLInputElement>('#pinCommentInput');
        if (input) {
            input.disabled = !enabled;
            input.placeholder = enabled ? 'Добавьте комментарий' : 'Комментарии пока недоступны';
        }
        this.updateCommentButton();
    }

    private updateCommentButton(): void {
        const input = this.element?.querySelector<HTMLInputElement>('#pinCommentInput');
        const button = this.element?.querySelector<HTMLButtonElement>('#pinCommentForm button[type="submit"]');
        if (input && button) button.disabled = input.disabled || !input.value.trim();
    }

    /** Показывает сообщение о результате действия. */
    showActionMessage(message: string): void {
        const element = this.element?.querySelector('#pinActionMessage');
        if (!element) return;
        element.textContent = message;
        element.hidden = !message;
    }

    /** Обновляет шапку после изменения авторизации. */
    refreshHeader() {
        this.header?.refresh();
    }

    /** Очищает таймеры и ресурсы страницы. */
    destroy() {
        this.pageEvents.abort();
        this.pinColumns.disconnect();
        this.isDestroyed = true;
        clearTimeout(this.loadingTimer);
        this.recommendationsObservers.forEach((observer) => observer.disconnect());
        this.recommendationsObservers = [];
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
