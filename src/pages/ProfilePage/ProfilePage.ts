
import './ProfilePage.scss';
import {
    fetchMyProfile,
    fetchUserProfile,
    fetchPinById,
    fetchUserPublicDesks,
    fetchUserSavedPins,
    fetchMyDesks,
    resolveAvatarUrl,
    DEFAULT_AVATAR_URL
} from '../../api/user';
import { Header } from '../../components/Header/Header';
import { bindSubscriptionButton, syncSubscriptionStorage } from '../../components/SubscriptionButton/bindSubscriptionButton';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { BoardCard } from '../../components/BoardCard/BoardCard';
import template from './ProfilePage.hbs';
import type { Desk, Pin, User } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage, isApiError } from '../../utils/errors';

/**
 * Возвращает подпись количества подписчиков.
 *
 * @param {number} count
 * @returns {string}
 */
function formatFollowers(count: number): string {
    const value = Math.max(0, Number(count) || 0);
    const lastTwoDigits = value % 100;
    const lastDigit = value % 10;
    let word = 'подписчиков';

    if (lastTwoDigits < 11 || lastTwoDigits > 14) {
        if (lastDigit === 1) word = 'подписчик';
        else if (lastDigit >= 2 && lastDigit <= 4) word = 'подписчика';
    }

    return `${value} ${word}`;
}

/**
 * Страница профиля с вкладками «Пины» и «Доски».
 */
export class ProfilePage {
    private pinColumns = new PinColumns();
    router?: Router;
    activeTab: 'pins' | 'boards';
    element: DomRoot | null;
    header: Header | null;
    isDestroyed: boolean;
    profile: User | null;
    userId: string | null;
    pinId: string | null;
    private subscriptionEvents = new AbortController();
    /**
     * @param {Object} options
     * @param {import('../../routes').Router} options.router
     * @param {'pins'|'boards'} [options.activeTab='pins']
     */
    constructor({ router, activeTab = 'pins', userId = null, pinId = null }: { router?: Router; activeTab?: 'pins' | 'boards'; userId?: string | number | null; pinId?: string | null } = {}) {
        this.router = router;
        const id = userId == null ? null : String(userId);
        this.userId = id === localStorage.getItem('userId') ? null : id;
        this.pinId = pinId;
        this.activeTab = activeTab === 'boards' ? 'boards' : 'pins';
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
        const userName = this.userId ? 'Пользователь' : localStorage.getItem('userName')
            || localStorage.getItem('userTag')
            || 'Пользователь';
        const userAvatarUrl = resolveAvatarUrl(this.userId ? '' : localStorage.getItem('userAvatarUrl'));
        const followersLabel = 'Подписчики: —';
        const profileUrl = this.userId ? `/profile/${encodeURIComponent(this.userId)}` : '/profile';
        const sourcePin = this.pinId ? `?pinId=${encodeURIComponent(this.pinId)}` : '';

        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({
            userName,
            isOwnProfile: !this.userId,
            showSubscription: Boolean(this.userId),
            isOtherUser: Boolean(this.userId),
            chatUrl: `/chats?user=${this.userId}`,
            profileTitle: this.userId ? 'Идеи автора' : 'Ваши сохраненные идеи',
            pinsUrl: `${profileUrl}/pins${sourcePin}`,
            boardsUrl: `${profileUrl}/boards${sourcePin}`,
            userAvatarUrl,
            userInitial: userName.trim().charAt(0).toUpperCase() || 'П',
            followersLabel,
            isPinsTab: this.activeTab === 'pins',
            isBoardsTab: this.activeTab === 'boards',
            actionText: this.activeTab === 'pins' ? 'Создать пин' : 'Создать доску',
        });

        this.element = wrapper.firstElementChild as DomRoot;
        const initialAvatar = this.element.querySelector<HTMLImageElement>('.profile-avatar');
        if (initialAvatar) this.attachAvatarFallback(initialAvatar);
        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());

