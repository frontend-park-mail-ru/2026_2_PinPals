
import './Header.scss';
import template from './Header.hbs';
import { confirmAction } from '../Modal/confirmAction';
import { SearchBar } from '../SearchBar/SearchBar';
import { logoutUser, resolveAvatarUrl, DEFAULT_AVATAR_URL } from '../../api/user';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';

export interface HeaderOptions {
    center?: HTMLElement;
    router?: Router;
    backFallback?: string;
}
/**
 * Шапка сайта: логотип, слот по центру, меню пользователя.
 */
export class Header {
    private menuEvents?: AbortController;
    center?: HTMLElement;
    router?: Router;
    backFallback: string;
    searchBar: SearchBar | null;
    element: DomRoot | null;
    /**
     * @param {Object} [options]
     * @param {HTMLElement} [options.center] - что положить в центральный слот;
     *     по умолчанию — SearchBar с глобальным placeholder.
     * @param {import('../../routes').Router} [options.router] - роутер для переходов.
     */
    constructor({ center, router, backFallback = '/home' }: HeaderOptions = {}) {
        this.center = center;
        this.router = router;
        this.backFallback = backFallback;
        this.searchBar = null;
        this.element = null;
    }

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
        const isAuth = localStorage.getItem('isAuth') === 'true';
        const userName = localStorage.getItem('userName') || 'Пользователь';
        const rawAvatarUrl = isAuth ? (localStorage.getItem('userAvatarUrl') || '') : '';
        const userAvatarUrl = resolveAvatarUrl(rawAvatarUrl);
        const showBack = !/^\/(?:home|login|signup|pin\/.*)?\/?$/.test(window.location.pathname);

        const wrapper = document.createElement('div');
        const backUrl = this.router?.getBackUrl?.(this.backFallback) || this.backFallback;
        wrapper.innerHTML = template({ isAuth, userName, userAvatarUrl, showBack, backUrl, backFallback: this.backFallback });
        const element = wrapper.firstElementChild as HTMLElement;
        const avatarImage = element.querySelector<HTMLImageElement>('.user-avatar img');
        if (avatarImage) {
            avatarImage.addEventListener('error', () => { avatarImage.src = DEFAULT_AVATAR_URL; }, { once: true });
        }

        const centerSlot = element.querySelector<HTMLElement>('.header-center');
        if (this.center) {
            centerSlot.append(this.center);
        } else {
            const params = new URLSearchParams(/^\/search\/?$/.test(location.pathname) ? location.search : '');
            this.searchBar = new SearchBar({ initialQuery: params.get('q') || '' });
            const form = this.searchBar.render() as HTMLFormElement;
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                const query = String(new FormData(form).get('q') || '').trim();
                if (!query) return;
                const search = new URLSearchParams({ q: query });
                if (params.has('type')) search.set('type', params.get('type'));
                this.router.navigateTo('/search?' + search);
            });
            centerSlot.append(form);
        }

        return element;
    }

    setupEvents() {
        const logoutBtn = this.element.querySelector<HTMLButtonElement>('#logoutBtn');
        if (!logoutBtn) {
            return;
        }

        const menu = this.element.querySelector('.user-menu-wrapper');
        const avatar = menu.querySelector<HTMLButtonElement>('.user-avatar');
        let pinned = false;
        const setOpen = (open: boolean) => avatar.setAttribute('aria-expanded', String(open));
        const close = () => {
            pinned = false;
            setOpen(false);
        };

        avatar.addEventListener('click', () => {
            pinned = !pinned;
            setOpen(pinned);
        });
        menu.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse') setOpen(true);
        });
        menu.addEventListener('pointerleave', event => {
            if (event.pointerType === 'mouse' && !pinned) setOpen(false);
        });
        menu.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                close();
                avatar.focus();
            }
        });
        menu.addEventListener('focusout', event => {
            if (!menu.contains(event.relatedTarget as Node | null)) close();
        });
        this.menuEvents = new AbortController();
        const { signal } = this.menuEvents;
        document.addEventListener('pointerdown', event => {
            if (!menu.contains(event.target as Node)) close();
        }, { signal });

        logoutBtn.addEventListener('click', async () => {
            const confirmed = await confirmAction('Выйти из аккаунта?', 'Выйти', signal);
            if (signal.aborted) return;
            if (!confirmed) {
                avatar.focus();
                return;
            }
            logoutBtn.disabled = true;
            try {
                await logoutUser();
            } catch (e: unknown) {
                console.warn('Серверный логаут не удался или сессия уже истекла', e);
            }

            localStorage.removeItem('isAuth');
            localStorage.removeItem('userName');
            localStorage.removeItem('userId');
            localStorage.removeItem('userTag');
            localStorage.removeItem('userAvatarUrl');

            // Сначала обновляем сам хедер (он уже в стеке и не пересоздастся),
            // а уже потом уходим на главную.
            this.refresh();
            this.router.navigateTo('/');
        });
    }

    destroy(): void {
        this.menuEvents?.abort();
        this.searchBar?.destroy();
    }
}
