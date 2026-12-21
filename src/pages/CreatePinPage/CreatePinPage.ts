// Форма публикации пина и сохранения его на выбранную доску.
import { isAuthenticated } from '../../data/session';
import './CreatePinPage.scss';
import { Header } from '../../components/Header/Header';
import { createPinInBoard } from '../../data/pins';
import { PinImageUpload } from './PinImageUpload';
import template from './CreatePinPage.hbs';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';

/**
 * Страница создания пина.
 */
export class CreatePinPage {
    router?: Router;
    header: Header | null;
    element: DomRoot | null;
    private imageUpload: PinImageUpload | null = null;
    boardId: string | null;
    /**
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router]
     */
    // Сохраняет параметры навигации для страницы создания пина.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;
        this.header = null;
        this.element = null;
        this.boardId = new URLSearchParams(window.location.search).get('board');
    }

    /**
     * Создаёт DOM страницы и подключает обработчики формы.
     *
     * @returns {HTMLElement}
     */
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({ backUrl: '/profile/pins', useRouterBack: true });
        this.element = wrapper.firstElementChild as DomRoot;
        this.imageUpload = new PinImageUpload(this.element);

        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        this.setupEvents();

        return this.element;
    }

    /**
     * Подключает выбор файла и отправку формы.
     */
    setupEvents() {
        const descriptionInput = this.element.querySelector<HTMLTextAreaElement>('#pinDescriptionInput');
        const descriptionCounter = this.element.querySelector<HTMLElement>('#pinDescriptionCounter');

        // Ограничение описания: 500 символов и 15 строк
        // Ограничивает размер описания при вводе и обновляет счётчик.
        descriptionInput.addEventListener('input', () => {
            let value = descriptionInput.value;

            // Ограничиваем число строк
            const lines = value.split('\n');

            if (lines.length > 15) {
                value = lines.slice(0, 15).join('\n');
            }

            // Ограничиваем число символов
            if (value.length > 500) {
                value = value.slice(0, 500);
            }

            if (descriptionInput.value !== value) {
                descriptionInput.value = value;
            }

            if (descriptionCounter) {
                descriptionCounter.textContent = String(descriptionInput.value.length);
            }
        });

        // Запускает создание пина при отправке формы.
        this.element.querySelector<HTMLFormElement>('#createPinForm')
            .addEventListener('submit', (event: Event) => {
                this.createPin(event);
            });
    }

    /**
     * Проверяет форму и отправляет новый пин на backend.
     *
     * @param {SubmitEvent} event
     */
    async createPin(event: Event): Promise<void> {
        event.preventDefault();

        const titleInput = this.element.querySelector<HTMLInputElement>('#pinNameInput');
        const descriptionInput = this.element.querySelector<HTMLTextAreaElement>('#pinDescriptionInput');
        const tagsInput = this.element.querySelector<HTMLInputElement>('#pinTagsInput');
        const error = this.element.querySelector<HTMLElement>('#createPinError');
        const submitButton = this.element.querySelector<HTMLButtonElement>('#createPinSubmit');
        const imageError = this.element.querySelector<HTMLElement>('#pinImageError');

        error.hidden = true;
        imageError.textContent = '';

        if (!isAuthenticated()) {
            error.textContent = 'Войдите в аккаунт, чтобы создать пин';
            error.hidden = false;
            return;
        }

        const file = this.imageUpload?.file;
        if (!file) {
            imageError.textContent = 'Сначала загрузите изображение';
            return;
        }

        if (!titleInput.value.trim()) {
            error.textContent = 'Введите название пина';
            error.hidden = false;
            titleInput.focus();
            return;
        }

        if (titleInput.value.trim().length > 40) {
            error.textContent = 'Название пина не должно превышать 40 символов';
            error.hidden = false;
            titleInput.focus();
            return;
        }

        if (descriptionInput.value.length > 500) {
            error.textContent = 'Описание не должно превышать 500 символов';
            error.hidden = false;
            descriptionInput.focus();
            return;
        }

        if (descriptionInput.value.split('\n').length > 15) {
            error.textContent = 'Описание не должно превышать 15 строк';
            error.hidden = false;
            descriptionInput.focus();
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Создание…';

        try {
            const { pinId, savedToBoard } = await createPinInBoard({
                name: titleInput.value.trim(),
                description: descriptionInput.value.trim(),
                tags: (tagsInput?.value || '')
                    .split(',')
                    .map(/* Убирает пробелы вокруг каждого тега. */ (tag) => tag.trim())
                    .filter(Boolean),
                fileObject: file,
            }, this.boardId);

            if (this.boardId && pinId) {
                const target = savedToBoard
                    ? `/board/${encodeURIComponent(this.boardId)}`
                    : `/pin/${encodeURIComponent(pinId)}`;
                this.router.navigateTo(target);
                return;
            }

            this.router.navigateTo('/profile/pins');
        } catch (err: unknown) {
            error.textContent = getErrorMessage(err) || 'Не удалось создать пин';
            error.hidden = false;

            submitButton.disabled = false;
            submitButton.textContent = 'Создать';
        }
    }

    /**
     * Обновляет шапку после изменения авторизации.
     */
    refreshHeader() {
        this.header?.refresh();
    }

    /**
     * Освобождает URL предпросмотра и шапку.
     */
    destroy() {
        this.imageUpload?.destroy();
        this.imageUpload = null;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
