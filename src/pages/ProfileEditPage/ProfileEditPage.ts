// Форма профиля, сохранение изменений и удаление аккаунта.
import { clearSession, saveSession, updateSessionProfile } from '../../data/session';

import './ProfileEditPage.scss';
import { deleteMyProfile, fetchMyProfile, updateMyProfile } from '../../api/user';
import { getProfilePatch } from '../../data/profile';
import { setBirthdateBounds, validateBirthdate } from '../../data/registrationValidation';
import { AvatarUpload } from './AvatarUpload';
import { Header } from '../../components/Header/Header';
import template from './ProfileEditPage.hbs';
import type { User } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage, isApiError } from '../../utils/errors';
import { ProfileShares } from './ProfileShares';

/** Страница редактирования и удаления профиля. */
export class ProfileEditPage {
    router?: Router;
    element: DomRoot | null;
    header: Header | null;
    profile: User | null;
    isDestroyed: boolean;
    private avatarUpload: AvatarUpload | null = null;
    private shares: ProfileShares;
    private events = new AbortController();
    /**
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router]
     */
    // Сохраняет параметры навигации страницы настроек профиля.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;
        this.element = null;
        this.header = null;
        this.profile = null;
        this.isDestroyed = false;
    }

    // Отрисовывает форму настроек и запускает загрузку данных профиля.
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as DomRoot;

        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());

        this.setupEvents();
        setBirthdateBounds(this.element.querySelector<HTMLInputElement>('#profileEditBirthdate'));
        this.avatarUpload = new AvatarUpload(this.element);

        const submitButton = this.element.querySelector<HTMLButtonElement>('#profileEditSubmit');
        const deleteButton = this.element.querySelector<HTMLButtonElement>('#profileDeleteButton');
        if (submitButton) submitButton.disabled = true;
        if (deleteButton) deleteButton.disabled = true;
        this.loadProfile();
        this.shares = new ProfileShares(this.element.querySelector<HTMLElement>('.profile-shares'), this.events.signal);
        return this.element;
    }

    /** Загружает текущий профиль с сервера (GET /users/me). */
    async loadProfile() {
        try {
            this.profile = await fetchMyProfile();
            if (this.isDestroyed || !this.element?.isConnected) return;

            saveSession(this.profile);
            this.router.refreshHeader();

            this.element.querySelector<HTMLInputElement>('#profileEditName').value = this.profile.name || '';
            this.element.querySelector<HTMLInputElement>('#profileEditTag').value = this.profile.user_tag || '';
            this.element.querySelector<HTMLInputElement>('#profileEditBirthdate').value = this.profile.birth_date?.slice(0, 10) || '';
            this.element.querySelector<HTMLInputElement>('#profileEditDescription').value = this.profile.description ?? '';

            this.avatarUpload?.reset(this.profile.avatar_url || '');

            this.element.querySelector<HTMLButtonElement>('#profileEditSubmit').disabled = false;
            this.element.querySelector<HTMLButtonElement>('#profileDeleteButton').disabled = false;
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            if (isApiError(error) && error.status === 401) {
                this.router.refreshHeader();
                this.router.navigateTo('/login');
                return;
            }
            this.showMessage(getErrorMessage(error) || 'Не удалось загрузить профиль');
        }
    }

    // Подключает отправку формы и действия удаления аккаунта.
    setupEvents() {
        // Запускает сохранение из формы профиля.
        this.element.querySelector('#profileEditForm')
            .addEventListener('submit', (event) => { this.submitForm(event); });

        const deleteModal = this.element.querySelector('#profileDeleteModal');
        // Открывает окно подтверждения удаления аккаунта.
        this.element.querySelector('#profileDeleteButton').addEventListener('click', () => {
            deleteModal.hidden = false;
        });
        // Закрывает окно подтверждения удаления аккаунта.
        const closeModal = () => { deleteModal.hidden = true; };
        this.element.querySelector('#profileDeleteClose').addEventListener('click', closeModal);
        this.element.querySelector('#profileDeleteCancel').addEventListener('click', closeModal);
        // Удаляет аккаунт после подтверждения.
        this.element.querySelector('#profileDeleteConfirm').addEventListener('click', () => { this.deleteAccount(); });
    }

    /** Сохраняет изменения профиля одним запросом. */
    async submitForm(event: Event) {
        event.preventDefault();

        const nameInput = this.element.querySelector<HTMLInputElement>('#profileEditName');
        const tagInput = this.element.querySelector<HTMLInputElement>('#profileEditTag');
        const descriptionInput = this.element.querySelector<HTMLInputElement>('#profileEditDescription');
        const submitBtn = this.element.querySelector<HTMLButtonElement>('#profileEditSubmit');

        const name = nameInput.value.trim();
        const userTag = tagInput.value.trim();
        const description = descriptionInput.value.trim();

        this.showMessage('');

        if (!name) {
            this.showMessage('Имя не может быть пустым');
            nameInput.focus();
            return;
        }
        if (!userTag) {
            this.showMessage('Никнейм не может быть пустым');
            tagInput.focus();
            return;
        }

        if (name.length > 32) {
            this.showMessage('Имя не должно превышать 32 символа');
            nameInput.focus();
            return;
        }

        if (userTag.length > 32) {
            this.showMessage('Никнейм не должен превышать 32 символа');
            tagInput.focus();
            return;
        }

        if (description.length > 300) {
            this.showMessage('Описание профиля не должно превышать 300 символов');
            descriptionInput.focus();
            return;
        }

        const dateInput = this.element.querySelector<HTMLInputElement>('#profileEditBirthdate');
        const dateError = validateBirthdate(dateInput.value);
        if (dateError) {
            this.showMessage(dateError);
            dateInput.focus();
            return;
        }
        const avatarFile = this.avatarUpload?.file ?? null;
        const draft = { name, user_tag: userTag, description, birth_date: dateInput.value };
        const patch = getProfilePatch(this.profile, draft, this.avatarUpload?.cleared);
        if (!avatarFile && !Object.keys(patch).length) {
            this.showMessage('Вы пока ничего не изменили');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Сохранение…';

        try {
            const updated = await updateMyProfile(patch, avatarFile);

            if (this.isDestroyed || !this.element?.isConnected) return;

            this.profile = updated;

            this.avatarUpload?.reset(updated.avatar_url || '');
            updateSessionProfile(updated);

            this.router.refreshHeader();

            if (patch.birth_date && updated.birth_date?.slice(0, 10) !== draft.birth_date) {
                this.showMessage('Сервер не подтвердил изменение даты рождения');
                return;
            }
            this.showMessage('Профиль сохранён', true);

        } catch (error: unknown) {
            this.showMessage(
                getErrorMessage(error) || 'Не удалось сохранить профиль',
            );

        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Сохранить';
        }
    }

    /**
     * DELETE /users/me.
     * Внимание: по контракту бэкенд не отзывает JWT и не чистит cookie,
     * поэтому фронт сам сбрасывает локальную авторизацию и уходит на главную.
     */
    async deleteAccount(): Promise<void> {
        const confirmBtn = this.element.querySelector<HTMLButtonElement>('#profileDeleteConfirm');

        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Удаление…';

        try {
            await deleteMyProfile();

        } catch (error: unknown) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = 'Удалить';

            this.element.querySelector('#profileDeleteModal').hidden = true;

            this.showMessage(
                getErrorMessage(error) || 'Не удалось удалить аккаунт',
            );

            return;
        }

        clearSession();

        this.router.refreshHeader();
        this.router.navigateTo('/');
    }

    // Показывает статус сохранения или ошибку в форме профиля.
    showMessage(message: string, isSuccess = false): void {
        const el = this.element?.querySelector('#profileEditMessage');
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;

        // Переключаем классы в зависимости от статуса
        if (isSuccess) {
            el.classList.add('profile-modal-message--success');
        } else {
            el.classList.remove('profile-modal-message--success');
        }
    }

    // Обновляет верхнюю панель после смены состояния входа.
    refreshHeader() {
        this.header?.refresh();
    }

    // Завершает работу формы, предпросмотра и верхней панели.
    destroy() {
        this.events.abort();
        this.isDestroyed = true;
        this.avatarUpload?.destroy();
        this.avatarUpload = null;
        this.header?.destroy();
        this.header = null;
        this.element = null;
    }
}
