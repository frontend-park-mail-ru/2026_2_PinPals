// Выбор адреса API и настройка прокси для сервера разработки.
/** Все HTTP-запросы и WebSocket принимает один gateway. */
export function resolveBackendTarget(env) {
    if (env.API_MODE === 'mock') {
        return env.API_TARGET || `http://127.0.0.1:${env.MOCK_API_PORT || 3001}`;
    }
    return env.GATEWAY_API_TARGET || 'http://127.0.0.1';
}

// Настраивает прокси Vite для запросов API и файлов бэкенда.
export function createViteProxyConfig(target) {
    return {
        '/api/': { target, changeOrigin: true, ws: true },
        '/images/': { target, changeOrigin: true },
    };
}
