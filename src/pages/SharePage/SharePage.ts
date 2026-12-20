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

    constructor(private token: string, router: Router) {
        this.header = new Header({ router });
    }

    render() {
        this.element = document.createElement('div');
        this.element.className = 'share-page';
        this.element.innerHTML = template({ message: 'Открываем ссылку…' });
        this.element.prepend(this.header.render());
        void this.load();
        return this.element;
    }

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
            const unavailable = isApiError(error) && [400, 404, 410].includes(error.status);
            card.outerHTML = template({
                error: true,
                message: unavailable ? 'Ссылка недействительна или устарела' : 'Не удалось открыть ссылку',
            });
        }
    }

    refreshHeader() { this.header.refresh(); }
    destroy() { this.header.destroy(); }
}
