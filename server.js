// Локальная раздача собранного фронтенда и проксирование запросов к API.
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { resolveBackendTarget } from './proxy-routing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Локальный просмотр сборки. Для публикации используется Nginx.
const target = resolveBackendTarget(process.env);
// HTTP-запросы и подключения WebSocket направляем на общий адрес API.
const proxy = createProxyMiddleware({ target, changeOrigin: true });
// Передаёт запросы API и изображений прокси.
app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/images/')) {
        return proxy(req, res, next);
    }
    if (req.path.startsWith('/share/')) {
        res.set('Cache-Control', 'private, no-store');
        res.set('Referrer-Policy', 'no-referrer');
    }
    return next();
});

// Статика из production-сборки Vite.
app.use(express.static(path.join(__dirname, 'dist')));

// SPA fallback.
// Отдаёт оболочку SPA для адреса клиентской страницы.
app.get('*any', (req, res) => {
    res.sendFile(path.join(__dirname, 'dist/index.html'));
});

const server = app.listen(PORT, /* Выводит адрес фронтенда и настроенный адрес API. */ () => {
    console.log(`Frontend server started on http://localhost:${PORT}`);
    console.log('Backend target:', target);
});

// Перенаправляет WebSocket чатов и уведомлений на сервер API.
server.on('upgrade', (req, socket, head) => {
    if (/^\/api\/v1\/(?:chats(?:\/\d+)?|notifications)\/ws(?:\?|$)/.test(req.url || '')) {
        proxy.upgrade(req, socket, head);
    } else socket.destroy();
});
