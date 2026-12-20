import './Notifications.scss';
import template from './Notifications.hbs';
import notification from './notification.hbs';
import { fetchNotifications, fetchUnreadCount, markRead } from '../../api/social';
import { fetchUserProfile } from '../../api/user';
import { getUserId, isAuthenticated } from '../../data/session';
import type { AppNotification } from '../../types/models';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';

const messages = {
    pin_like: 'Отметка «Нравится» на вашем пине',
    pin_comment: 'Новый комментарий к вашему пину',
    follow: 'У вас новый подписчик',
};

function destination(item: AppNotification) {
    if (item.type === 'follow') return `/profile/${item.actor_id || item.resource_id}`;
    if (!item.resource_id) return '/home';
    const comment = item.comment_id ? `?comment=${item.comment_id}` : '';
    return `/pin/${item.resource_id}${comment}`;
}

export class Notifications {
    private panel: HTMLElement;
    private list: HTMLElement;
    private status: HTMLElement;
    private error: HTMLElement;
    private more: HTMLButtonElement;
    private readAll: HTMLButtonElement;
    private beforeId?: number;
    private userId: string | null = null;
    private version = 0;
    private unreadCount = 0;
    private avatars = new Map<number, Promise<string>>();

    constructor(private bell: HTMLElement) {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.panel = wrapper.firstElementChild as HTMLElement;
        this.list = this.panel.querySelector('.notifications-list');
        this.status = this.panel.querySelector('.notifications-status');
        this.error = this.panel.querySelector('.notifications-error');
        this.more = this.panel.querySelector('.notifications-more');
        this.readAll = this.panel.querySelector('.notifications-read');
        document.body.append(this.panel);

        bell.addEventListener('click', event => {
            if (!isAuthenticated()) return;
            event.preventDefault();
            if (this.panel.hidden) this.open();
            else this.close();
        });
        this.panel.querySelector('button').addEventListener('click', () => this.close());
        this.more.addEventListener('click', () => this.load(this.beforeId));
        this.readAll.addEventListener('click', () => this.read());
        this.list.addEventListener('click', event => {
            const link = (event.target as Element).closest<HTMLAnchorElement>('a');
            if (!link) return;
            if (link.hasAttribute('data-unread')) void this.read(Number(link.dataset.id));
            this.close();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !this.panel.hidden) this.close();
        });
        document.addEventListener('click', event => {
            const target = event.target as Node;
            if (!this.panel.hidden && !bell.contains(target) && !this.panel.contains(target)) this.close();
        });
        window.addEventListener('app:session-changed', () => this.syncSession());
        window.addEventListener('storage', () => this.syncSession());
        document.addEventListener('visibilitychange', () => this.refreshCount());
        window.setInterval(() => this.refreshCount(), 30000);
    }

    syncSession() {
        const userId = isAuthenticated() ? getUserId() : null;
        if (this.userId === userId) return;
        this.close();
        this.version++;
        this.userId = userId;
        this.unreadCount = 0;
        this.setUnread(false);
        void this.refreshCount();
    }

    private setUnread(unread: boolean) {
        this.bell.toggleAttribute('data-unread', unread);
        this.bell.setAttribute('aria-label', unread ? 'Уведомления, есть непрочитанные' : 'Уведомления');
    }

    private async refreshCount() {
        if (!this.userId || document.hidden) return;
        const version = this.version;
        try {
            const { count } = await fetchUnreadCount();
            if (version !== this.version) return;
            const changed = this.unreadCount !== count;
            this.unreadCount = count;
            this.setUnread(count > 0);
            if (this.panel.hidden || this.more.disabled) return;
            if (changed && !this.panel.scrollTop) void this.load();
            else this.updateStatus(count > 0);
        } catch {
            // При временной потере сети оставляем последний известный статус.
        }
    }

    private open() {
        this.version++;
        this.bell.setAttribute('aria-expanded', 'true');
        this.panel.hidden = false;
        this.panel.scrollTop = 0;
        this.panel.querySelector('button').focus();
        this.status.textContent = 'Загружаем уведомления…';
        this.readAll.hidden = true;
        this.more.hidden = true;
        this.beforeId = undefined;
        void this.load();
        void this.refreshCount();
    }

    close() {
        if (this.panel.hidden) return;
        this.version++;
        this.bell.setAttribute('aria-expanded', 'false');
        this.panel.hidden = true;
        this.list.replaceChildren();
        this.avatars.clear();
        this.bell.focus({ preventScroll: true });
    }

    private updateStatus(unread: boolean) {
        if (this.more.disabled) return;
        this.readAll.hidden = !unread;
        if (!this.list.childElementCount) this.status.textContent = 'У вас пока нет уведомлений';
        else this.status.textContent = unread ? '' : 'У вас пока нет непрочитанных уведомлений';
    }

    private async load(beforeId?: number) {
        const version = this.version;
        this.more.disabled = true;
        this.error.hidden = true;
        try {
            const page = await fetchNotifications(beforeId);
            if (version !== this.version) return;
            if (!beforeId) this.list.replaceChildren();
            for (const item of page.items) this.append(item);
            this.beforeId = page.next_before_id;
            this.more.hidden = !this.beforeId;
            this.more.textContent = 'Показать ещё';
            this.more.disabled = false;
            const unread = this.list.querySelectorAll('[data-unread]').length;
            this.unreadCount = this.beforeId ? Math.max(unread, this.unreadCount) : unread;
            this.setUnread(this.unreadCount > 0);
            this.updateStatus(this.unreadCount > 0);
        } catch {
            if (version !== this.version) return;
            this.status.textContent = '';
            this.error.textContent = 'Не удалось загрузить уведомления';
            this.error.hidden = false;
            this.more.hidden = false;
            this.more.disabled = false;
            this.more.textContent = 'Повторить';
        }
    }

    private append(item: AppNotification) {
        this.list.insertAdjacentHTML('beforeend', notification({
            ...item, url: destination(item), name: item.actor_name || item.actor_tag || 'Пользователь',
            message: messages[item.type], avatar: DEFAULT_AVATAR_URL,
        }));

        // В уведомлении нет аватара. Запрашиваем профиль один раз для каждого автора.
        const id = item.actor_id;
        if (!id) return;
        if (!this.avatars.has(id)) {
            this.avatars.set(id, fetchUserProfile(id)
                .then(user => resolveAvatarUrl(user.avatar_url)).catch(() => DEFAULT_AVATAR_URL));
        }
        const image = this.list.lastElementChild.querySelector('img');
        image.addEventListener('error', () => { image.src = DEFAULT_AVATAR_URL; }, { once: true });
        void this.avatars.get(id).then(url => { image.src = url; });
    }

    private async read(id?: number) {
        const version = this.version;
        this.readAll.disabled = true;
        try {
            await markRead(id);
            if (!id && version === this.version) {
                this.list.querySelectorAll('[data-unread]').forEach(link => {
                    link.removeAttribute('data-unread');
                    link.querySelector('.visually-hidden')?.remove();
                });
                this.error.hidden = true;
                this.unreadCount = 0;
                this.setUnread(false);
                this.updateStatus(false);
            }
            void this.refreshCount();
        } catch {
            this.error.textContent = 'Не удалось отметить уведомления прочитанными';
            this.error.hidden = false;
        } finally {
            this.readAll.disabled = false;
        }
    }
}
