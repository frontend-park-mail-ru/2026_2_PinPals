// Клиентские переходы, история браузера и жизненный цикл страниц.
import { isAuthenticated } from './data/session';
import { routes } from './routes';
import type { AppRoute, Router } from './routes';
import type { Sidebar } from './components/Sidebar/Sidebar';

/**
 * Текущий стек отрендеренных страниц.
 *
 * @type {Array<{ key: string, instance: { destroy?: () => void }, element: HTMLElement }>}
 */
type RenderedPage = {
    key: string;
    instance: {
        render: () => HTMLElement;
        destroy?: () => void;
        refreshHeader?: () => void;
    };
    element: HTMLElement;
};

// Запускает клиентскую навигацию и подключает обработчики ссылок и истории.
export function startRouter(root: HTMLElement | null, sidebar: Sidebar): void {
    const currentStack: RenderedPage[] = [];
    let lastRenderedPathname = window.location.pathname;
    let lastRenderedSearch = window.location.search;

    // Перенаправляет с заменой текущей записи в истории браузера.
    function redirectWithReplace(targetUrl: string): void {
        const target = new URL(targetUrl, window.location.href);
        window.history.replaceState(
            window.history.state,
            '',
            `${target.pathname}${target.search}${target.hash}`,
        );
        lastRenderedPathname = window.location.pathname;
        lastRenderedSearch = window.location.search;
        renderPage();
    }

    /**
     * Роутер приложения. Передаётся страницам через конструктор,
     * чтобы они могли инициировать переходы через методы роутера.
     */
    const router: Router = {
        /**
         * @param {string} url
         */
        // Переходит на внутренний адрес и обновляет стек страниц.
        navigateTo(url) {
            const target = new URL(url, window.location.href);
            const currentLocation = `${window.location.pathname}${window.location.search}`;
            const targetLocation = `${target.pathname}${target.search}`;
            if (currentLocation === targetLocation) return;

            const samePathname = target.pathname === window.location.pathname;
            window.history.pushState({ from: currentLocation }, '', `${target.pathname}${target.search}${target.hash}`);
            if (samePathname) destroyFrom(0);
            lastRenderedPathname = window.location.pathname;
            lastRenderedSearch = window.location.search;
            window.scrollTo(0, 0);
            renderPage();
        },

        // Меняет параметры запроса в адресной строке без новой записи в истории.
        replaceSearch(search) {
            const url = new URL(window.location.href);
            url.search = search;
            window.history.replaceState(window.history.state, '', url);
            lastRenderedSearch = url.search;
        },

        /**
         * @param {string} [fallback='/home']
         * @returns {string}
         */
        // Возвращает предыдущий внутренний адрес или запасной путь.
        getBackUrl(fallback = '/home') {
            const candidate = window.history.state?.from;
            if (typeof candidate === 'string' && candidate.startsWith('/') && candidate !== window.location.pathname) {
                return candidate;
            }
            return fallback;
        },

        // Возвращает на предыдущую страницу или заменяет запись запасным маршрутом.
        navigateBack(fallback = '/home') {
            const candidate = window.history.state?.from;
            if (typeof candidate === 'string' && candidate.startsWith('/') && candidate !== window.location.pathname) {
                window.history.back();
                return;
            }

            // При прямом открытии страницы предыдущей записи приложения может не быть.
            // В этом случае заменяем текущую запись, иначе следующий Back вернёт на неё.
            const target = new URL(fallback, window.location.href);
            window.history.replaceState({ from: null }, '', `${target.pathname}${target.search}${target.hash}`);
            destroyFrom(0);
            lastRenderedPathname = window.location.pathname;
            lastRenderedSearch = window.location.search;
            window.scrollTo(0, 0);
            renderPage();
        },

        // Обновляет верхние панели всех открытых слоёв.
        refreshHeader() {
            for (const layer of currentStack) {
                layer.instance.refreshHeader?.();
            }
        },
    };

    // API генерирует это событие после того, как защищенный эндпоинт отвечает кодом 401.
    window.addEventListener('app:auth-expired', () => {
        router.refreshHeader();
        const found = findRoute(window.location.pathname);
        if (found?.route.requiresAuth) {
            redirectWithReplace('/login');
        }
    });

    /**
     * @param {string} path
     * @returns {{ route: import('./routes').AppRoute, match: RegExpExecArray } | null}
     */
    // Находит первое правило маршрута, совпавшее с путём.
    function findRoute(path: string): { route: AppRoute; match: RegExpExecArray } | null {
        for (const route of routes) {
            // Сбрасываем lastIndex, чтобы регулярки с флагом g не «залипали»
            route.pattern.lastIndex = 0;

            const match = route.pattern.exec(path);
            if (match) {
                return { route, match };
            }
        }

        return null;
    }

    /**
     * Уничтожает слои старого стека начиная с индекса `from`.
     *
     * @param {number} from
     */
    function destroyFrom(from: number): void {
        for (let i = currentStack.length - 1; i >= from; i -= 1) {
            const layer = currentStack[i];
            try {
                layer.instance.destroy?.();
            } catch (e: unknown) {
                console.warn('destroy() страницы упал', e);
            }
            layer.element.remove();
        }
        currentStack.length = from;
    }

    /**
     * Рендерит нужный стек страниц. Слои, чей ключ совпал с текущим стеком,
     * переиспользуются без пересоздания - это убирает мигание при переходах
     * между модалками (например, /signup -> /login: HomePage остаётся).
     */
    function renderPage() {
        if (!root) {
            return;
        }

        const pathname = window.location.pathname;
        sidebar.setActivePath(pathname);
        const found = findRoute(pathname);
        if (!found) {
            destroyFrom(0);
            return;
        }

        // Неавторизованного пользователя перенаправляем на /login
        if (found.route.requiresAuth && !isAuthenticated()) {
            redirectWithReplace('/login');
            return;
        }

        // Авторизованному пользователю не показываем окна входа и регистрации
        if (/^\/(login|signup)\/?$/.test(pathname) && isAuthenticated()) {
            redirectWithReplace('/home');
            return;
        }

        const nextPages = found.route.pages(found.match, { router, notifications: sidebar.notifications });

        // Ищем первое расхождение ключей.
        let i = 0;
        while (
            i < currentStack.length &&
            i < nextPages.length &&
            currentStack[i].key === nextPages[i].key
            ) {
            i += 1;
        }

        // Всё, что было дальше по стеку, снимаем.
        destroyFrom(i);

        // Остаток нового стека рендерим и пушим.
        for (let j = i; j < nextPages.length; j += 1) {
            const { key, instance } = nextPages[j];
            const element = instance.render();
            root.append(element);
            if (element instanceof HTMLDialogElement) element.showModal();
            currentStack.push({ key, instance, element });
        }
    }

    // Перехватываем обычные клики по внутренним ссылкам для перехода внутри SPA.
    window.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
        }

        const eventTarget = event.target as Node | null;
        const target = eventTarget instanceof Element ? eventTarget : eventTarget?.parentElement;
        const targetLink = target?.closest('a');
        const href = targetLink?.getAttribute('href');

        if (targetLink && targetLink.hasAttribute('data-router-back')) {
            event.preventDefault();
            router.navigateBack(targetLink.getAttribute('data-router-back') || href || '/home');
            return;
        }

        if (
            targetLink &&
            href &&
            href.startsWith('/') &&
            targetLink.target !== '_blank'
        ) {
            event.preventDefault();
            router.navigateTo(href);
        }
    });

    // Слушаем кнопки "Назад/Вперед" в браузере
    window.addEventListener('popstate', () => {
        if (window.location.pathname === lastRenderedPathname && window.location.search !== lastRenderedSearch) {
            destroyFrom(0);
        }
        lastRenderedPathname = window.location.pathname;
        lastRenderedSearch = window.location.search;
        renderPage();
    });

    renderPage();
}
