// Окно регистрации, проверки полей и отправка данных нового аккаунта.

import './SignUpPage.scss';
import '../pages.scss';
import { Input } from '../../components/Input/Input';
import { Button } from '../../components/Button/Button';
import { register } from '../../data/auth';
import { makePasswordMatchValidator, setBirthdateBounds, validateBirthdate, validateLogin, validatePassword } from '../../data/registrationValidation';
import template from './SignUpPage.hbs';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';

/**
 * Класс, управляющий отображением и логикой работы страницы создания учетной записи (регистрации).
 */
export class SignUpPage {
    router?: Router;
    loginInput: Input;
    passInput: Input;
    passConfirmInput: Input;
    dateInput: Input;
    submitBtn: Button;
    element: DomRoot | null = null;
    /**
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router] - роутер для переходов.
     */
    // Создаёт поля регистрации и связывает проверку повторного пароля с первым полем.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;

        this.loginInput = new Input({
            label: '',
            type: 'text',
            name: 'username',
            placeholder: 'Логин',
            validator: validateLogin,
        });

        this.passInput = new Input({
            label: '',
            type: 'password',
            name: 'password',
            placeholder: 'Пароль',
            validator: validatePassword,
        });

        // Поле повтор пароля - валидируется после основного
        this.passConfirmInput = new Input({
            label: '',
            type: 'password',
            name: 'password_confirm',
            placeholder: 'Пароль еще раз',
            validator: makePasswordMatchValidator(/* Читает пароль из первого поля в момент повторной проверки. */ () => this.passInput.getValue()),
        });

        this.dateInput = new Input({
            label: '',
            type: 'date',
            name: 'birthdate',
            placeholder: 'Введите дату рождения',
            validator: validateBirthdate,
        });

        this.submitBtn = new Button({
            title: 'Вход',
            type: 'submit',
            className: 'btn btn-first',
        });
    }

    /**
     * Рендерит форму регистрации, навешивает ограничения браузерного календаря и инициализирует слушатели кликов.
     *
     * @returns {HTMLElement} Корневой DOM-элемент страницы регистрации.
     */
    render() {
        const html = template({});

        const wrapper = document.createElement('dialog');
        // При отмене закрывает регистрацию переходом к ленте.
        wrapper.addEventListener('cancel', (event) => {
            event.preventDefault();
            this.router.navigateTo('/home');
        });
        wrapper.className = 'sign-up-page';
        wrapper.innerHTML = html;

        const formContainer = wrapper.querySelector('.form-container');

        // 1. Логин + подсказка снизу
        formContainer.append(this.loginInput.render());
        const usernameInput = this.loginInput.element.querySelector<HTMLInputElement>('input');

        if (usernameInput) {
            usernameInput.maxLength = 32;
        }
        const loginHint = document.createElement('div');
        loginHint.className = 'field-hint';
        loginHint.textContent = 'Логин должен быть уникальным';
        formContainer.append(loginHint);

        // 2. Пароль
        formContainer.append(this.passInput.render());

        this.passInput.element.classList.add('password-gap');

        // 3. Повтор пароля + подсказка снизу
        formContainer.append(this.passConfirmInput.render());
        const passHint = document.createElement('div');
        passHint.className = 'field-hint';
        passHint.textContent = 'Не менее 8 символов, включая хотя бы одну букву';
        formContainer.append(passHint);

        // 4. Дата рождения
        formContainer.append(this.dateInput.render());

        const birthdateHint = document.createElement('div');
        birthdateHint.className = 'field-hint field-hint--tight';
        birthdateHint.textContent = 'Дата рождения';
        formContainer.append(birthdateHint);

        // Ограничиваем выбор в самом календаре браузера
        setBirthdateBounds(this.dateInput.inputElement);

        // 5. Кнопка
        formContainer.append(this.submitBtn.render());

        // Крестик - закрыть модалку
        const closeBtn = wrapper.querySelector('.profile-modal-close');
        // Закрывает регистрацию кнопкой в шапке окна.
        closeBtn.addEventListener('click', () => {
            this.router.navigateTo('/home');
        });

        // Передаёт данные формы обработчику регистрации.
        wrapper.querySelector('form').addEventListener('submit', (e) => this.handleSubmit(e));

        this.element = wrapper;
        return wrapper;
    }

    /**
     * Обрабатывает отправку данных на регистрацию.
     * После успешной регистрации выполняет автоматическую авторизацию пользователя (логин) для сохранения сессии.
     *
     * @async
     * @param {Event} e - Объект события клика.
     * @returns {Promise<void>}
     */
    async handleSubmit(e: Event): Promise<void> {
        e.preventDefault();

        const isLoginValid = this.loginInput.validate();
        const isPassValid = this.passInput.validate();
        const isPassConfirmValid = this.passConfirmInput.validate();
        const isDateValid = this.dateInput.validate();

        if (!isLoginValid || !isPassValid || !isPassConfirmValid || !isDateValid) return;

        // Находим контейнер для серверной ошибки и очищаем его перед запросом
        const errorContainer = this.element.querySelector('#serverError');
        if (errorContainer) errorContainer.textContent = '';

        try {
            this.submitBtn.setDisabled(true);

            const rawDate = this.dateInput.getValue();
            const username = this.loginInput.getValue();
            const password = this.passInput.getValue();

            await register(username, password, rawDate);

            this.router.refreshHeader();
            this.router.navigateTo('/home');
        } catch (error: unknown) {
            // Выводим ошибку бэкенда текстом прямо в интерфейс формы
            if (errorContainer) {
                errorContainer.textContent = getErrorMessage(error);
            }
        } finally {
            this.submitBtn.setDisabled(false);
        }
    }
}
