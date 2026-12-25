import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
// Загрузка своего или чужого профиля и содержимого его вкладок.
import { getUserId, getSessionProfile, saveSession } from '../../data/session';

import './ProfilePage.scss';
import { fetchMyProfile, fetchMySubscriptions } from '../../api/user';
import { fetchFestivalProfile } from '../../api/festivals';
import { PAGE_SIZE } from '../../api/pageSize';
import { loadAuthorSummary } from '../../data/profile';
import { fetchUserPublicDesks, fetchMyDesks } from '../../api/boards';
import { loadUserPins } from '../../data/pins';
import { likedPinPages, viewedPinPages } from '../../data/profilePinActivity';
import { Header } from '../../components/Header/Header';
import { syncSubscriptionStorage } from '../../data/subscriptions';
import { bindSubscriptionButton } from '../../components/SubscriptionButton/bindSubscriptionButton';
import { appendBoardCards } from '../../components/BoardCard/appendBoardCards';
import { appendAuthorCards } from '../../components/BoardCard/appendAuthorCards';
import { ProfileView } from './ProfileView';
import type { ProfileTab } from './ProfileView';
import type { Desk, User } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage, isApiError } from '../../utils/errors';

/**
 * Страница профиля и его вкладок.
 */
export class ProfilePage {
    private view: ProfileView | null = null;
    router?: Router;
    activeTab: ProfileTab;
    element: DomRoot | null;
    header: Header | null;
    isDestroyed: boolean;
    profile: User | null;
    userId: string | null;
    pinId: string | null;
    private subscriptionEvents = new AbortController();
    private subscriptionsOffset = 0;
    /**
     * @param {Object} options
     * @param {import('../../routes').Router} options.router
     * @param {ProfileTab} [options.activeTab='pins']
     */
    // Определяет владельца профиля, выбранную вкладку и параметры переходов.
    constructor({ router, activeTab = 'pins', userId = null, pinId = null }: { router?: Router; activeTab?: ProfileTab; userId?: string | number | null; pinId?: string | null } = {}) {
        this.router = router;
        const id = userId == null ? null : String(userId);
        this.userId = id === getUserId() ? null : id;
        this.pinId = pinId;
        this.activeTab = this.userId && activeTab !== 'boards' ? 'pins' : activeTab;
        this.element = null;
        this.header = null;
        this.isDestroyed = false;
        this.profile = null;
    }

    /**
     * Создаёт DOM страницы и запускает загрузку данных с API.
     *
     * @returns {HTMLElement}
     */
    render() {
        this.view = new ProfileView(this.userId, this.activeTab, this.pinId, getSessionProfile());
        this.element = this.view.element;
        const state = this.element.querySelector('#profileContentState');
        state.hidden = false;
        state.append(createLoadingSkeleton('Загрузка профиля', this.activeTab === 'subscriptions' || this.activeTab === 'boards' ? 'rows' : 'gallery'));
        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());

