// Подключаем содержимое панели уведомлений к отдельной странице.
import { Header } from '../../components/Header/Header';
import type { Notifications } from '../../components/Notifications/Notifications';
import type { Router } from '../../routes';

export class NotificationsPage {
    private header: Header;

    // Получает общий экземпляр уведомлений и создаёт верхнюю панель.
    constructor(router: Router, private notifications: Notifications) {
        this.header = new Header({ router });
    }

    // Выводит страницу и помещает в неё существующую панель уведомлений.
    render(): HTMLElement {
        const page = document.createElement('div');
        const main = document.createElement('main');
        main.className = 'notifications-main';
        page.append(this.header.render(), main);
        this.notifications.mountPage(main);
        return page;
    }

    // Обновляет верхнюю панель после смены состояния входа.
    refreshHeader(): void {
        this.header.refresh();
    }

    // Возвращает панель уведомлений в меню и освобождает шапку страницы.
    destroy(): void {
        this.notifications.unmountPage();
        this.header.destroy();
    }
}
