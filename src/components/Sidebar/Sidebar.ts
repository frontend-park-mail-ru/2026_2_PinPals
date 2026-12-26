// Боковое меню, выбранный раздел и подключение индикаторов событий.
import './Sidebar.scss';
import { startChatInbox } from '../../data/chatInbox';
import { Notifications } from '../Notifications/Notifications';
import template from './Sidebar.hbs';
import { fetchFestivalProfile } from '../../api/festivals';
import { getUserId, isAuthenticated } from '../../data/session';

/**
 * Боковое меню. Создаётся один раз в app.ts и живёт поверх любых страниц.
 * Ссылки обрабатывает глобальный обработчик кликов роутера.
 */
export class Sidebar {
    notifications: Notifications;
    private element: HTMLElement | null = null;
    private roleUser: string | null = null;
    private roleRequest?: AbortController;

    // Создаёт меню и подключает к нему уведомления и сообщения.
    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as HTMLElement;

        this.notifications = new Notifications();
        window.addEventListener('app:session-changed', () => this.syncAdminLink());
        window.addEventListener('storage', () => this.syncAdminLink());
        startChatInbox(this.element.querySelector('.sidebar-item--chats'));
        const createMenu = this.element.querySelector<HTMLDetailsElement>('.sidebar-create');
        // Закрывает меню создания при выборе ссылки.
        createMenu.addEventListener('click', event => {
            if ((event.target as Element).closest('a')) createMenu.open = false;
        });
        // Закрывает меню создания по Escape и возвращает фокус.
        createMenu.addEventListener('keydown', event => {
            if (event.key === 'Escape' && createMenu.open) {
                createMenu.open = false;
                createMenu.querySelector('summary').focus();
            }
        });
        // Закрывает меню создания при уходе фокуса.
        createMenu.addEventListener('focusout', event => {
            if (!createMenu.contains(event.relatedTarget as Node | null)) createMenu.open = false;
        });
        // Скрывает меню создания при нажатии снаружи.
        document.addEventListener('pointerdown', event => {
            if (!createMenu.contains(event.target as Node)) createMenu.open = false;
        });
        return this.element;
    }

    // Отмечает пункт меню, соответствующий текущему пути.
    setActivePath(pathname: string): void {
        this.syncAdminLink();
        this.notifications.close();
        this.notifications.syncSession();
        const path = pathname.replace(/\/$/, '') || '/home';
        for (const link of this.element.querySelectorAll('a.sidebar-item:not(.sidebar-item--notifications)')) {
            const href = link.getAttribute('href');
            if (href === path || (href === '/festival' && path.startsWith('/festivals/'))) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        }
    }

    private syncAdminLink(): void {
        const userId = isAuthenticated() ? getUserId() : null;
        if (this.roleUser === userId) return;

        this.roleUser = userId;
        this.roleRequest?.abort();
        const link = this.element.querySelector<HTMLAnchorElement>('[data-admin-link]');
        link.hidden = true;
        if (!userId) return;

        this.roleRequest = new AbortController();
        const { signal } = this.roleRequest;
        void fetchFestivalProfile(signal).then(profile => {
            if (!signal.aborted) link.hidden = !profile.is_admin;
        }).catch(() => {
            if (!signal.aborted) this.roleUser = null;
        });
    }

}