        this.setupEvents();
        void this.loadContent();
        return this.element;
    }

    /** Загружает содержимое вкладки с backend. */
    async loadContent() {
        if (this.userId) {
            await this.loadAuthorContent();
            return;
        }
        try {
            // The profile endpoint is the source of truth. Do not rely only on
            // stale localStorage values after a refresh or profile update.
            this.profile = await fetchMyProfile();
            if (this.isDestroyed || !this.element?.isConnected) return;

            localStorage.setItem('isAuth', 'true');
            localStorage.setItem('userId', String(this.profile.user_id));
            localStorage.setItem('userName', this.profile.name || '');
            localStorage.setItem('userTag', this.profile.user_tag || '');
            localStorage.setItem('userAvatarUrl', this.profile.avatar_url || '');
            this.renderProfileSummary(this.profile);
            this.header?.refresh();

            if (this.activeTab === 'pins') {
                // Dev-only endpoint: not part of the documented API v1 contract.
                const pins = await fetchUserSavedPins(this.profile.user_id);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderPins(pins);
            } else {
                // Contract endpoint: includes private desks owned by current user.
                const boards = await fetchMyDesks();
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderBoards(boards);
            }
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            if (isApiError(error) && error.status === 401) {
                this.header?.refresh();
                this.showContentMessage('Сессия истекла. Войдите в аккаунт, чтобы посмотреть свой профиль.');
                return;
            }
            this.showContentMessage(getErrorMessage(error) || 'Не удалось загрузить данные профиля.');
        }
    }

    /** Данные автора берём из пина, поскольку отдельного API чужого профиля пока нет. */
    async loadAuthorContent(): Promise<void> {
        try {
            if (this.pinId) {
                const pin = await fetchPinById(this.pinId);
                if (this.isDestroyed || !this.element?.isConnected) return;
                if (pin.author && String(pin.author.user_id) === this.userId) {
                    this.renderProfileSummary(pin.author);
                }
            }
            if (!this.pinId && this.userId) {
                try {
                    const author = await fetchUserProfile(Number(this.userId));
                    if (this.isDestroyed || !this.element?.isConnected) return;
                    this.renderProfileSummary(author);
                } catch (error: unknown) {
                    if (!isApiError(error) || (error.status !== 404 && error.status !== 405)) throw error;
                }
            }
            if (this.activeTab === 'boards') {
                const boards = await fetchUserPublicDesks(this.userId);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderBoards(boards);
            } else {
                const pins = await fetchUserSavedPins(this.userId);
                if (this.isDestroyed || !this.element?.isConnected) return;
                this.renderPins(pins);
            }
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.showContentMessage(getErrorMessage(error) || 'Не удалось загрузить данные автора.');
        }
    }

    renderProfileSummary(profile: User): void {
        if (this.userId && typeof profile.is_subscribed === 'boolean') {
            syncSubscriptionStorage(this.userId, profile.is_subscribed);
            // Обновляем состояние кнопки без повторного вызова loadAuthorContent
            const btn = this.element.querySelector<HTMLButtonElement>('.profile-subscription');
            if (btn) {
                btn.classList.toggle('btn-first', !profile.is_subscribed);
                btn.classList.toggle('btn-second', profile.is_subscribed);
                btn.setAttribute('aria-pressed', String(profile.is_subscribed));
                btn.textContent = profile.is_subscribed ? 'Вы подписаны' : 'Подписаться';
            }
        }

        const name = profile.name || profile.user_tag || 'Пользователь';
        const nameElement = this.element.querySelector(this.userId ? '[data-author-name]' : '.profile-user-name');
        if (nameElement) nameElement.textContent = name;

        const followersElement = this.element.querySelector('.profile-followers');
        if (followersElement) {
            followersElement.textContent = Number.isFinite(profile.followers_count)
                ? formatFollowers(Number(profile.followers_count))
                : 'Подписчики: —';
        }

        const avatar = this.element.querySelector<HTMLImageElement>('.profile-avatar');
        if (avatar) {
            avatar.src = resolveAvatarUrl(profile.avatar_url);
            this.attachAvatarFallback(avatar);
        }
    }

    attachAvatarFallback(image: HTMLImageElement): void {
        image.addEventListener('error', () => {
            if (!image.src.endsWith(DEFAULT_AVATAR_URL)) image.src = DEFAULT_AVATAR_URL;
        }, { once: true });
    }

    /**
     * Рендерит сохранённые пины, полученные с сервера.
     *
     * @param {Array<Object>} pins
     */
    renderPins(pins: Pin[]): void {
        const grid = this.element.querySelector<HTMLElement>('#profilePinsGrid');
        grid.replaceChildren();

        this.pinColumns.disconnect();
        this.pinColumns.append(grid, pins);
        this.showContentMessage(pins.length ? '' : (this.userId ? 'У автора пока нет пинов.' : 'Пока нет сохранённых пинов.'));
    }

    /**
     * Рендерит доски, полученные с сервера.
     *
     * @param {Array<Object>} boards
     */
    renderBoards(boards: Desk[]): void {
        const grid = this.element.querySelector<HTMLElement>('#profileBoardsGrid');
        grid.replaceChildren();

        const fragment = document.createDocumentFragment();
        boards.forEach((board) => fragment.append(new BoardCard(board).render()));
        grid.append(fragment);
        this.showContentMessage(boards.length ? '' : (this.userId ? 'У автора пока нет доступных досок.' : 'Пока нет досок. Создайте первую доску.'));
    }

    /**
     * Показывает или скрывает сообщение под сеткой.
     *
     * @param {string} message
     */
    showContentMessage(message: string): void {
        const state = this.element?.querySelector('#profileContentState');
        if (!state) return;
        state.textContent = message;
        state.hidden = !message;
    }

    /** Подключает обработчики элементов страницы. */
    setupEvents() {
        if (this.userId) {
            window.addEventListener('app:subscription-changed', () => void this.loadAuthorContent(), {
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

        toggle.addEventListener('click', () => {
            const isOpen = !menu.hidden;
            menu.hidden = isOpen;
            toggle.setAttribute('aria-expanded', String(!isOpen));
        });

        createPin.addEventListener('click', () => {
            this.router.navigateTo('/create-pin');
        });

        createBoard.addEventListener('click', () => {
            this.router.navigateTo('/create-board');
        });

        document.addEventListener('click', (event) => {
            if (!this.element?.isConnected) return;

            if (!toggle.contains(event.target as Node) && !menu.contains(event.target as Node)) {
                menu.hidden = true;
                toggle.setAttribute('aria-expanded', 'false');
            }
        });
    }


    /** Обновляет шапку после изменения авторизации. */
    refreshHeader() {
        this.header?.refresh();
    }

    /** Освобождает ресурсы страницы. */
    destroy() {
        this.subscriptionEvents.abort();
        this.pinColumns.disconnect();
        this.isDestroyed = true;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
