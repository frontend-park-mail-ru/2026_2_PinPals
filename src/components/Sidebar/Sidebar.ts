import './Sidebar.scss';
import { startChatInbox } from '../../data/chatInbox';
import { Notifications } from '../Notifications/Notifications';
import template from './Sidebar.hbs';

/**
 * Боковое меню. Создаётся один раз в app.ts и живёт поверх любых страниц.
 * Ссылки обрабатывает глобальный обработчик кликов роутера.
 */
export class Sidebar {
    notifications: Notifications;
    private element: HTMLElement | null = null;

    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as HTMLElement;

        this.notifications = new Notifications(this.element.querySelector('.sidebar-item--notifications'));
        startChatInbox(this.element.querySelector('.sidebar-item--chats'));
        const createMenu = this.element.querySelector<HTMLDetailsElement>('.sidebar-create');
        createMenu.addEventListener('click', event => {
            if ((event.target as Element).closest('a')) createMenu.open = false;
        });
        createMenu.addEventListener('keydown', event => {
            if (event.key === 'Escape' && createMenu.open) {
                createMenu.open = false;
                createMenu.querySelector('summary').focus();
            }
        });
        createMenu.addEventListener('focusout', event => {
            if (!createMenu.contains(event.relatedTarget as Node | null)) createMenu.open = false;
        });
        document.addEventListener('pointerdown', event => {
            if (!createMenu.contains(event.target as Node)) createMenu.open = false;
        });
        return this.element;
    }

    setActivePath(pathname: string): void {
        this.notifications.close();
        this.notifications.syncSession();
        const path = pathname.replace(/\/$/, '') || '/home';
        for (const link of this.element.querySelectorAll('a.sidebar-item:not(.sidebar-item--notifications)')) {
            if (link.getAttribute('href') === path) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        }
    }

}
