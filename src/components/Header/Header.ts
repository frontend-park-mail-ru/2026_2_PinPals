// Верхняя панель с поиском и действиями, зависящими от входа в аккаунт.

import './Header.scss';
import template from './Header.hbs';
import { confirmAction } from '../Modal/confirmAction';
import { SearchBar } from '../SearchBar/SearchBar';
import { signOut } from '../../data/auth';
import { getSessionProfile, isAuthenticated } from '../../data/session';
import { resolveAvatarUrl, DEFAULT_AVATAR_URL } from '../../utils/images';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';

export interface HeaderOptions {
    router?: Router;
}
/**
 * Шапка сайта с логотипом, поиском и меню пользователя.
 */
export class Header {
    private menuEvents?: AbortController;
    router?: Router;
    searchBar: SearchBar | null;
    element: DomRoot | null;

    // Принимает роутер для переходов из верхней панели.
    constructor({ router }: HeaderOptions = {}) {
        this.router = router;
        this.searchBar = null;
        this.element = null;
    }

    // Создаёт верхнюю панель и подключает её обработчики.
    render(): HTMLElement {
        this.element = this.buildElement();
        this.setupEvents();
        return this.element;
    }

    /**
     * Перерисовывает содержимое шапки, не пересоздавая экземпляр.
     * Нужно после логина/логаута: состояние берётся из localStorage.
     */
    refresh() {
        if (!this.element || !this.element.parentNode) {
            return;
        }

        this.destroy();
        this.searchBar = null;

        const nextElement = this.buildElement();
        this.element.replaceWith(nextElement);
        this.element = nextElement;
        this.setupEvents();
    }

    /**
     * Собирает DOM шапки по актуальному состоянию localStorage.
     *
     * @returns {HTMLElement}
     */
    buildElement(): HTMLElement {
        const isAuth = isAuthenticated();
        const { name, avatarUrl } = getSessionProfile();
        const userName = name || 'Пользователь';
        const rawAvatarUrl = isAuth ? avatarUrl : '';
        const userAvatarUrl = resolveAvatarUrl(rawAvatarUrl);

        const wrapper = document.createElement('div');
        const isNotificationsPage = /^\/notifications\/?$/.test(location.pathname);
        wrapper.innerHTML = template({ isAuth, userName, userAvatarUrl, isNotificationsPage });
        const element = wrapper.firstElementChild as HTMLElement;
        const avatarImage = element.querySelector<HTMLImageElement>('.user-avatar img');
        if (avatarImage) {
            // Использует аватар по умолчанию при ошибке загрузки.
            avatarImage.addEventListener('error', () => { avatarImage.src = DEFAULT_AVATAR_URL; }, { once: true });
        }

        const centerSlot = element.querySelector<HTMLElement>('.header-center');
        const params = new URLSearchParams(/^\/search\/?$/.test(location.pathname) ? location.search : '');
        this.searchBar = new SearchBar({
            initialQuery: params.get('q') || '',
            placeholder: params.get('type') === 'users' ? 'Поиск по тегу' : 'Поиск',
        });
        const form = this.searchBar.render() as HTMLFormElement;
        // Формирует адрес поиска из введённого запроса.
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const query = String(new FormData(form).get('q') || '').trim();
            if (!query) return;
            const search = new URLSearchParams({ q: query });
            if (params.has('type')) search.set('type', params.get('type'));
            this.router.navigateTo('/search?' + search);
        });
        centerSlot.append(form);

        return element;
    }

    // Настраивает меню профиля и действия пользователя в верхней панели.
    setupEvents() {
        const logoutBtn = this.element.querySelector<HTMLButtonElement>('#logoutBtn');
        if (!logoutBtn) {
            return;
        }

        const menu = this.element.querySelector('.user-menu-wrapper');
        const avatar = menu.querySelector<HTMLButtonElement>('.user-avatar');
        let pinned = false;
        // Отражает открытое состояние меню в атрибуте доступности.
        const setOpen = (open: boolean) => avatar.setAttribute('aria-expanded', String(open));
        // Закрывает меню профиля и сбрасывает закрепление.
        const close = () => {
            pinned = false;
            setOpen(false);
        };

        // Переключает закреплённое состояние меню профиля.
        avatar.addEventListener('click', () => {
            pinned = !pinned;
            setOpen(pinned);
        });
        // Показывает меню при наведении мышью.
        menu.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse') setOpen(true);
        });
        // Скрывает незакреплённое меню при уходе курсора.
        menu.addEventListener('pointerleave', event => {
            if (event.pointerType === 'mouse' && !pinned) setOpen(false);
        });
        // Закрывает меню по Escape и возвращает фокус на аватар.
        menu.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                close();
                avatar.focus();
            }
        });
        // Закрывает меню, когда фокус уходит из него.
        menu.addEventListener('focusout', event => {
            if (!menu.contains(event.relatedTarget as Node | null)) close();
        });
        this.menuEvents = new AbortController();
        const { signal } = this.menuEvents;
        // Закрывает меню при нажатии вне верхней панели профиля.
        document.addEventListener('pointerdown', event => {
            if (!menu.contains(event.target as Node)) close();
        }, { signal });

        // Запрашивает подтверждение выхода и завершает сессию при согласии.
        logoutBtn.addEventListener('click', async () => {
            const confirmed = await confirmAction('Выйти из аккаунта?', 'Выйти', signal);
            if (signal.aborted) return;
            if (!confirmed) {
                avatar.focus();
                return;
            }
            logoutBtn.disabled = true;
            await signOut();

            // Сначала обновляем сам хедер (он уже в стеке и не пересоздастся),
            // а уже потом уходим на главную.
            this.refresh();
            this.router.navigateTo('/');
        });
    }

    // Снимает обработчики меню и освобождает строку поиска.
    destroy(): void {
        this.menuEvents?.abort();
        this.searchBar?.destroy();
    }
}
