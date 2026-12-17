import { getSessionProfile, getUserId, isAuthenticated } from '../../data/session';
import './PinPage.scss';
import { createPinComment, fetchPinById, fetchPinComments, fetchPinLikesStatistics, setPinLiked, updatePin, deletePin } from '../../api/pins';
import { PinRecommendations } from './PinRecommendations';
import { PinSaveDialog } from './PinSaveDialog';
import { PinView } from './PinView';
import { Header } from '../../components/Header/Header';
import { bindSubscriptionButton } from '../../components/SubscriptionButton/bindSubscriptionButton';
import template from './PinPage.hbs';
import type { Comment, LikeStatistics, Pin } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage, isApiError } from '../../utils/errors';
const COMMENTS_UNAVAILABLE = 'Чатик пока не работает, но скоро будет :P';

async function copyToClipboard(text: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch { /* Используем копирование через текстовое поле. */ }
    }
    const input = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    if (!ok) throw new Error('Не удалось скопировать ссылку.');
}


/** Страница просмотра одного пина. */
export class PinPage {
    private view: PinView | null = null;
    private recommendations: PinRecommendations | null = null;
    private saveDialog: PinSaveDialog | null = null;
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
    }

    render() {
        const backUrl = this.router?.getBackUrl('/home') || '/home';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({ backUrl, createBoardUrl: `/create-board?pinId=${encodeURIComponent(this.pinId)}` });
        this.element = wrapper.firstElementChild as DomRoot;
        this.view = new PinView(this.element, this.mobileLayout, this.pinId);
        this.saveDialog = new PinSaveDialog(this.element, this.pinId);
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
            this.recommendations = new PinRecommendations(this.element, this.pinId);
            void this.recommendations.start();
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
            this.view?.updateLike(this.interactions);
        } else {
            this.view?.showActionMessage('Не удалось загрузить статистику лайков.');
        }

        if (commentsResult.status === 'fulfilled') {
            this.comments = commentsResult.value;
            this.view?.setCommentComposerEnabled(true);
            this.view?.renderComments(this.comments);
        } else {
            const error = commentsResult.reason;
            const isMissingEndpoint = isApiError(error) && error.status === 404;
            this.view?.renderCommentsMessage(isMissingEndpoint
                ? COMMENTS_UNAVAILABLE
                : 'Не удалось загрузить комментарии.', this.comments.length);
            if (isMissingEndpoint) this.view?.setCommentComposerEnabled(false);
        }
    }

    private renderPin(): void {
        const authorId = this.pin.author?.user_id || this.pin.creator_id;
        const { name, avatarUrl } = getSessionProfile();
        this.view?.renderPin(this.pin, String(authorId) === getUserId(), name, avatarUrl);
        this.view?.updateLike(this.interactions);
        this.view?.renderComments(this.comments);
    }

    /** Подключает кнопки лайка, поделиться и комментариев. */
    setupEvents() {
        this.element.querySelector<HTMLButtonElement>('[data-action="like"]').addEventListener('click', () => {
            this.changeLike();
        });

        this.view.setupMobileDialogs(this.pageEvents.signal);
        this.element.querySelector('[data-action="share"]').addEventListener('click', () => { this.sharePin(); });

        this.element.querySelector('[data-action="save"]').addEventListener('click', () => {
            if (!isAuthenticated()) {
                this.view?.showActionMessage('Войдите в аккаунт, чтобы сохранить пин на доску.');
                return;
            }
            this.saveDialog?.open();
        });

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

        this.element.querySelector('#pinCommentInput').addEventListener('input', () => this.view?.updateCommentButton());
        this.element.querySelector('#pinCommentForm').addEventListener('submit', (event) => {
            this.submitComment(event);
        });
    }

    private async copyPinLink() {
        try {
            await copyToClipboard(window.location.href);
            this.view?.showActionMessage('Ссылка скопирована.');
        } catch {
            this.view?.showActionMessage('Не удалось скопировать ссылку.');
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

        if (!this.pin || String(authorId) !== getUserId()) return;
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
            this.view?.showEditMessage('Укажите название пина.');
            return;
        }
        if (name.length > 40) {
            this.view?.showEditMessage('Название пина не должно превышать 40 символов.');
            nameInput.focus();
            return;
        }

        if (description.length > 500) {
            this.view?.showEditMessage('Описание пина не должно превышать 500 символов.');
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
            this.view?.showActionMessage('Пин обновлён.');
        } catch (error: unknown) {
            this.view?.showEditMessage(getErrorMessage(error) || 'Не удалось обновить пин.');
        } finally {
            submitButton.disabled = false;
        }
    }

    async deleteCurrentPin() {
        if (!this.pin || String(this.pin.creator_id) !== getUserId()) return;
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
        if (!isAuthenticated()) {
            this.view?.showActionMessage('Войдите в аккаунт, чтобы поставить лайк.');
            return;
        }
        const button = this.element.querySelector<HTMLButtonElement>('[data-action="like"]');
        button.disabled = true;
        try {
            const result = await setPinLiked(this.pinId, !this.interactions.is_liked);
            this.interactions.likes_count = result.likes_count;
            this.interactions.is_liked = result.liked_by_me;
            this.view?.updateLike(this.interactions);
            this.view?.showActionMessage('');
        } catch (error: unknown) {
            this.view?.showActionMessage(getErrorMessage(error));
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
            this.view?.updateCommentButton();
            this.view?.renderComments(this.comments);
            this.view?.showActionMessage('');
        } catch (error: unknown) {
            if (isApiError(error) && error.status === 404) {
                this.view?.setCommentComposerEnabled(false);
                this.view?.renderCommentsMessage(COMMENTS_UNAVAILABLE, this.comments.length);
                return;
            }
            message.textContent = getErrorMessage(error) || 'Не удалось добавить комментарий.';
            message.hidden = false;
        }
    }

    /** Обновляет шапку после изменения авторизации. */
    refreshHeader() {
        this.header?.refresh();
    }

    /** Очищает таймеры и ресурсы страницы. */
    destroy() {
        this.pageEvents.abort();
        this.isDestroyed = true;
        clearTimeout(this.loadingTimer);
        this.recommendations?.destroy();
        this.saveDialog?.destroy();
        this.view = null;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
