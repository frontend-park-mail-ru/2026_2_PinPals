// Проверяем ссылку на публикацию и показываем результат её открытия.
import './SharePage.scss';
import template from './SharePage.hbs';
import { fetchShare } from '../../api/social';
import { Header } from '../../components/Header/Header';
import type { Router } from '../../routes';
import { resolveImageUrl } from '../../utils/images';
import { isApiError } from '../../utils/errors';

export class SharePage {
    private header: Header;
    private element: HTMLElement;

    // Запоминает токен открытой ссылки и создаёт верхнюю панель.
    constructor(private token: string, router: Router) {
        this.header = new Header({ router });
    }

    // Выводит состояние проверки ссылки и запускает запрос.
    render() {
        this.element = document.createElement('div');
        this.element.className = 'share-page';
        this.element.innerHTML = template({ message: 'Открываем ссылку…' });
        this.element.prepend(this.header.render());
        void this.load();
        return this.element;
    }

    // Проверяет ссылку и показывает карточку публикации или сообщение об ошибке.
    private async load() {
        const card = this.element.querySelector('main');
        try {
            const share = await fetchShare(this.token);
            const pin = share.resource_type === 'pin';
            card.outerHTML = template({
                ...share,
                owner: share.owner_name || share.owner_tag,
                image: resolveImageUrl(share.image_url),
                href: `/${pin ? 'pin' : 'board'}/${share.resource_id}`,
                action: pin ? 'Открыть пин' : 'Открыть доску',
            });
        } catch (error) {
            // Истёкшая или отозванная ссылка получает отдельное сообщение.
            const unavailable = isApiError(error) && [400, 404, 410].includes(error.status);
            card.outerHTML = template({
                error: true,
                message: unavailable ? 'Ссылка недействительна или устарела' : 'Не удалось открыть ссылку',
            });
        }
    }

    // Обновляет верхнюю панель при смене состояния входа.
    refreshHeader() { this.header.refresh(); }
    // Освобождает верхнюю панель при уходе со страницы ссылки.
    destroy() { this.header.destroy(); }
}
