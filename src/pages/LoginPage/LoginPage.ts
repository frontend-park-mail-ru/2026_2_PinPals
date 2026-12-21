// Окно входа с проверкой логина и пароля и обработкой ответа сервера.

import './LoginPage.scss';
import '../pages.scss';
import { Input } from '../../components/Input/Input';
import { Button } from '../../components/Button/Button';
import { signIn } from '../../data/auth';
import template from './LoginPage.hbs';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';

// Проверяет, что пользователь заполнил обязательное поле.
const validateRequired = (val: string): string => val.trim().length > 0 ? '' : 'Поле обязательно';
// Проверяет минимальную длину пароля перед отправкой формы.
const validatePassword = (val: string): string => val.length >= 8 ? '' : 'Пароль минимум 8 символов';

/**
 * Класс, управляющий отображением и логикой работы страницы авторизации (входа) пользователя.
 */
export class LoginPage {
    router?: Router;
    loginInput: Input;
    passInput: Input;
    loginBtn: Button;
    registerBtn: Button;
    element: DomRoot | null = null;
    /**
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router] - роутер для переходов.
     */
    // Создаёт поля, кнопки и верхнеуровневое состояние окна входа.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;

        this.loginInput = new Input({
            label: '', type: 'text', name: 'username',
            placeholder: 'Логин', validator: validateRequired
        });
        this.passInput = new Input({
            label: '', type: 'password', name: 'password',
            placeholder: 'Пароль', validator: validatePassword
        });
        this.loginBtn = new Button({ title: 'Вход', type: 'submit', className: 'btn btn-first' });
        this.registerBtn = new Button({ title: 'Регистрация', type: 'button', className: 'btn btn-second' });
    }

    /**
     * Рендерит DOM-структуру страницы логина, внедряет компоненты инпутов/кнопок и навешивает события взаимодействия.
     *
     * @returns {HTMLElement} Корневой DOM-элемент страницы авторизации.
     */
    render() {
        const html = template({});

        const wrapper = document.createElement('dialog');
        // При отмене диалога возвращает пользователя к ленте.
        wrapper.addEventListener('cancel', (event) => {
            event.preventDefault();
            this.router.navigateTo('/home');
        });
        wrapper.className = 'login-page';
        wrapper.innerHTML = html;

        const formContainer = wrapper.querySelector('.form-container');
        formContainer.append(this.loginInput.render());
        this.loginInput.element.classList.add('password-gap');
        formContainer.append(this.passInput.render());

        const usernameInput = this.loginInput.element.querySelector<HTMLInputElement>('input');

        if (usernameInput) {
            usernameInput.maxLength = 32;
        }

        const buttonsContainer = wrapper.querySelector('.buttons-container');
        buttonsContainer.append(this.loginBtn.render());
        buttonsContainer.append(this.registerBtn.render());

        // Крестик — закрыть модалку
        // Закрывает окно входа переходом на главную.
        wrapper.querySelector('.profile-modal-close').addEventListener('click', () => {
            this.router.navigateTo('/home');
        });

        // Передаёт данные формы обработчику входа.
        wrapper.querySelector('form').addEventListener('submit', (e) => this.handleSubmit(e));
        // Открывает окно регистрации.
        this.registerBtn.element.addEventListener('click', () => this.router.navigateTo('/signup'));

        // Забыли пароль
        const forgotLink = wrapper.querySelector('.forgot-link');
        // Показывает подсказку о недоступном восстановлении пароля.
        forgotLink.addEventListener('click', (e) => {
            e.preventDefault();
            alert('Функция восстановления пароля будет добавлена позже');
        });

        this.element = wrapper;
        return wrapper;
    }

    /**
     * Обрабатывает событие отправки формы авторизации на Go-бэкенд.
     * Проводит клиентскую валидацию, отправляет запрос, сохраняет JWT сессию при успехе.
     *
     * @async
     * @param {Event} e - Объект события отправки (клик/submit).
     * @returns {Promise<void>}
     */
    async handleSubmit(e: Event): Promise<void> {
        e.preventDefault();

        const isLoginValid = this.loginInput.validate();
        const isPassValid = this.passInput.validate();
        if (!isLoginValid || !isPassValid) return;

        // Находим контейнер ошибки и очищаем его перед новым запросом
        const errorContainer = this.element.querySelector('#serverError');
        if (errorContainer) errorContainer.textContent = '';

        try {
            this.loginBtn.setDisabled(true);

            await signIn(
                this.loginInput.getValue(),
                this.passInput.getValue()
            );


            this.router.refreshHeader();
            this.router.navigateTo('/home');
        } catch {
            if (errorContainer) {
                errorContainer.textContent = 'Неверный логин или пароль';
            }
        } finally {
            this.loginBtn.setDisabled(false);
        }
    }
}
