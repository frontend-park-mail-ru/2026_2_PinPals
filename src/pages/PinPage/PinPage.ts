// Загрузка пина и координация действий на его странице.
import { getSessionProfile, getUserId, isAuthenticated } from '../../data/session';
import './PinPage.scss';
import { fetchPinById, fetchPinLikesStatistics, setPinLiked, updatePin, deletePin } from '../../api/pins';
import { fetchFestivalProfile, fetchPinFestivals, withdrawFestivalPin } from '../../api/festivals';
import { confirmAction } from '../../components/Modal/confirmAction';
import { rememberViewedPin } from '../../data/profilePinActivity';
import { PinRecommendations } from './PinRecommendations';
import { PinSaveDialog } from './PinSaveDialog';
import { PinView } from './PinView';
import { Header } from '../../components/Header/Header';
import { bindSubscriptionButton } from '../../components/SubscriptionButton/bindSubscriptionButton';
import template from './PinPage.hbs';
import type { LikeStatistics, Pin } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';
import { PinComments } from './PinComments';
import { openShareDialog } from '../../components/ShareDialog/ShareDialog';
import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
import { animateLike } from '../../utils/animateLike';

/** Страница просмотра одного пина. */
export class PinPage {
    private view: PinView | null = null;
    private recommendations: PinRecommendations | null = null;
    private saveDialog: PinSaveDialog | null = null;
    private mobileLayout = window.matchMedia('(max-width: 1024px)');
    private pageEvents = new AbortController();
    private adminDeleteUser: string | null = null;
    private withdrawFestivalId?: number;
    router?: Router;
    pinId: string;
    pin: Pin | null;
    element: DomRoot | null;
    header: Header | null;
    isDestroyed: boolean;
    interactions: Pick<LikeStatistics, 'is_liked' | 'likes_count'>;
    /**
     * @param {string|number} pinId
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router]
     */
    // Запоминает идентификатор пина и готовит компоненты страницы.
    constructor(pinId: string | number, { router }: { router?: Router } = {}) {
        this.pinId = String(pinId);
        this.router = router;
        this.pin = null;
        this.element = null;
        this.header = null;
        this.isDestroyed = false;
        this.interactions = { is_liked: false, likes_count: 0 };
    }

    // Создаёт страницу просмотра и запускает загрузку данных.
    render() {
        const backUrl = this.router?.getBackUrl('/home') || '/home';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({ backUrl, createBoardUrl: `/create-board?pinId=${encodeURIComponent(this.pinId)}` });
        this.element = wrapper.firstElementChild as DomRoot;
        this.element.querySelector('#pinLoading').append(createLoadingSkeleton('Загрузка пина', 'detail'));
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
        const viewerId = isAuthenticated() ? getUserId() : null;
        try {
            this.pin = await fetchPinById(this.pinId, this.pageEvents.signal);
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.renderPin();
            if (viewerId && viewerId === getUserId() && isAuthenticated()) rememberViewedPin(viewerId, this.pin.pin_id);
            void this.loadDeletePermission();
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
            void this.loadLikes();
            void this.loadFestivalBadge();
            const comments = new PinComments(this.element, this.pinId, String(authorId), this.pageEvents.signal);
            void comments.load();
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.element.querySelector('#pinLoading').hidden = true;
            this.element.querySelector('#pinError').hidden = false;
            this.element.querySelector('#pinErrorMessage').textContent = getErrorMessage(error) || 'Ошибка загрузки';
        }
    }

    private async loadFestivalBadge() {
        const { signal } = this.pageEvents;
        try {
            const membership = await fetchPinFestivals(this.pinId, signal);
            const activeId = membership.active_ids?.[0];
            if (signal.aborted) return;
            const badge = this.element.querySelector<HTMLAnchorElement>('#pinFestivalBadge');
            if (activeId) badge.href = `/festivals/${activeId}`;
            badge.hidden = !activeId;
            this.withdrawFestivalId = membership.withdrawable_ids?.find(id => membership.active_ids?.includes(id));
            this.element.querySelector('[data-action="withdraw-festival-pin"]').hidden = !this.withdrawFestivalId;
        } catch {
            // Плашка загружается независимо от данных пина.
        }
    }

