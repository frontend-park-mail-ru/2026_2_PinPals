// Выбор файла для пина и обновление локального предпросмотра.
import { validateImageFile } from '../../data/imageValidation';
import type { DomRoot } from '../../types/dom';

export class PinImageUpload {
    file: File | null = null;
    private previewUrl: string | null = null;

    // Подключает выбор и перетаскивание файла в область загрузки.
    constructor(private readonly element: DomRoot) {
        const fileInput = element.querySelector<HTMLInputElement>('#pinImageInput');
        const uploadLabel = element.querySelector<HTMLElement>('#pinUploadLabel');

        // Берёт первый файл из поля выбора изображения.
        fileInput.addEventListener('change', () => {
            const [file] = fileInput.files || [];
            this.setSelectedFile(file || null);
        });

        // Подсвечивает область, над которой держат файл.
        uploadLabel.addEventListener('dragover', (event) => {
            event.preventDefault();
            uploadLabel.classList.add('is-dragging');
        });

        // Снимает подсветку, когда файл уносят за пределы области.
        uploadLabel.addEventListener('dragleave', () => {
            uploadLabel.classList.remove('is-dragging');
        });

        // Принимает первый перетащенный файл и снимает подсветку.
        uploadLabel.addEventListener('drop', (event: DragEvent) => {
            event.preventDefault();
            uploadLabel.classList.remove('is-dragging');

            const [file] = event.dataTransfer?.files || [];

            if (file) {
                this.setSelectedFile(file);
            }
        });

        // Сбрасывает выбранный файл и очищает поле загрузки.
        element.querySelector('#removePinImage').addEventListener('click', () => {
            this.setSelectedFile(null);
            fileInput.value = '';
        });
    }

    /**
     * Показывает предпросмотр выбранного файла.
     *
     * @param {File|null} file
     */
    private setSelectedFile(file: File | null): void {
        const error = this.element.querySelector('#pinImageError');
        const preview = this.element.querySelector<HTMLImageElement>('#pinImagePreview');
        const placeholder = this.element.querySelector('#pinUploadPlaceholder');
        const removeButton = this.element.querySelector('#removePinImage');

        error.textContent = '';
        // Показывает причину отклонения файла изображения.
        const rejectFile = (message: string): void => {
            if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
            this.previewUrl = null;
            this.file = null;
            preview.removeAttribute('src');
            preview.hidden = true;
            placeholder.hidden = false;
            removeButton.hidden = true;
            error.textContent = message;
        };
        const validation = file ? validateImageFile(file) : '';
        if (validation) {
            rejectFile(validation);
            return;
        }

        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = null;
        this.file = file;

        if (file) {
            this.previewUrl = URL.createObjectURL(file);
            preview.src = this.previewUrl;
            preview.hidden = false;
            placeholder.hidden = true;
            removeButton.hidden = false;

            const image = new Image();
            const previewUrl = this.previewUrl;

            image.onload = /* Проверяет пропорции загруженного изображения для предпросмотра. */ () => {
                if (this.previewUrl !== previewUrl) return;
                const ratio = image.width / image.height;

                if (ratio < 0.5 || ratio > 1.8) {
                    rejectFile(
                        'Недопустимые пропорции изображения. ' +
                        'Загрузите изображение не слишком узкое и не слишком широкое'
                    );
                }
            };

            image.onerror = /* Сообщает об ошибке чтения текущего файла. */ () => {
                if (this.previewUrl === previewUrl) rejectFile('Не удалось прочитать изображение');
            };

            image.src = previewUrl;
        } else {
            preview.removeAttribute('src');
            preview.hidden = true;
            placeholder.hidden = false;
            removeButton.hidden = true;
        }
    }

    // Освобождает ресурсы локального предпросмотра при уходе со страницы.
    destroy(): void {
        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = null;
    }
}
