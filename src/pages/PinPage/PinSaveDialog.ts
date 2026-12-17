import { addPinToBoard, fetchBoardPreview, fetchMyDesks } from '../../api/boards';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';
import { resolveImageUrl } from '../../utils/images';

export class PinSaveDialog {
    private stopped = false;

    constructor(private readonly element: DomRoot, private readonly pinId: string) {
        const saveModal = this.element.querySelector('#pinSaveModal');
        this.element.querySelector('#pinSaveClose').addEventListener('click', () => { saveModal.hidden = true; });
        saveModal.addEventListener('click', (event) => { if (event.target === saveModal) saveModal.hidden = true; });
    }

    async open(): Promise<void> {
        const modal = this.element.querySelector('#pinSaveModal');
        const list = this.element.querySelector('#pinSaveList');
        this.showSaveMessage('');
        list.textContent = 'Загружаем доски…';
        modal.hidden = false;

        try {
            const desks = await fetchMyDesks();
            if (this.stopped || !this.element?.isConnected) return;
            list.replaceChildren();
            if (!desks.length) {
                list.textContent = 'У вас пока нет досок.';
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

                try {
                    const pins = await fetchBoardPreview(desk.desk_id);

                    if (this.stopped || !this.element.isConnected) return;
                    if (pins.length && pins[0].image_url) {
                        const image = document.createElement('img');
                        image.src = resolveImageUrl(pins[0].image_url);
                        image.alt = '';
                        image.loading = 'lazy';
                        preview.append(image);
                    }
                } catch {
                    // Если превью не загрузилось, оставляем пустую миниатюру.
                }

                option.append(preview, name);
                option.addEventListener('click', () => { this.saveToBoard(desk.desk_id, option); });
                list.append(option);
            }
        } catch (error: unknown) {
            list.textContent = '';
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось загрузить доски.');
        }
    }

    private async saveToBoard(deskId: string | number, option: HTMLButtonElement): Promise<void> {
        option.disabled = true;
        try {
            await addPinToBoard(deskId, this.pinId);
            if (this.stopped || !this.element?.isConnected) return;
            this.element.querySelector('#pinSaveModal').hidden = true;
            const saveBtn = this.element.querySelector<HTMLButtonElement>('[data-action="save"]');
            saveBtn.textContent = 'Сохранено ✓';
            setTimeout(() => { if (!this.stopped && saveBtn) saveBtn.textContent = 'Сохранить'; }, 2000);
        } catch (error: unknown) {
            option.disabled = false;
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось сохранить пин.');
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
