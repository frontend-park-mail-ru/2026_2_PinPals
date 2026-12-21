import { Header } from '../../components/Header/Header';
import type { Notifications } from '../../components/Notifications/Notifications';
import type { Router } from '../../routes';

export class NotificationsPage {
    private header: Header;

    constructor(router: Router, private notifications: Notifications) {
        this.header = new Header({ router });
    }

    render(): HTMLElement {
        const page = document.createElement('div');
        const main = document.createElement('main');
        main.className = 'notifications-main';
        page.append(this.header.render(), main);
        this.notifications.mountPage(main);
        return page;
    }

    refreshHeader(): void {
        this.header.refresh();
    }

    destroy(): void {
        this.notifications.unmountPage();
        this.header.destroy();
    }
}
