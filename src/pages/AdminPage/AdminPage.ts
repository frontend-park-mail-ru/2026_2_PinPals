import './AdminPage.scss';
import { deletePin, fetchPins } from '../../api/pins';
import { fetchFestivalProfile } from '../../api/festivals';
import { Header } from '../../components/Header/Header';
import { confirmAction } from '../../components/Modal/confirmAction';
import type { Router } from '../../routes';
import type { PinCursor } from '../../types/models';
import { getErrorMessage, isApiError } from '../../utils/errors';
import { resolveImageUrl } from '../../utils/images';
import template from './AdminPage.hbs';
import itemsTemplate from './AdminItems.hbs';

export class AdminPage {
    private root: HTMLElement;
    private header: Header;
    private events = new AbortController();
    private cursor: PinCursor | null = null;

    constructor(private router: Router) {}

    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.root = wrapper.firstElementChild as HTMLElement;
        this.header = new Header({ router: this.router });
        this.root.prepend(this.header.render());
        const { signal } = this.events;
        this.root.addEventListener('click', event => {
            const button = (event.target as Element).closest('button');
            if (!button || button.disabled) return;
            if (button.hasAttribute('data-admin-more')) void this.load();
            if (button.hasAttribute('data-delete-pin')) void this.removePin(button);
        }, { signal });
        void this.checkAccess();
        return this.root;
    }

    refreshHeader() { this.header?.refresh(); }

    destroy() {
        this.events.abort();
        this.header?.destroy();
    }

    private get status() { return this.root.querySelector<HTMLElement>('[data-admin-status]'); }
    private get items() { return this.root.querySelector<HTMLElement>('[data-admin-items]'); }
    private get more() { return this.root.querySelector<HTMLButtonElement>('[data-admin-more]'); }

    private async checkAccess() {
        const { signal } = this.events;
        this.status.textContent = 'Проверяем доступ…';
        try {
            const profile = await fetchFestivalProfile(signal);
            if (signal.aborted) return;
            if (profile.is_admin) await this.load();
            else this.status.textContent = 'Этот раздел доступен администраторам';
        } catch (error: unknown) {
            if (!signal.aborted) this.status.textContent = getErrorMessage(error);
        }
    }

    private async load() {
        const { signal } = this.events;
        this.more.hidden = true;
        this.status.textContent = 'Загружаем пины…';
        try {
            const page = await fetchPins(undefined, this.cursor, signal);
            if (signal.aborted) return;
            this.items.insertAdjacentHTML('beforeend', itemsTemplate({
                pins: page.pins.map(pin => ({ ...pin, image_url: resolveImageUrl(pin.image_url) })),
            }));
            const next = page.next_cursor ?? null;
            this.cursor = next && JSON.stringify(next) !== JSON.stringify(this.cursor) ? next : null;
            this.status.textContent = this.items.childElementCount ? '' : 'Пока нет пинов';
            this.more.textContent = 'Показать ещё';
            this.more.hidden = !this.cursor;
        } catch (error: unknown) {
            if (signal.aborted) return;
            this.status.textContent = getErrorMessage(error);
            this.more.textContent = 'Повторить';
            this.more.hidden = false;
        }
    }

    private async removePin(button: HTMLButtonElement) {
        const row = button.closest<HTMLElement>('[data-pin]');
        const { signal } = this.events;
        button.disabled = true;
        try {
            if (!await confirmAction('Удалить пин для всех пользователей?', 'Удалить', signal)) return;
            try {
                await deletePin(row.dataset.pin);
            } catch (error: unknown) {
                if (!isApiError(error) || error.status !== 404) throw error;
            }
            if (signal.aborted) return;
            row.remove();
            this.status.textContent = 'Пин больше не доступен';
        } catch (error: unknown) {
            if (!signal.aborted) this.status.textContent = getErrorMessage(error);
        } finally {
            button.disabled = false;
        }
    }
}