    private async withdrawFromFestival(button: HTMLButtonElement) {
        const festivalId = this.withdrawFestivalId;
        if (!festivalId) return;
        const { signal } = this.pageEvents;
        button.disabled = true;
        try {
            const confirmed = await confirmAction('Убрать работу и её голоса из фестиваля?', 'Убрать', signal);
            if (!confirmed || signal.aborted) return;
            await withdrawFestivalPin(festivalId, this.pinId, signal);
            if (signal.aborted) return;
            this.withdrawFestivalId = undefined;
            button.hidden = true;
            this.element.querySelector('#pinFestivalBadge').hidden = true;
            this.view?.showActionMessage('Работа убрана из фестиваля');
            await this.loadFestivalBadge();
        } catch (error: unknown) {
            if (signal.aborted) return;
            this.view?.showActionMessage(getErrorMessage(error));
            await this.loadFestivalBadge();
        } finally {
            button.disabled = false;
        }
    }

    // Загружает актуальный счётчик лайков и состояние кнопки.
    private async loadLikes() {
        try {
            const likes = await fetchPinLikesStatistics(this.pinId);
            this.interactions.likes_count = likes.likes_count;
            this.interactions.is_liked = Boolean(likes.liked_by_me ?? likes.is_liked);
            this.view?.updateLike(this.interactions);
        } catch {
            this.view?.showActionMessage('Не удалось загрузить статистику лайков');
        }
    }

    // Передаёт представлению данные пина, владельца и зрителя.
    private renderPin(): void {
        const authorId = this.pin.author?.user_id || this.pin.creator_id;
        const { name, avatarUrl } = getSessionProfile();
        this.view?.renderPin(this.pin, String(authorId) === getUserId(), name, avatarUrl);
        this.view?.setDeletePermission(this.canDeletePin());
        this.view?.updateLike(this.interactions);
    }

    private canDeletePin(): boolean {
        const userId = getUserId();
        const creatorId = this.pin?.author?.user_id ?? this.pin?.creator_id;
        return Boolean(this.pin && isAuthenticated() && userId &&
            (userId === String(creatorId) || userId === this.adminDeleteUser));
    }

    private async loadDeletePermission() {
        const userId = isAuthenticated() ? getUserId() : null;
        this.view?.setDeletePermission(this.canDeletePin());
        if (!this.pin || !userId || this.canDeletePin()) return;
        const { signal } = this.pageEvents;
        try {
            const profile = await fetchFestivalProfile(signal);
            if (signal.aborted || userId !== getUserId() || !isAuthenticated()) return;
            this.adminDeleteUser = profile.is_admin ? userId : null;
            this.view?.setDeletePermission(this.canDeletePin());
        } catch {
            // При ошибке остаётся только действие владельца.
        }
    }

    /** Подключает кнопки лайка, поделиться и комментариев. */
    setupEvents() {
        window.addEventListener('app:session-changed', () => {
            this.adminDeleteUser = null;
            void this.loadDeletePermission();
        }, { signal: this.pageEvents.signal });
        // Переключает лайк при нажатии на кнопку.
        this.element.querySelector<HTMLButtonElement>('[data-action="like"]').addEventListener('click', () => {
            this.changeLike();
        });

        this.view.setupMobileDialogs(this.pageEvents.signal);
        // Открывает диалог публикации текущего пина.
        this.element.querySelector('[data-action="share"]').addEventListener('click', () => {
            openShareDialog(this.element, 'pin', Number(this.pinId), this.pin.name);
        });

        // Открывает выбор доски, если пользователь вошёл.
        this.element.querySelector('[data-action="save"]').addEventListener('click', () => {
            if (!isAuthenticated()) {
                this.view?.showActionMessage('Войдите в аккаунт, чтобы сохранить пин на доску');
                return;
            }
            this.saveDialog?.open();
        });

        const editModal = this.element.querySelector<HTMLDialogElement>('#pinEditModal');
        const deleteModal = this.element.querySelector('#pinDeleteModal');
        // Закрывает форму редактирования кнопкой в шапке диалога.
        this.element.querySelector('#pinEditClose').addEventListener('click', () => { editModal.close(); });
        // Закрывает форму редактирования без сохранения правок.
        this.element.querySelector('#pinEditCancel').addEventListener('click', () => { editModal.close(); });
        // Закрывает форму при клике за её видимыми границами.
        editModal.addEventListener('click', (event) => {
            if (event.target !== editModal) return;
            const { left, right, top, bottom } = editModal.getBoundingClientRect();
            if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
                editModal.close();
            }
        });
        // Передаёт форму описания обработчику сохранения.
        this.element.querySelector('#pinEditForm').addEventListener('submit', (event) => { this.saveEditPin(event); });
        // Скрывает подтверждение удаления кнопкой закрытия.
        this.element.querySelector('#pinDeleteClose').addEventListener('click', () => { deleteModal.hidden = true; });
        // Скрывает подтверждение при отмене удаления.
        this.element.querySelector('#pinDeleteCancel').addEventListener('click', () => { deleteModal.hidden = true; });
        const moreDialog = this.element.querySelector<HTMLDialogElement>('#pinMoreDialog');
        const withdraw = this.element.querySelector<HTMLButtonElement>('[data-action="withdraw-festival-pin"]');
        withdraw.addEventListener('click', () => {
            moreDialog.close();
            void this.withdrawFromFestival(withdraw);
        });
        const editPinAction = this.element.querySelector<HTMLButtonElement>('[data-action="edit-pin"]');
        const deletePinAction = this.element.querySelector<HTMLButtonElement>('[data-action="delete-pin"]');

