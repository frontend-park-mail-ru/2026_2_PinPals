// Загрузка пина и сохранение изменений названия и описания.
import { getUserId } from '../../data/session';
import { fetchPinById, updatePin } from '../../api/pins';
import { resolveImageUrl } from '../../utils/images';
import { Header } from '../../components/Header/Header';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';
import '../CreatePinPage/CreatePinPage.scss';
import template from '../CreatePinPage/CreatePinPage.hbs';

export class EditPinPage {
    private element: DomRoot | null = null;
    private header: Header | null = null;
    private readonly pinUrl: string;
    private readonly useRouterBack: boolean;

    // Запоминает пин для редактирования и создаёт верхнюю панель.
    constructor(private readonly pinId: string, private readonly router: Router) {
        this.pinUrl = `/pin/${encodeURIComponent(pinId)}`;
        this.useRouterBack = router.getBackUrl?.(this.pinUrl) === this.pinUrl;
    }

    // Выводит форму редактирования и запускает загрузку пина.
    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({
            isEditing: true,
            backUrl: this.pinUrl,
            useRouterBack: this.useRouterBack,
        });
        const element = wrapper.firstElementChild as DomRoot;
        this.element = element;
        this.header = new Header({ router: this.router });
        element.prepend(this.header.render());

        const form = element.querySelector<HTMLFormElement>('#createPinForm');
        const description = element.querySelector<HTMLTextAreaElement>('#pinDescriptionInput');
        const counter = element.querySelector('#pinDescriptionCounter');
        // Обновляет счётчик символов при вводе описания.
        const updateCounter = () => {
            counter.textContent = String(description.value.length);
        };
        description.addEventListener('input', updateCounter);
        // Сохраняет правки пина при отправке формы.
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            this.savePin(element, form);
        });
        this.loadPin(element, form, updateCounter);
        return element;
    }

    // Заполняет поля формы после загрузки данных пина.
    private async loadPin(element: DomRoot, form: HTMLFormElement, updateCounter: () => void): Promise<void> {
        const loading = element.querySelector('#pinFormLoading');
        const errorMessage = element.querySelector('#pinFormLoadError');
        try {
            const pin = await fetchPinById(this.pinId);
            if (this.element !== element) return;

            const authorId = pin.author?.user_id || pin.creator_id;
            if (String(authorId) !== getUserId()) {
                errorMessage.textContent = 'Редактировать пин может только его автор';
                errorMessage.hidden = false;
                return;
            }

            element.querySelector<HTMLImageElement>('#pinImagePreview').src = resolveImageUrl(pin.image_url);
            element.querySelector<HTMLInputElement>('#pinNameInput').value = pin.name || '';
            element.querySelector<HTMLTextAreaElement>('#pinDescriptionInput').value = pin.description || '';
            updateCounter();
            form.hidden = false;
        } catch (error: unknown) {
            if (this.element !== element) return;
            errorMessage.textContent = getErrorMessage(error) || 'Не удалось загрузить пин';
            errorMessage.hidden = false;
        } finally {
            loading.hidden = true;
        }
    }

    // Проверяет поля и отправляет изменённые значения на сервер.
    private async savePin(element: DomRoot, form: HTMLFormElement): Promise<void> {
        const submit = element.querySelector<HTMLButtonElement>('#createPinSubmit');
        if (form.hidden || submit.disabled) return;

        const nameInput = element.querySelector<HTMLInputElement>('#pinNameInput');
        const descriptionInput = element.querySelector<HTMLTextAreaElement>('#pinDescriptionInput');
        const errorMessage = element.querySelector('#createPinError');
        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();
        errorMessage.hidden = true;

        // Показывает сообщение об ошибке в форме редактирования.
        const showError = (message: string) => {
            errorMessage.textContent = message;
            errorMessage.hidden = false;
        };
        if (!name || name.length > nameInput.maxLength) {
            showError(name ? 'Название пина не должно превышать 40 символов' : 'Укажите название пина');
            nameInput.focus();
            return;
        }
        if (description.length > descriptionInput.maxLength) {
            showError('Описание пина не должно превышать 500 символов');
            descriptionInput.focus();
            return;
        }

        submit.disabled = true;
        submit.textContent = 'Сохранение…';
        try {
            await updatePin(this.pinId, { name, description });
            if (this.element !== element) return;

            if (this.useRouterBack && this.router.navigateBack) {
                this.router.navigateBack(this.pinUrl);
            } else {
                this.router.navigateTo(this.pinUrl);
            }
        } catch (error: unknown) {
            if (this.element !== element) return;
            showError(getErrorMessage(error) || 'Не удалось обновить пин');
            submit.disabled = false;
            submit.textContent = 'Сохранить';
        }
    }

    // Обновляет верхнюю панель после смены состояния входа.
    refreshHeader(): void {
        this.header?.refresh();
    }

    // Останавливает работу формы и её верхней панели при уходе со страницы.
    destroy(): void {
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
