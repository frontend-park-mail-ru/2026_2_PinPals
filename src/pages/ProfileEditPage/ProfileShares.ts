import { fetchShares, revokeShare } from '../../api/social';
import { confirmAction } from '../../components/Modal/confirmAction';
import { savedShareAddress, shareDetails, storeShareAddress } from '../../components/ShareDialog/shareDetails';
import { getUserId } from '../../data/session';
import type { Share } from '../../types/models';
import { getErrorMessage, isApiError } from '../../utils/errors';
import template from './ProfileShare.hbs';

export class ProfileShares {
    private before?: number;
    private loading = false;
    private userId = getUserId();

    constructor(private root: HTMLElement, private signal: AbortSignal) {
        this.more.addEventListener('click', () => void this.load(), { signal });
        void this.load();
    }

    private get more() { return this.root.querySelector<HTMLButtonElement>('[data-share-more]'); }
    private get list() { return this.root.querySelector<HTMLElement>('[data-share-list]'); }
    private get status() { return this.root.querySelector<HTMLElement>('[data-share-status]'); }

    private async load() {
        if (this.loading || this.signal.aborted) return;
        this.loading = true;
        this.more.hidden = true;
        this.status.textContent = 'Загружаем ссылки…';
        try {
            let entries: Share[];
            do {
                const page = await fetchShares(this.before, this.signal);
                const now = Date.now();
                entries = page.items.filter(share => !share.revoked_at && (!share.expires_at || Date.parse(share.expires_at) > now));
                const next = page.next_before_id;
                this.before = next > 0 && (!this.before || next < this.before) ? next : undefined;
            } while (!entries.length && this.before && !this.signal.aborted);

            if (this.signal.aborted) return;
            this.list.append(...entries.map(share => this.render(share)));
            this.status.textContent = this.list.childElementCount ? '' : 'У вас пока нет активных ссылок';
            this.more.textContent = 'Показать ещё';
            this.more.hidden = !this.before;
        } catch (error: unknown) {
            if (this.signal.aborted) return;
            this.status.textContent = getErrorMessage(error);
            this.more.textContent = 'Повторить';
            this.more.hidden = false;
        } finally {
            this.loading = false;
        }
    }

    private render(share: Share): HTMLElement {
        const url = savedShareAddress(this.userId, share);
        const kind = share.resource_type === 'pin' ? 'Пин' : 'Доска';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({ ...share, url, kind, created: new Date(share.created_at).toLocaleDateString('ru-RU') });
        const row = wrapper.firstElementChild as HTMLElement;
        const { signal } = this;
        const details = row.querySelector('details');
        const preview = row.querySelector('[data-share-details]');
        details.addEventListener('toggle', async () => {
            if (!details.open || preview.hasChildNodes()) return;
            preview.textContent = 'Загружаем публикацию…';
            try {
                const result = await shareDetails(share, url);
                if (signal.aborted) return;
                preview.innerHTML = result.html;
                const summary = row.querySelector('summary strong');
                if (result.title) summary.textContent = result.title;
            } catch {
                preview.textContent = 'Публикация сейчас недоступна';
            }
        }, { signal });
        row.querySelector('[data-copy-share]')?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(url);
                this.status.textContent = 'Ссылка скопирована';
            } catch {
                row.querySelector('input')?.select();
                this.status.textContent = 'Скопируйте выделенный адрес вручную';
            }
        }, { signal });

        const revoke = row.querySelector<HTMLButtonElement>('[data-revoke-share]');
        revoke.addEventListener('click', async () => {
            revoke.disabled = true;
            try {
                if (!await confirmAction('Отозвать ссылку?', 'Отозвать', signal)) return;
                try {
                    await revokeShare(share.id);
                } catch (error: unknown) {
                    if (!isApiError(error) || error.status !== 404) throw error;
                }
                storeShareAddress(this.userId, share);
                row.remove();
                if (!this.list.childElementCount && this.before) void this.load();
                else this.status.textContent = this.list.childElementCount ? 'Ссылка отозвана' : 'Активных ссылок больше нет';
            } catch (error: unknown) {
                if (!signal.aborted) this.status.textContent = getErrorMessage(error);
            } finally {
                revoke.disabled = false;
            }
        }, { signal });
        return row;
    }
}