        // Открывает редактирование из мобильного меню.
        editPinAction?.addEventListener('click', () => {
            moreDialog?.close();
            this.openEditPin();
        });

        // Открывает подтверждение удаления из мобильного меню.
        deletePinAction?.addEventListener('click', () => {
            if (!this.canDeletePin()) return;
            const creatorId = this.pin.author?.user_id ?? this.pin.creator_id;
            this.element.querySelector('#pinDeleteDescription').textContent = String(creatorId) === getUserId()
                ? 'Пин будет удалён из ваших досок и больше не будет доступен'
                : 'Вы удаляете чужой пин как администратор. Он больше не будет доступен пользователям';
            moreDialog?.close();
            deleteModal.hidden = false;
        });

        // Скрывает подтверждение после нажатия на подложку.
        deleteModal.addEventListener('click', (event) => { if (event.target === deleteModal) deleteModal.hidden = true; });
        // Удаляет пин после подтверждения.
        this.element.querySelector<HTMLButtonElement>('#pinDeleteConfirm').addEventListener('click', () => { this.deleteCurrentPin(); });
    }

    // Заполняет окно редактирования текущими полями пина.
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

    // Проверяет правки формы и сохраняет их на сервере.
    async saveEditPin(event: Event): Promise<void> {
        event.preventDefault();
        const submitButton = this.element.querySelector<HTMLButtonElement>('#pinEditSubmit');
        const nameInput = this.element.querySelector<HTMLInputElement>('#pinEditName');
        const descriptionInput = this.element.querySelector<HTMLTextAreaElement>('#pinEditDescription');

        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();
        if (!name) {
            this.view?.showEditMessage('Укажите название пина');
            return;
        }
        if (name.length > 40) {
            this.view?.showEditMessage('Название пина не должно превышать 40 символов');
            nameInput.focus();
            return;
        }

        if (description.length > 500) {
            this.view?.showEditMessage('Описание пина не должно превышать 500 символов');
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
            this.view?.showActionMessage('Пин обновлён');
        } catch (error: unknown) {
            this.view?.showEditMessage(getErrorMessage(error) || 'Не удалось обновить пин');
        } finally {
            submitButton.disabled = false;
        }
    }

    // Удаляет пин после подтверждения владельцем или администратором.
    async deleteCurrentPin() {
        if (!this.canDeletePin()) return;
        const button = this.element.querySelector<HTMLButtonElement>('#pinDeleteConfirm');
        button.disabled = true;
        try {
            await deletePin(this.pinId);
            if (!this.isDestroyed) this.router?.navigateBack('/home');
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            button.disabled = false;
            const message = this.element.querySelector('#pinDeleteMessage');
            message.textContent = getErrorMessage(error) || 'Не удалось удалить пин';
            message.hidden = false;
        }
    }

    // Переключает лайк и обновляет его счётчик по ответу сервера.
    async changeLike() {
        if (!isAuthenticated()) {
            this.view?.showActionMessage('Войдите в аккаунт, чтобы поставить лайк');
            return;
        }
        const button = this.element.querySelector<HTMLButtonElement>('[data-action="like"]');
        button.disabled = true;
        try {
            const result = await setPinLiked(this.pinId, !this.interactions.is_liked);
            this.interactions.likes_count = result.likes_count;
            this.interactions.is_liked = result.liked_by_me;
            this.view?.updateLike(this.interactions);
            if (this.interactions.is_liked) animateLike(button);
            this.view?.showActionMessage('');
        } catch (error: unknown) {
            this.view?.showActionMessage(getErrorMessage(error));
        } finally {
            button.disabled = false;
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
        this.recommendations?.destroy();
        this.saveDialog?.destroy();
        this.view = null;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
