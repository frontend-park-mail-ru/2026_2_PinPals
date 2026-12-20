import './Sidebar.scss';
import { startChatInbox } from '../../data/chatInbox';
import { Notifications } from '../Notifications/Notifications';
import template from './Sidebar.hbs';

/**
 * Боковое меню. Создаётся один раз в app.ts и живёт поверх любых страниц.
 * Ссылки обрабатывает глобальный обработчик кликов роутера.
 */
export class Sidebar {
    private notifications: Notifications;
    private element: HTMLElement | null = null;

    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as HTMLElement;

        this.notifications = new Notifications(this.element.querySelector('.sidebar-item--notifications'));
        startChatInbox(this.element.querySelector('.sidebar-item--chats'));
        return this.element;
    }

    setActivePath(pathname: string): void {
        this.notifications.close();
        this.notifications.syncSession();
        const path = pathname.replace(/\/$/, '') || '/home';
        for (const link of this.element.querySelectorAll('.sidebar-item:not(.sidebar-item--notifications)')) {
            if (link.getAttribute('href') === path) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        }
    }

}
