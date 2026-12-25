// Обновление шапки профиля, аватара и галерей.
import { createLink } from '../../components/createLink';
import { PinColumns } from '../../components/PinCard/pinColumns';
import type { FestivalProfile, Pin, User } from '../../types/models';
import type { DomRoot } from '../../types/dom';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';
import { formatCount } from '../../utils/formatCount';
import template from './ProfilePage.hbs';
import tabsTemplate from './ProfileTabs.hbs';

export type ProfileTab = 'pins' | 'boards' | 'subscriptions' | 'liked' | 'history';

const tabLabels: Record<ProfileTab, string> = {
    pins: 'Пины', boards: 'Доски', subscriptions: 'Мои подписки',
    liked: 'Мне понравилось', history: 'История просмотров',
};

export class ProfileView {
    private pinColumns = new PinColumns();
    readonly element: DomRoot;

    // Сохраняет ссылки на разметку и контекст профиля.
    constructor(
        private readonly userId: string | null,
        activeTab: ProfileTab,
        pinId: string | null,
        session: { name: string | null; tag: string | null; avatarUrl: string | null },
    ) {
        const userName = this.userId ? 'Пользователь' : session.name
            || session.tag
            || 'Пользователь';
        const userAvatarUrl = resolveAvatarUrl(this.userId ? '' : session.avatarUrl);
        const profileUrl = this.userId ? `/profile/${encodeURIComponent(this.userId)}` : '/profile';
        const sourcePin = pinId ? `?pinId=${encodeURIComponent(pinId)}` : '';

        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({
            userName,
            isOwnProfile: !this.userId,
            showSubscription: Boolean(this.userId),
            chatUrl: `/chats?user=${this.userId}`,
            profileTitle: this.userId ? '' : 'Ваши сохраненные идеи',
            profileTabs: tabsTemplate({
                isOwnProfile: !this.userId,
                pinsUrl: `${profileUrl}/pins${sourcePin}`,
                boardsUrl: `${profileUrl}/boards${sourcePin}`,
                isPinsTab: activeTab === 'pins',
                isBoardsTab: activeTab === 'boards',
                isSubscriptionsTab: activeTab === 'subscriptions',
                isLikedTab: activeTab === 'liked',
                isHistoryTab: activeTab === 'history',
            }),
            userAvatarUrl,
            userInitial: userName.trim().charAt(0).toUpperCase() || 'П',
            isBoardsTab: activeTab === 'boards',
            isSubscriptionsTab: activeTab === 'subscriptions',
            contentLabel: tabLabels[activeTab],
        });

        this.element = wrapper.firstElementChild as DomRoot;
        const initialAvatar = this.element.querySelector<HTMLImageElement>('.profile-avatar');
        if (initialAvatar) this.attachAvatarFallback(initialAvatar);
    }

    // Заполняет имя, описание, аватар и данные о подписчиках.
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
        for (const element of this.element.querySelectorAll(this.userId ? '[data-author-name]' : '.profile-user-name')) {
            element.textContent = name;
        }

        if (Number.isFinite(profile.followers_count)) {
            this.setStat('followers', profile.followers_count, ['подписчик', 'подписчика', 'подписчиков']);
        }

        const avatar = this.element.querySelector<HTMLImageElement>('.profile-avatar');
        if (avatar) {
            avatar.src = resolveAvatarUrl(profile.avatar_url);
            this.attachAvatarFallback(avatar);
        }
    }

    renderFestivalStats(profile: FestivalProfile): void {
        this.setStat('coins', profile.coins, ['фестивальная монета', 'фестивальные монеты', 'фестивальных монет']);
        this.setStat('wins', profile.wins, ['победа на фестивале', 'победы на фестивалях', 'побед на фестивалях']);
    }

    private setStat(key: 'followers' | 'coins' | 'wins', value: number, words: [string, string, string]): void {
        const stat = this.element.querySelector<HTMLElement>(`[data-profile-${key}]`);
        if (!stat || !Number.isFinite(value)) return;
        const label = formatCount(value, words);
        stat.querySelector('span').textContent = String(value);
        stat.setAttribute('aria-label', label);
        stat.title = label;
        stat.hidden = false;
    }

    // Подставляет стандартный аватар при ошибке загрузки изображения.
    attachAvatarFallback(image: HTMLImageElement): void {
        // Использует стандартный аватар, если исходный не загрузился.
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
        this.appendPins(pins);
        this.showContentMessage(pins.length ? '' : (this.userId ? 'Автор пока не добавил пины' : 'Поделитесь первой идеей'), 'pin');
    }

    appendPins(pins: Pin[]): void {
        this.pinColumns.append(this.element.querySelector<HTMLElement>('#profilePinsGrid'), pins);
    }

    // Переключает галерею досок и подсказку для пустого списка.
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

    // Останавливает пересчёт сетки карточек профиля.
    destroy(): void {
        this.pinColumns.disconnect();
    }
}
