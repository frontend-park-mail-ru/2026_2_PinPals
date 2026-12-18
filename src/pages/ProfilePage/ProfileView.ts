import { createLink } from '../../components/createLink';
import { PinColumns } from '../../components/PinCard/pinColumns';
import type { Pin, User } from '../../types/models';
import type { DomRoot } from '../../types/dom';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';
import { formatCount } from '../../utils/formatCount';
import template from './ProfilePage.hbs';

export class ProfileView {
    private pinColumns = new PinColumns();
    readonly element: DomRoot;

    constructor(
        private readonly userId: string | null,
        activeTab: 'pins' | 'boards',
        pinId: string | null,
        session: { name: string | null; tag: string | null; avatarUrl: string | null },
    ) {
        const userName = this.userId ? 'Пользователь' : session.name
            || session.tag
            || 'Пользователь';
        const userAvatarUrl = resolveAvatarUrl(this.userId ? '' : session.avatarUrl);
        const followersLabel = 'Подписчики: —';
        const profileUrl = this.userId ? `/profile/${encodeURIComponent(this.userId)}` : '/profile';
        const sourcePin = pinId ? `?pinId=${encodeURIComponent(pinId)}` : '';

        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({
            userName,
            isOwnProfile: !this.userId,
            showSubscription: Boolean(this.userId),
            chatUrl: `/chats?user=${this.userId}`,
            profileTitle: this.userId ? '' : 'Ваши сохраненные идеи',
            pinsUrl: `${profileUrl}/pins${sourcePin}`,
            boardsUrl: `${profileUrl}/boards${sourcePin}`,
            userAvatarUrl,
            userInitial: userName.trim().charAt(0).toUpperCase() || 'П',
            followersLabel,
            isPinsTab: activeTab === 'pins',
            isBoardsTab: activeTab === 'boards',
        });

        this.element = wrapper.firstElementChild as DomRoot;
        const initialAvatar = this.element.querySelector<HTMLImageElement>('.profile-avatar');
        if (initialAvatar) this.attachAvatarFallback(initialAvatar);
    }

    renderProfileSummary(profile: User): void {
        if (this.userId && typeof profile.is_subscribed === 'boolean') {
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
                ? formatCount(Number(profile.followers_count), ['подписчик', 'подписчика', 'подписчиков'])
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
        this.showContentMessage(pins.length ? '' : (this.userId ? 'Автор пока не добавил пины' : 'Поделитесь первой идеей'), 'pin');
    }

    showBoardsState(hasBoards: boolean): void {
        this.showContentMessage(hasBoards ? '' : (this.userId ? 'У автора пока нет доступных досок' : 'Соберите любимые идеи на первой доске'), 'board');
    }

    /**
     * Показывает или скрывает сообщение под сеткой.
     *
     * @param {string} message
     */
    showContentMessage(message: string, action?: 'pin' | 'board'): void {
        const state = this.element?.querySelector('#profileContentState');
        if (!state) return;
        state.textContent = message;
        if (message && action && !this.userId) state.append(createLink(action));
        state.hidden = !message;
    }

    destroy(): void {
        this.pinColumns.disconnect();
    }
}