        this.setupEvents();
        this.loadContent();
        if (!this.userId) {
            const { signal } = this.subscriptionEvents;
            void fetchFestivalProfile(signal).then(profile => {
                if (!signal.aborted) this.view?.renderFestivalStats(profile);
            }).catch(() => { /* Остальной профиль доступен независимо от статистики фестивалей. */ });
        }
        return this.element;
    }

    /** Загружает содержимое вкладки с backend. */
    async loadContent() {
        if (this.userId) {
            await this.loadAuthorContent();
            return;
        }
        try {
            // При загрузке профиля обновляем локальные данные из ответа сервера.
            this.profile = await fetchMyProfile();
            if (this.isDestroyed || !this.element?.isConnected) return;

            saveSession(this.profile);
            this.renderProfileSummary(this.profile);
            this.header?.refresh();

            if (this.activeTab === 'pins') {
                const pins = await loadUserPins(this.profile.user_id);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.view?.renderPins(pins);
            } else if (this.activeTab === 'boards') {
                const boards = await fetchMyDesks();
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderBoards(boards);
            } else if (this.activeTab === 'subscriptions') {
                await this.loadSubscriptions();
            } else {
                await this.loadPinActivity();
            }
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            if (isApiError(error) && error.status === 401) {
                this.header?.refresh();
                this.view?.showContentMessage('Сессия истекла. Войдите в аккаунт, чтобы посмотреть свой профиль');
                return;
            }
            this.view?.showContentMessage(getErrorMessage(error) || 'Не удалось загрузить данные профиля');
        }
    }

    private async loadSubscriptions() {
        const { signal } = this.subscriptionEvents;
        const more = this.element.querySelector<HTMLButtonElement>('.profile-subscriptions-more');
        const grid = this.element.querySelector<HTMLElement>('#profileSubscriptionsGrid');
        more.hidden = true;
        const state = this.element.querySelector('#profileContentState');
        state.hidden = false;
        state.replaceChildren(createLoadingSkeleton('Загрузка подписок', 'rows'));
        try {
            const { users = [] } = await fetchMySubscriptions(this.subscriptionsOffset, PAGE_SIZE, signal);
            if (signal.aborted) return;
            void appendAuthorCards(grid, users, signal);
            this.subscriptionsOffset += users.length;
            this.view?.showContentMessage(this.subscriptionsOffset ? '' : 'Подпишитесь на любимых авторов, и они появятся здесь');
            more.textContent = 'Показать ещё';
            more.hidden = users.length < PAGE_SIZE;
        } catch (error: unknown) {
            if (signal.aborted) return;
            this.view?.showContentMessage(getErrorMessage(error));
            more.textContent = 'Повторить';
            more.hidden = false;
        }
    }

    private async loadPinActivity() {
        const { signal } = this.subscriptionEvents;
        const liked = this.activeTab === 'liked';
        const pages = liked ? likedPinPages(signal) : viewedPinPages(String(this.profile.user_id), signal);
        let hasPins = false;
        for await (const pins of pages) {
            if (signal.aborted) return;
            if (!pins.length) continue;
            hasPins = true;
            this.view?.appendPins(pins);
        }
        if (signal.aborted) return;
        this.view?.showContentMessage(hasPins ? '' : liked ? 'Здесь появятся пины, которым вы поставите лайк' : 'Здесь появятся пины, которые вы откроете');
    }

    /** Загружает сведения об авторе и содержимое выбранной вкладки. */
    async loadAuthorContent(): Promise<void> {
        try {
            const author = await loadAuthorSummary(this.userId, this.pinId);
            if (this.isDestroyed || !this.element?.isConnected) return;
            if (author) this.renderProfileSummary(author);
            if (this.activeTab === 'boards') {
                const boards = await fetchUserPublicDesks(this.userId);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderBoards(boards);
            } else {
                const pins = await loadUserPins(this.userId);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.view?.renderPins(pins);
            }
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.view?.showContentMessage(getErrorMessage(error) || 'Не удалось загрузить данные автора');
        }
    }

    // Передаёт краткие данные пользователя представлению профиля.
    private renderProfileSummary(profile: User): void {
        if (this.userId) syncSubscriptionStorage(this.userId, profile.is_subscribed);
        this.view?.renderProfileSummary(profile);
    }

    // Преобразует данные досок в карточки для вкладки профиля.
    private renderBoards(boards: Desk[]): void {
        const grid = this.element.querySelector<HTMLElement>('#profileBoardsGrid');
        grid.replaceChildren();
        appendBoardCards(grid, boards);
        this.view?.showBoardsState(Boolean(boards.length));
    }

    /** Подключает обработчики элементов страницы. */
    setupEvents() {
        this.element.querySelector('.profile-subscriptions-more')?.addEventListener('click', () => void this.loadSubscriptions());
        if (this.userId) {
            // Перезагружает доступное содержимое автора после смены подписки.
            window.addEventListener('app:subscription-changed', () => { this.loadAuthorContent(); }, {
                signal: this.subscriptionEvents.signal,
            });
            bindSubscriptionButton({
                authorId: this.userId,
                button: this.element.querySelector('.profile-subscription'),
                errorMessage: this.element.querySelector('.profile-subscription-error'),
                router: this.router,
                signal: this.subscriptionEvents.signal,
            });
            return;
        }

        const toggle = this.element.querySelector<HTMLButtonElement>('#profileCreateToggle');
        const menu = this.element.querySelector<HTMLDivElement>('#profileCreateMenu');
        const createPin = this.element.querySelector<HTMLButtonElement>('#createPinOption');
        const createBoard = this.element.querySelector<HTMLButtonElement>('#createBoardOption');

        // Переключает меню создания пинов и досок.
        toggle.addEventListener('click', () => {
            const isOpen = !menu.hidden;
            menu.hidden = isOpen;
            toggle.setAttribute('aria-expanded', String(!isOpen));
        });

        // Переходит к созданию пина из меню профиля.
        createPin.addEventListener('click', () => {
            this.router.navigateTo('/create-pin');
        });

        // Переходит к созданию доски из меню профиля.
        createBoard.addEventListener('click', () => {
            this.router.navigateTo('/create-board');
        });

        // Закрывает меню создания при нажатии вне него.
        document.addEventListener('click', (event) => {
            if (!this.element?.isConnected) return;

            if (!toggle.contains(event.target as Node) && !menu.contains(event.target as Node)) {
                menu.hidden = true;
                toggle.setAttribute('aria-expanded', 'false');
            }
        }, { signal: this.subscriptionEvents.signal });
    }

    /** Обновляет шапку после изменения авторизации. */
    refreshHeader() {
        this.header?.refresh();
    }

    /** Освобождает ресурсы страницы. */
    destroy() {
        this.subscriptionEvents.abort();
        this.view?.destroy();
        this.view = null;
        this.isDestroyed = true;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
