/**
 * Распределение запросов фронтенда по отдельным Go-сервисам.
 * Важно: этот модуль не переписывает URL — backend получает исходный путь
 * целиком, включая /api/v1 и /images.
 */

export const DEFAULT_BACKEND_TARGETS = Object.freeze({
    auth: 'http://localhost:8001',
    pin: 'http://localhost:8002',
    user: 'http://localhost:8003',
    chat: 'http://localhost:8004',
});

const subscriptionRoute = '^/api/v1/users/(?:[0-9]+/subscription|me/subscriptions)/?(?:[?]|$)';
const subscriptionPath = new RegExp(subscriptionRoute);
const publicProfileRoute = '^/api/v1/users/[^/?]+/?(?:[?]|$)';
const publicProfilePath = new RegExp(publicProfileRoute);

/**
 * Определяет backend-сервис по исходному pathname.
 *
 * @param {string} pathname URL path (query string допустим)
 * @returns {'auth'|'pin'|'user'|'chat'|null}
 */
export function resolveBackendService(pathname) {
    const path = String(pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';

    if (path === '/api/v1/auth' || path.startsWith('/api/v1/auth/')) {
        return 'auth';
    }

    if (path === '/api/v1/chats' || path.startsWith('/api/v1/chats/')) return 'chat';

    if (publicProfilePath.test(path) || subscriptionPath.test(path)) {
        return 'user';
    }

    if (
        path === '/api/v1/pins' || path.startsWith('/api/v1/pins/') ||
        path === '/api/v1/desks' || path.startsWith('/api/v1/desks/') ||
        path === '/api/v1/users' || path.startsWith('/api/v1/users/') ||
        path === '/images' || path.startsWith('/images/')
    ) {
        return 'pin';
    }

    return null;
}

/**
 * Строит proxy-конфигурацию Vite. Маршруты профиля и подписки
 * расположены раньше общего /users.
 *
 * @param {{auth:string,pin:string,user:string,chat:string}} targets
 * @returns {Record<string, {target:string, changeOrigin:boolean}>}
 */
export function createViteProxyConfig(targets) {
    const proxy = (target) => ({ target, changeOrigin: true });

    return {
        '/api/v1/auth': proxy(targets.auth),
        [subscriptionRoute]: proxy(targets.user),
        [publicProfileRoute]: proxy(targets.user),
        '/api/v1/users': proxy(targets.pin),
        '/api/v1/pins': proxy(targets.pin),
        '/api/v1/chats': { ...proxy(targets.chat), ws: true },
        '/api/v1/desks': proxy(targets.pin),
        '/images': proxy(targets.pin),
    };
}

/**
 * Разрешает адреса сервисов для dev-сервера.
 * API_MODE=mock направляет все запросы в локальный server.dev.js.
 * По умолчанию фронтенд подключается к реальным Go-сервисам.
 *
 * @param {Record<string,string|undefined>} env
 */
export function resolveBackendTargets(env = {}) {
    if (env.API_MODE === 'mock') {
        const mockTarget = env.API_TARGET || 'http://localhost:3001';
        return { auth: mockTarget, pin: mockTarget, user: mockTarget, chat: mockTarget };
    }

    return {
        auth: env.AUTH_API_TARGET || DEFAULT_BACKEND_TARGETS.auth,
        pin: env.PIN_API_TARGET || DEFAULT_BACKEND_TARGETS.pin,
        user: env.USER_API_TARGET || DEFAULT_BACKEND_TARGETS.user,
        chat: env.CHAT_API_TARGET || DEFAULT_BACKEND_TARGETS.chat,
    };
}
