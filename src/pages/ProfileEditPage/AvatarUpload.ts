import { validateImageFile } from '../../data/imageValidation';
import type { DomRoot } from '../../types/dom';
import { resolveAvatarUrl } from '../../utils/images';

export class AvatarUpload {
    file: File | null = null;
    cleared = false;
    private previewObjectUrl: string | null = null;

    constructor(private readonly element: DomRoot) {
        this.setup();
    }

    reset(avatarUrl: string): void {
        this.file = null;
        this.cleared = false;
        this.destroy();
        this.element.querySelector<HTMLInputElement>('#profileEditAvatarInput').value = '';
        this.updateAvatarPreview(avatarUrl);
    }

    /**
     * Подключает выбор файла аватара: перетаскивание, предпросмотр и удаление.
     */
    private setup() {
        const fileInput = this.element.querySelector<HTMLInputElement>('#profileEditAvatarInput');
        const dropzone = this.element.querySelector('#profileAvatarDropzone');
        const removeBtn = this.element.querySelector<HTMLButtonElement>('#profileAvatarRemoveBtn');
        const errorEl = this.element.querySelector('#profileAvatarError');

        const showError = (message: string): void => {
            if (!errorEl) return;
            errorEl.textContent = message;
            errorEl.hidden = !message;
        };

        const applyFile = (file: File): void => {
            const validation = validateImageFile(file);
            if (validation) {
                showError(validation);
                fileInput.value = '';
                return;
            }
            showError('');
            this.cleared = false;
            this.file = file;
            this.renderLocalPreview(file);
        };

        fileInput.addEventListener('change', () => {
            const [file] = fileInput.files || [];
            if (file) applyFile(file);
        });

        // Файл можно перетащить на область аватара.
        dropzone.addEventListener('dragover', (event) => {
            event.preventDefault();
            dropzone.classList.add('is-dragging');
        });
        dropzone.addEventListener('dragleave', () => {
            dropzone.classList.remove('is-dragging');
        });
        dropzone.addEventListener('drop', (event: DragEvent) => {
            event.preventDefault();
            dropzone.classList.remove('is-dragging');
            const [file] = event.dataTransfer?.files || [];
            if (file) applyFile(file);
        });

        removeBtn.addEventListener('click', () => {
            // Отменяем и локальный выбор, и текущее значение с сервера.
            this.destroy();
            this.file = null;
            this.cleared = true;
            fileInput.value = '';
            showError('');
            this.updateAvatarPreview('');
            // Кнопка «Удалить» больше не нужна — превью уже пустое.
            removeBtn.hidden = true;
        });
    }

    /** Создаёт objectURL и показывает предпросмотр выбранного файла. */
    private renderLocalPreview(file: File): void {
        this.destroy();
        this.previewObjectUrl = URL.createObjectURL(file);
        this.updateAvatarPreview(this.previewObjectUrl, true);
        const removeBtn = this.element.querySelector<HTMLButtonElement>('#profileAvatarRemoveBtn');
        if (removeBtn) removeBtn.hidden = false;
    }

    /**
     * Обновляет картинку/плейсхолдер и кнопку «Удалить».
     *
     * @param {string} srcOrRawUrl — либо готовый objectURL (isLocalPreview=true),
     *   либо «сырое» значение avatar_url с сервера.
     * @param {boolean} [isLocalPreview=false]
     */
    private updateAvatarPreview(srcOrRawUrl: string, isLocalPreview = false): void {
        const preview = this.element.querySelector<HTMLImageElement>('#profileAvatarPreview');
        const placeholder = this.element.querySelector('#profileAvatarPlaceholder');
        const removeBtn = this.element.querySelector<HTMLButtonElement>('#profileAvatarRemoveBtn');
        if (!preview || !placeholder) return;

        const hasValue = Boolean(srcOrRawUrl);
        preview.onerror = null;

        if (hasValue) {
            preview.src = isLocalPreview ? srcOrRawUrl : resolveAvatarUrl(srcOrRawUrl);
            preview.hidden = false;
            placeholder.hidden = true;
            preview.onerror = () => {
                preview.hidden = true;
                placeholder.hidden = false;
            };
        } else {
            preview.removeAttribute('src');
            preview.hidden = true;
            placeholder.hidden = false;
        }

        if (removeBtn) removeBtn.hidden = !hasValue;
    }

    destroy(): void {
        if (this.previewObjectUrl) {
            URL.revokeObjectURL(this.previewObjectUrl);
            this.previewObjectUrl = null;
        }
    }

}
