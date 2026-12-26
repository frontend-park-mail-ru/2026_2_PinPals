import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
// Выбор доски и сохранение открытого пина.
import { addPinToBoard, fetchBoardPreview, fetchMyDesks } from '../../api/boards';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';
import { resolveImageUrl } from '../../utils/images';

export class PinSaveDialog {
    private stopped = false;
    private saving = false;
    private loadId = 0;

    // Находит окно сохранения пина и подключает его закрытие.
    constructor(private readonly element: DomRoot, private readonly pinId: string) {
        const saveModal = this.element.querySelector('#pinSaveModal');
        // Скрывает окно и делает незавершённую загрузку досок неактуальной.
        const close = () => {
            if (this.saving) return;
            this.loadId++;
            saveModal.hidden = true;
        };
        this.element.querySelector('#pinSaveClose').addEventListener('click', close);
        // Закрывает выбор доски при нажатии на подложку.
        saveModal.addEventListener('click', event => { if (event.target === saveModal) close(); });
    }

    // Показывает диалог и загружает доски текущего пользователя.
    async open(): Promise<void> {
        const loadId = ++this.loadId;
        const modal = this.element.querySelector('#pinSaveModal');
        const list = this.element.querySelector('#pinSaveList');
        this.showSaveMessage('');
        list.replaceChildren(createLoadingSkeleton('Загрузка досок', 'rows'));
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
                // Сохраняет открытый пин на выбранную доску.
                option.addEventListener('click', () => { void this.save(desk.desk_id); });
                list.append(option);
                // Подставляет изображение для превью, если окно всё ещё открыто.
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
                    // Оставляет вариант выбора доски без изображения.
                    fetchBoardPreview(desk.desk_id).then(/* Берёт изображение первого пина для превью доски. */ pins => showPreview(pins[0]?.image_url)).catch(() => {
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

    // Добавляет открытый пин в указанную доску и показывает результат.
    private async save(deskId: string | number): Promise<void> {
        if (this.saving) return;
        this.saving = true;
        const modal = this.element.querySelector('#pinSaveModal');
        const controls = modal.querySelectorAll('button');
        // Блокирует кнопки сохранения на время запроса.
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
            // Возвращает подпись кнопки после показа результата.
            setTimeout(() => { if (!this.stopped && saveBtn) saveBtn.textContent = 'Сохранить'; }, 2000);
        } catch (error: unknown) {
            this.showSaveMessage(getErrorMessage(error) || 'Не удалось сохранить пин');
        } finally {
            modal.removeAttribute('aria-busy');
            this.saving = false;
            // Вновь разрешает действия после запроса сохранения.
            controls.forEach(control => { control.disabled = false; });
        }
    }

    // Обновляет сообщение о сохранении в диалоге.
    private showSaveMessage(message: string): void {
        const el = this.element?.querySelector('#pinSaveMessage');
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;
    }

    // Помечает диалог закрытым для ожидающих запросов.
    destroy(): void {
        this.stopped = true;
    }
}
