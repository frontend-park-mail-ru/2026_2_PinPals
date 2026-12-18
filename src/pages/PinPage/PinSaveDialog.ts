import { addPinToBoard, fetchBoardPreview, fetchMyDesks } from '../../api/boards';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';
import { resolveImageUrl } from '../../utils/images';

export class PinSaveDialog {
    private stopped = false;
    private saving = false;
    private loadId = 0;

    constructor(private readonly element: DomRoot, private readonly pinId: string) {
        const saveModal = this.element.querySelector('#pinSaveModal');
        const close = () => {
            if (this.saving) return;
            this.loadId++;
            saveModal.hidden = true;
        };
        this.element.querySelector('#pinSaveClose').addEventListener('click', close);
        saveModal.addEventListener('click', event => { if (event.target === saveModal) close(); });
    }

    async open(): Promise<void> {
        const loadId = ++this.loadId;
        const modal = this.element.querySelector('#pinSaveModal');
        const list = this.element.querySelector('#pinSaveList');
        this.showSaveMessage('');
        list.textContent = 'Загружаем доски…';
        modal.hidden = false;

        try {
            const desks = await fetchMyDesks();
            if (loadId !== this.loadId || this.stopped || !this.element?.isConnected) return;
            list.replaceChildren();
            if (!desks.length) {
                list.textContent = 'Создайте первую доску для этого пина';
                return;
            }
            for (const desk of desks) {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = 'pin-save-option';

                const preview = document.createElement('span');
                preview.className = 'pin-save-preview';

                const name = document.createElement('span');
                name.className = 'pin-save-name';
                name.textContent = desk.name || 'Без названия';

                option.append(preview, name);
                option.addEventListener('click', () => { void this.save(desk.desk_id); });
                list.append(option);
                const showPreview = (url?: string) => {
                    if (!url || loadId !== this.loadId || this.stopped) return;
                    const image = document.createElement('img');
                    image.src = resolveImageUrl(url);
                    image.alt = '';
                    image.loading = 'lazy';
                    preview.append(image);
                };
                if (desk.preview_images) {
                    showPreview(desk.preview_images[0]);
                } else if (desk.pins_count !== 0) {
                    fetchBoardPreview(desk.desk_id).then(pins => showPreview(pins[0]?.image_url)).catch(() => {
                        // Доску можно выбрать и без миниатюры.
                    });
                }
            }
        } catch (error: unknown) {
            if (loadId !== this.loadId || this.stopped) return;
            list.textContent = '';
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось загрузить доски');
        }
    }

    private async save(deskId: string | number): Promise<void> {
        if (this.saving) return;
        this.saving = true;
        const modal = this.element.querySelector('#pinSaveModal');
        const controls = modal.querySelectorAll('button');
        controls.forEach(control => { control.disabled = true; });
        this.showSaveMessage('');
        modal.setAttribute('aria-busy', 'true');
        try {
            await addPinToBoard(deskId, this.pinId);
            if (this.stopped || !this.element?.isConnected) return;
            this.loadId++;
            modal.hidden = true;
            const saveBtn = this.element.querySelector<HTMLButtonElement>('[data-action="save"]');
            saveBtn.textContent = 'Сохранено ✓';
            setTimeout(() => { if (!this.stopped && saveBtn) saveBtn.textContent = 'Сохранить'; }, 2000);
        } catch (error: unknown) {
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось сохранить пин');
        } finally {
            modal.removeAttribute('aria-busy');
            this.saving = false;
            controls.forEach(control => { control.disabled = false; });
        }
    }

    private showSaveMessage(message: string): void {
        const el = this.element?.querySelector('#pinSaveMessage');
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;
    }

    destroy(): void {
        this.stopped = true;
    }
}
