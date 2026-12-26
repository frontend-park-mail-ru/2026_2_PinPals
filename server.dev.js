// Локальная имитация API, файлового хранилища и событий для разработки.
import { registerSocial } from './scripts/mock-social.js';
import { registerFestivals } from './scripts/mock-festivals.js';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { mkdir, writeFile, unlink } from 'node:fs/promises';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const app = express();

// Мок API использует отдельный порт: переменная PORT принадлежит frontend/server.js.
const PORT = Number(process.env.MOCK_API_PORT) || 3001;
// Переводит срок жизни сессии из конфигурации в секунды.
function parseTokenTtlSeconds(value) {
    if (value == null || value === '') return 24 * 60 * 60;
    const raw = String(value).trim();
    if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.max(60, Number(raw));
    const duration = raw.match(/^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/i);
    if (!duration) return 24 * 60 * 60;
    const units = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 };
    return Math.max(60, Number(duration[1]) * units[duration[2].toLowerCase()]);
}
const TOKEN_TTL_SECONDS = parseTokenTtlSeconds(process.env.AUTH_TOKEN_TTL);
const TOKEN_TTL_MS = TOKEN_TTL_SECONDS * 1000;
const JWT_SECRET = process.env.JWT_SECRET || 'local-dev-only-change-this-secret-before-deploying';
const scryptAsync = promisify(crypto.scrypt);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_IMAGE_BYTES + 1024 * 1024;
const UPLOAD_DIR = process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(__dirname, 'uploads');
const ALLOWED_ORIGINS = new Set(
    (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
        .split(',')
        .map(/* Нормализует адрес разрешённого источника запроса. */ (origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
);

await mkdir(UPLOAD_DIR, { recursive: true });

// -----------------------------------------------------------------------------
// ВНИМАНИЕ: это локальный mock API, а не замена production Go backend/БД.
// Данные хранятся в памяти процесса; загруженные файлы сохраняются в ./uploads.
// Контракт и формат ответов повторяют API из документа «Взаимодействие с бэком».
// -----------------------------------------------------------------------------
const users = new Map();
const usersById = new Map();
const subscriptions = new Map(); // subscriber ID -> set of author IDs
const sessions = new Map(); // access_token -> user_id
const pins = new Map();
const desks = new Map();
const savedPins = new Map();
const likedPins = new Map();
const chats = new Map();
const chatMessages = new Map();
const chatReads = new Map();
const sockets = new WebSocketServer({ noServer: true });

// Подключает обработку WebSocket к HTTP-серверу локального API.
export function attachMockSockets(server) {
    // Проверяет запрос и передаёт соединение обработчику WebSocket.
    server.on('upgrade', (request, socket, head) => {
        const match = /^\/api\/v1\/(notifications|chats)(?:\/(\d+))?\/ws$/.exec(request.url);
        const origin = request.headers.origin;
        const user = getRequestUser({ /* Читает заголовок для общей проверки пользователя при открытии сокета. */ get: name => request.headers[name.toLowerCase()] });
        const chatId = Number(match?.[2]);
        if (!match || !user || (origin && !ALLOWED_ORIGINS.has(origin)) ||
            (chatId && !chats.get(chatId)?.members.includes(user.user_id))) {
            socket.destroy();
            return;
        }
        // Связывает открытый сокет с пользователем и каналом событий.
        sockets.handleUpgrade(request, socket, head, client => {
            client.channel = match[1];
            client.chatId = chatId;
            client.userId = user.user_id;
            client.on('error', /* Завершает соединение при ошибке сокета. */ () => client.terminate());
        });
    });
}

// Рассылает событие подключённым клиентам из списка получателей.
function publish(channel, recipients, event) {
    const chatId = event.message?.chat_id || event.chat_id;
    for (const client of sockets.clients) {
        if (client.channel !== channel || !recipients.includes(client.userId)) continue;
        if (client.chatId && client.chatId !== chatId) continue;
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event));
    }
}
let nextChatId = 1;
let nextMessageId = 1;

let nextUserId = 2;
let nextPinId = 31;
let nextDeskId = 7;

const demoUser = {
    user_id: 1,
    user_tag: 'demo',
    name: 'Diana_2007',
    password_hash: null,
    birth_date: '2000-01-01T00:00:00.000Z',
    description: 'Демонстрационный профиль',
    avatar_url: null,
    created_at: new Date(Date.now() - 60 * 86_400_000).toISOString(),
    deleted_at: null,
};
demoUser.password_hash = await hashPassword('DemoPass123');
users.set(demoUser.user_tag, demoUser);
usersById.set(demoUser.user_id, demoUser);
savedPins.set(demoUser.user_id, new Set(Array.from({ length: 20 }, /* Создаёт последовательные идентификаторы тестовых пинов. */ (_, index) => index + 1)));

// Изображения берутся с Unsplash CDN, а не генерируются цветными SVG-заглушками.
// Параметры URL фиксируют размер и формат, а оригинальный CDN URL сохраняется в пине.
const DEMO_PIN_IMAGES = [
    { url: 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Цветочное настроение', description: 'Букет нежных цветов для вдохновения' },
    { url: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Горный пейзаж', description: 'Просторный пейзаж на рассвете' },
    { url: 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Океанские волны', description: 'Спокойствие и энергия моря' },
    { url: 'https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Золотой рассвет', description: 'Тёплый свет над зелёными холмами' },
    { url: 'https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Путешествие', description: 'Идея для следующего приключения' },
    { url: 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Домик у озера', description: 'Уютный отдых среди гор' },
    { url: 'https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Зелёные холмы', description: 'Природная палитра и мягкие линии' },
    { url: 'https://images.unsplash.com/photo-1493246507139-91e8fad9978e?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Лесная тропа', description: 'Прогулка среди высоких деревьев' },
    { url: 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Озеро в горах', description: 'Отражения гор в чистой воде' },
    { url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Летний водопад', description: 'Яркая природная фотография' },
    { url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Пляжный день', description: 'Песок, море и летнее настроение' },
    { url: 'https://images.unsplash.com/photo-1511497584788-876760111969?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Лесной свет', description: 'Солнечные лучи сквозь листву' },
    { url: 'https://images.unsplash.com/photo-1490730141103-6cac27aaab94?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Тёплый вечер', description: 'Пастельные оттенки вечернего неба' },
    { url: 'https://images.unsplash.com/photo-1497250681960-ef046c08a56e?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Зелёный интерьер', description: 'Комнатные растения и уютный декор' },
    { url: 'https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Городской стиль', description: 'Повседневный образ для прогулки' },
    { url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Портрет', description: 'Портретная фотография для мудборда' },
    { url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Минималистичный портрет', description: 'Естественный портрет при дневном свете' },
    { url: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Летний образ', description: 'Светлый портрет на открытом воздухе' },
    { url: 'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Модный образ', description: 'Современная идея для гардероба' },
    { url: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Гардероб', description: 'Палитра одежды и аксессуаров' },
    { url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Уличная мода', description: 'Идея образа в городском стиле' },
    { url: 'https://images.unsplash.com/photo-1515372039744-b8f02a3ae446?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Повседневный образ', description: 'Лёгкий образ на каждый день' },
    { url: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Рабочее место художника', description: 'Краски и материалы для творчества' },
    { url: 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Книжный уют', description: 'Книги и спокойная атмосфера' },
    { url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Идея для ужина', description: 'Аппетитная сервировка стола' },
    { url: 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Полезный завтрак', description: 'Яркие ингредиенты для завтрака' },
    { url: 'https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Свежий салат', description: 'Вдохновение для домашней кухни' },
    { url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Кофейная пауза', description: 'Чашка кофе и уютное утро' },
    { url: 'https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Кофейня', description: 'Атмосфера любимой кофейни' },
    { url: 'https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=1000&q=85', width: 800, height: 1000, name: 'Пейзаж для вдохновения', description: 'Путешествие по красивым местам' },
    { url: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1000&q=85', width: 1000, height: 700, name: 'Вечернее событие', description: 'Свет, музыка и праздничное настроение' },
];

// Собирает тестовый пин с изображением из набора примеров.
function makeDemoPin(id, imageId = id, creatorId = demoUser.user_id) {
    const image = DEMO_PIN_IMAGES[(imageId - 1) % DEMO_PIN_IMAGES.length];
    return {
        pin_id: id,
        creator_id: creatorId,
        image_url: image.url,
        image_width: image.width,
        image_height: image.height,
        name: image.name,
        description: image.description,
        created_at: new Date(Date.now() - id * 60_000).toISOString(),
    };
}

for (let id = 1; id <= DEMO_PIN_IMAGES.length; id += 1) {
    pins.set(id, makeDemoPin(id));
}

const festivalDemoPins = [1, 2];
for (const [tag, name, images] of [
    ['festival_admin', 'Маша', [8, 12]],
    ['festival_anya', 'Аня', [5, 10]],
    ['festival_lev', 'Лев', [3, 9]],
    ['festival_sonya', 'Соня', [4, 13]],
]) {
    const participant = {
        user_id: nextUserId++, user_tag: tag, name, avatar_url: null, created_at: demoUser.created_at,
        is_admin: tag === 'festival_admin',
    };
    usersById.set(participant.user_id, participant);
    if (participant.is_admin) {
        participant.password_hash = demoUser.password_hash;
        users.set(tag, participant);
    }
    for (const imageId of images) {
        const id = nextPinId++;
        pins.set(id, makeDemoPin(id, imageId, participant.user_id));
        festivalDemoPins.push(id);
    }
}

const defaultDesks = [
    { name: 'Котики', description: 'Фотографии самых лучших существ', entry_status: 0, pin_ids: [1, 2, 3, 4] },
    { name: 'Мультики', description: 'Любимые персонажи и красивые кадры', entry_status: 1, pin_ids: [5, 6, 7, 8, 9, 10] },
    { name: 'Страх', description: 'Немного мрачного вдохновения', entry_status: 2, pin_ids: [11, 12, 13, 14] },
    { name: 'Фон на телефон', description: 'Обои и идеи для экрана', entry_status: 0, pin_ids: [15, 16] },
    { name: 'Я', description: 'То, что мне нравится', entry_status: 1, pin_ids: [17, 18, 19, 20] },
    { name: 'Логотипы', description: 'Идеи для логотипов', entry_status: 2, pin_ids: [21, 22, 23] },
];

// Создаёт записи демонстрационных досок.
defaultDesks.forEach((data) => {
    const id = defaultDesks.indexOf(data) + 1;
    desks.set(String(id), {
        desk_id: id,
        creator_id: demoUser.user_id,
        name: data.name,
        description: data.description,
        avatar_img_url: null,
        entry_status: data.entry_status,
        pin_ids: [...data.pin_ids],
        created_at: new Date().toISOString(),
    });
});

// -----------------------------------------------------------------------------
// Общие helpers: cookies, авторизация, CSRF, ответы и валидация.
// -----------------------------------------------------------------------------
// Подготавливает хеш пароля для хранения в тестовом профиле.
async function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const derivedKey = await scryptAsync(password, salt, 64);
    return `scrypt$${salt.toString('base64url')}$${Buffer.from(derivedKey).toString('base64url')}`;
}

// Проверяет введённый пароль по сохранённому хешу.
async function verifyPassword(password, encodedHash) {
    if (typeof encodedHash !== 'string') return false;
    const [algorithm, saltText, keyText] = encodedHash.split('$');
    if (algorithm !== 'scrypt' || !saltText || !keyText) return false;

    try {
        const salt = Buffer.from(saltText, 'base64url');
        const expectedKey = Buffer.from(keyText, 'base64url');
        if (salt.length < 16 || expectedKey.length !== 64) return false;
        const actualKey = Buffer.from(await scryptAsync(password, salt, expectedKey.length));
        return crypto.timingSafeEqual(actualKey, expectedKey);
    } catch {
        return false;
    }
}

// Преобразует заголовок Cookie в словарь значений.
function parseCookies(header = '') {
    const result = {};
    for (const chunk of header.split(';')) {
        const separator = chunk.indexOf('=');
        if (separator < 0) continue;
        const key = chunk.slice(0, separator).trim();
        const value = chunk.slice(separator + 1).trim();
        if (!key) continue;
        try {
            result[key] = decodeURIComponent(value);
        } catch {
            result[key] = value;
        }
    }
    return result;
}

// Выбирает учётные данные из заголовка запроса или cookie.
function getRequestCredentials(req) {
    const authorization = req.get('Authorization') || '';
    if (authorization.startsWith('Bearer ')) {
        return { token: authorization.slice(7), method: 'bearer' };
    }
    const cookies = parseCookies(req.get('Cookie'));
    return { token: cookies.access_token || '', method: 'cookie', cookies };
}

// Выпускает токен локальной сессии пользователя.
function createAccessToken(user) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = { alg: 'HS256', typ: 'JWT' };
    const payload = {
        sub: String(user.user_id),
        user_id: user.user_id,
        iat: issuedAt,
        exp: issuedAt + TOKEN_TTL_SECONDS,
        jti: crypto.randomUUID(),
    };
    // Кодирует JSON-часть токена в формат base64url.
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsignedToken = `${encode(header)}.${encode(payload)}`;
    const signature = crypto.createHmac('sha256', JWT_SECRET).update(unsignedToken).digest('base64url');
    return `${unsignedToken}.${signature}`;
}

// Проверяет действительность токена локальной сессии.
function verifyAccessToken(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    try {
        const [encodedHeader, encodedPayload, suppliedSignature] = parts;
        const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
        if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

        const unsignedToken = `${encodedHeader}.${encodedPayload}`;
        const expectedSignature = crypto.createHmac('sha256', JWT_SECRET)
            .update(unsignedToken)
            .digest();
        const actualSignature = Buffer.from(suppliedSignature, 'base64url');
        if (actualSignature.length !== expectedSignature.length
            || !crypto.timingSafeEqual(actualSignature, expectedSignature)) return null;

        const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
        const userId = validId(payload.user_id ?? payload.sub);
        const now = Math.floor(Date.now() / 1000);
        if (!userId || !Number.isInteger(payload.exp) || payload.exp <= now) return null;
        // In-memory session registry represents the revocation table in the dev mock.
        if (sessions.get(token) !== userId) return null;
        return { userId, payload };
    } catch {
        return null;
    }
}

// Находит пользователя по действительному токену запроса.
function getRequestUser(req) {
    const { token } = getRequestCredentials(req);
    const verified = verifyAccessToken(token);
    const user = verified ? usersById.get(verified.userId) : null;
    return user && !user.deleted_at ? user : null;
}

// Допускает к маршруту пользователя с действительной сессией.
function requireAuth(req, res, next) {
    const credentials = getRequestCredentials(req);
    const verified = verifyAccessToken(credentials.token);
    const user = verified ? usersById.get(verified.userId) : null;

    if (!user) {
        return res.status(401).json({ error: 'unauthorized', message: 'Необходима авторизация' });
    }

    req.user = user;
    req.authToken = credentials.token;
    req.authMethod = credentials.method;
    req.authCookies = credentials.cookies || {};
    return next();
}

// Возвращает ошибку для удалённого аккаунта.
function requireActiveUser(req, res, next) {
    if (req.user?.deleted_at) {
        return res.status(404).json({ error: 'not_found', message: 'Пользователь не найден' });
    }
    return next();
}

// Проверяет CSRF при запросе, использующем cookie сессии.
function requireCsrf(req, res, next) {
    // Если в запросе присутствует access_token cookie, CSRF обязателен,
    // даже когда клиент дополнительно прислал Authorization: Bearer.
    // Для чистой Bearer-авторизации CSRF-cookie не требуется.
    const cookies = parseCookies(req.get('Cookie'));
    if (cookies.access_token || req.authMethod === 'cookie') {
        const cookieToken = cookies.csrf_token || req.authCookies?.csrf_token || '';
        const headerToken = req.get('X-CSRF-Token') || '';
        const cookieBuffer = Buffer.from(cookieToken);
        const headerBuffer = Buffer.from(headerToken);
        const matches = cookieBuffer.length > 0
            && cookieBuffer.length === headerBuffer.length
            && crypto.timingSafeEqual(cookieBuffer, headerBuffer);
        if (!matches) {
            return res.status(403).json({ error: 'csrf_failed', message: 'CSRF-токен отсутствует или не совпадает' });
        }
    }
    return next();
}

// Создаёт сессию и записывает её cookie в ответ.
function issueSession(req, res, user) {
    const accessToken = createAccessToken(user);
    const csrfToken = crypto.randomBytes(24).toString('base64url');
    sessions.set(accessToken, user.user_id);

    const secure = req.secure || req.get('X-Forwarded-Proto') === 'https';
    const cookieOptions = {
        path: '/',
        sameSite: 'lax',
        secure: Boolean(secure),
        maxAge: TOKEN_TTL_MS,
    };

    res.cookie('access_token', accessToken, { ...cookieOptions, httpOnly: true });
    res.cookie('csrf_token', csrfToken, { ...cookieOptions, httpOnly: false });
}

// Просит браузер очистить cookie сессии.
function clearSessionCookies(req, res) {
    const secure = req.secure || req.get('X-Forwarded-Proto') === 'https';
    const options = { path: '/', sameSite: 'lax', secure: Boolean(secure) };
    res.clearCookie('access_token', { ...options, httpOnly: true });
    res.clearCookie('csrf_token', { ...options, httpOnly: false });
}

// Подсчитывает пользователей, у которых автор есть в подписках.
function followersCount(userId) {
    let count = 0;
    for (const authors of subscriptions.values()) {
        if (authors.has(userId)) count++;
    }
    return count;
}

// Готовит публичные поля пользователя для ответа API.
function publicUser(user) {
    return {
        user_id: user.user_id,
        name: user.name,
        user_tag: user.user_tag,
        followers_count: followersCount(user.user_id),
        birth_date: user.birth_date,
        description: user.description ?? null,
        avatar_url: user.avatar_url ?? null,
        created_at: user.created_at,
    };
}

// Возвращает идентификатор, если он является положительным целым числом.
function validId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Находит или создаёт набор элементов для ключа в хранилище.
function getSet(map, key) {
    const normalized = String(key);
    if (!map.has(normalized)) map.set(normalized, new Set());
    return map.get(normalized);
}

// Подготавливает данные пина в формате API.
function serializePin(pin) {
    return {
        pin_id: pin.pin_id,
        creator_id: pin.creator_id,
        image_url: pin.image_url,
        name: pin.name,
        description: pin.description,
        created_at: pin.created_at,
    };
}

// Приводит ссылку на загруженный файл к адресу, доступному фронтенду.
function assetUrl(value) {
    if (value == null || value === '') return null;
    const url = String(value).trim();
    if (/^(?:https?:|data:|blob:)/i.test(url) || url.startsWith('/')) return url;
    return `/images/${encodeURIComponent(path.basename(url))}`;
}

// Собирает данные доски и при необходимости включает её пины.
function serializeDesk(desk, includePins = false) {
    const result = {
        desk_id: desk.desk_id,
        creator_id: desk.creator_id,
        name: desk.name,
        description: desk.description ?? null,
        avatar_img_url: assetUrl(desk.avatar_img_url),
        entry_status: desk.entry_status,
        created_at: desk.created_at,
        // Дополнительные поля для карточек текущего интерфейса.
        pins_count: desk.pin_ids.length,
        preview_images: desk.pin_ids
            .slice(0, 3)
            .map(/* Загружает объект пина по идентификатору. */ (pinId) => pins.get(Number(pinId)))
            .filter(Boolean)
            .map(/* Извлекает адреса изображений для превью. */ (pin) => pin.image_url),
    };

    if (result.avatar_img_url) {
        result.preview_images = [result.avatar_img_url, ...result.preview_images].slice(0, 3);
    }
    if (includePins) {
        result.pins = desk.pin_ids
            .map(/* Загружает пины, сохранённые на доске. */ (pinId) => pins.get(Number(pinId)))
            .filter(Boolean)
            .map(serializePin);
    }
    return result;
}

// Возвращает ошибку 400 с кодами ошибок отдельных полей.
function validationError(res, fields) {
    return res.status(400).json({ error: 'validation_error', fields });
}

// Выбирает из хранилища доски указанного автора.
function getUserDesks(userId) {
    return Array.from(desks.values()).filter(/* Выбирает доски указанного автора. */ (desk) => desk.creator_id === Number(userId));
}

// Учитывает видимость доски, её владельца и подписку зрителя.
function canViewDesk(desk, user) {
    return desk.entry_status === 0 || isDeskOwner(desk, user) ||
        (desk.entry_status === 1 && subscriptions.get(String(user?.user_id))?.has(desk.creator_id));
}

// Сверяет идентификатор владельца с текущим пользователем.
function isDeskOwner(desk, user) {
    return Boolean(desk && user && Number(desk.creator_id) === Number(user.user_id));
}

// -----------------------------------------------------------------------------
// CORS: для прямого подключения к dev API; при обычной разработке запросы идут
// через Vite proxy и браузер видит same-origin.
// -----------------------------------------------------------------------------
// Устанавливает CORS-заголовки для разрешённого источника.
app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && ALLOWED_ORIGINS.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
});

app.use(express.json({ limit: '2mb', strict: true }));

const social = registerSocial(app, { publish, pins, desks, usersById, requireAuth, requireActiveUser, requireCsrf });
registerFestivals(app, {
    pins, usersById, likedPins, festivalDemoPins, getRequestUser, requireAuth, requireActiveUser, requireCsrf, assetUrl, validId,
});

// -----------------------------------------------------------------------------
// Auth — соответствует PR #61.
// -----------------------------------------------------------------------------
// Возвращает код ошибки даты рождения или пустое значение для допустимой даты.
function birthDateError(value) {
    if (typeof value !== 'string' || !value.trim()) return 'required';
    if (!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/.test(value)) return 'invalid_date';

    const date = new Date(value);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) return 'invalid_date';

    const today = new Date();
    const birthdayAhead = today.getMonth() < date.getUTCMonth()
        || (today.getMonth() === date.getUTCMonth() && today.getDate() < date.getUTCDate());
    const age = today.getFullYear() - date.getUTCFullYear() - Number(birthdayAhead);
    if (age < 0) return 'invalid_date';
    if (age > 125) return 'maximum_age_125';
    return '';
}

// Проверяет данные регистрации, создаёт профиль и выдаёт сессию.
app.post('/api/v1/auth/register', async (req, res) => {
    const body = req.body || {};
    const { name, user_tag: userTag, birth_date: birthDate, password } = body;
    const fields = {};

    if (typeof name !== 'string' || !name.trim()) fields.name = 'required';
    else if (name.trim().length > 255) fields.name = 'max_length_255';

    if (typeof userTag !== 'string' || !userTag.trim()) fields.user_tag = 'required';
    else if (userTag.trim().length > 64) fields.user_tag = 'max_length_64';

    const dateError = birthDateError(birthDate);
    if (dateError) fields.birth_date = dateError;

    if (typeof password !== 'string' || password.length < 8 || !/\p{L}/u.test(password)) {
        fields.password = 'min_length_8_and_letter_required';
    }

    if (body.description != null && typeof body.description !== 'string') fields.description = 'must_be_string';
    if (body.avatar_url != null && typeof body.avatar_url !== 'string') fields.avatar_url = 'must_be_string';
    if (Object.keys(fields).length) return validationError(res, fields);

    const normalizedTag = userTag.trim();
    if (users.has(normalizedTag)) {
        return res.status(409).json({ error: 'conflict', fields: { user_tag: 'already_exists' } });
    }

    // Повторная проверка после асинхронного хеширования закрывает гонку
    // при одновременной регистрации одинакового user_tag.
    const passwordHash = await hashPassword(password);
    if (users.has(normalizedTag)) {
        return res.status(409).json({ error: 'conflict', fields: { user_tag: 'already_exists' } });
    }

    const user = {
        user_id: nextUserId++,
        name: name.trim(),
        user_tag: normalizedTag,
        birth_date: new Date(birthDate).toISOString(),
        password_hash: passwordHash,
        description: body.description ?? null,
        avatar_url: body.avatar_url ?? null,
        created_at: new Date().toISOString(),
        deleted_at: null,
    };
    users.set(user.user_tag, user);
    usersById.set(user.user_id, user);
    savedPins.set(user.user_id, new Set());
    return res.status(201).json(publicUser(user));
});

// Проверяет данные входа и открывает сессию.
app.post('/api/v1/auth/login', async (req, res) => {
    const userTag = typeof req.body?.user_tag === 'string' ? req.body.user_tag.trim() : '';
    const password = req.body?.password;
    const user = users.get(userTag);

    if (!user || user.deleted_at || typeof password !== 'string' || !(await verifyPassword(password, user.password_hash))) {
        return res.status(401).json({ error: 'invalid_credentials', message: 'Неверный логин или пароль' });
    }

    issueSession(req, res, user);
    return res.status(200).json({ user: publicUser(user) });
});

// Удаляет серверную сессию и очищает cookie.
app.post('/api/v1/auth/logout', requireAuth, requireCsrf, (req, res) => {
    sessions.delete(req.authToken);
    clearSessionCookies(req, res);
    return res.status(204).end();
});

// -----------------------------------------------------------------------------
// Users / profile — соответствует PR #63.
// -----------------------------------------------------------------------------
// Возвращает данные текущего профиля.
app.get('/api/v1/users/me', requireAuth, requireActiveUser, (req, res) => {
    return res.status(200).json(publicUser(req.user));
});

// Возвращает страницу авторов, на которых подписан пользователь.
app.get('/api/v1/users/me/subscriptions', requireAuth, requireActiveUser, (req, res) => {
    const limit = Number(req.query.limit ?? 20);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) {
        return res.status(400).json({ error: 'invalid_pagination' });
    }
    const authors = getSet(subscriptions, req.user.user_id);
    const followed = Array.from(authors, /* Получает профиль автора подписки по его идентификатору. */ id => usersById.get(id))
        .filter(/* Исключает отсутствующие и удалённые профили. */ user => user && !user.deleted_at)
        .slice(offset, offset + limit)
        .map(/* Оставляет поля краткой карточки автора. */ ({ user_id, name, user_tag, avatar_url }) => ({ user_id, name, user_tag, avatar_url }));
    return res.json({ users: followed });
});

// Подписывает пользователя на выбранного автора.
app.post('/api/v1/users/:userID/subscription', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const authorId = validId(req.params.userID);
    if (!authorId) return res.status(400).json({ error: 'некорректный идентификатор пользователя' });
    if (authorId === req.user.user_id) return res.status(400).json({ error: 'некорректные данные подписки' });
    if (!usersById.has(authorId)) return res.status(404).json({ error: 'пользователь не найден' });
    getSet(subscriptions, req.user.user_id).add(authorId);
    social.notify(authorId, req.user, 'follow', req.user.user_id);
    return res.sendStatus(204);
});

// Удаляет подписку на указанного автора.
app.delete('/api/v1/users/:userID/subscription', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const authorId = validId(req.params.userID);
    if (!authorId) return res.status(400).json({ error: 'некорректный идентификатор пользователя' });
    if (!getSet(subscriptions, req.user.user_id).delete(authorId)) return res.status(404).json({ error: 'подписка не найдена' });
    social.removeNotice(authorId, req.user, 'follow', req.user.user_id);
    return res.sendStatus(204);
});

// Сохраняет правки профиля и при необходимости меняет аватар.
app.patch('/api/v1/users/me', requireAuth, requireCsrf, requireActiveUser, async (req, res, next) => {
    try {
        const contentType = req.get('Content-Type') || '';
        const isMultipart = /^multipart\/form-data/i.test(contentType);

        let body = {};
        let avatarFile = null;

        if (isMultipart) {
            const { fields: multipartFields, files } = await readMultipart(req, MAX_MULTIPART_BYTES);
            avatarFile = files.avatar || null;

            // name и user_tag — только если реально переданы.
            if (Object.hasOwn(multipartFields, 'name')) body.name = multipartFields.name;
            if (Object.hasOwn(multipartFields, 'user_tag')) body.user_tag = multipartFields.user_tag;
            if (Object.hasOwn(multipartFields, 'birth_date')) body.birth_date = multipartFields.birth_date;

            // description: пустая строка → очистка (null).
            if (Object.hasOwn(multipartFields, 'description')) {
                body.description = multipartFields.description === '' ? null : multipartFields.description;
            }

            // clear_avatar=true → очистить аватар (только без файла).
            if (multipartFields.remove_avatar === 'true' || multipartFields.clear_avatar === 'true') {
                if (avatarFile) {
                    return validationError(res, { avatar: 'cannot_combine_with_clear' });
                }
                body.avatar_url = null;
            }
        } else {
            body = req.body || {};
        }

        // ---- Валидация полей (как раньше) ----
        const allowedFields = ['name', 'user_tag', 'description', 'avatar_url', 'birth_date'];
        const keys = Object.keys(body);
        const hasAvatar = Boolean(avatarFile);

        if (!keys.length && !hasAvatar) {
            return validationError(res, { body: 'empty_or_unknown_fields' });
        }
        if (keys.some(/* Находит поле, которое клиенту нельзя обновлять. */ (key) => !allowedFields.includes(key))) {
            return validationError(res, { body: 'empty_or_unknown_fields' });
        }

        const validationFields = {};
        if (Object.hasOwn(body, 'birth_date')) {
            const dateError = birthDateError(body.birth_date);
            if (dateError) validationFields.birth_date = dateError;
        }
        if (Object.hasOwn(body, 'name')) {
            if (typeof body.name !== 'string' || !body.name.trim()) validationFields.name = 'must_not_be_empty';
            else if (body.name.trim().length > 255) validationFields.name = 'max_length_255';
        }
        if (Object.hasOwn(body, 'user_tag')) {
            if (typeof body.user_tag !== 'string' || !body.user_tag.trim()) {
                validationFields.user_tag = 'must_not_be_empty';
            } else if (body.user_tag.trim().length > 64) {
                validationFields.user_tag = 'max_length_64';
            } else {
                const candidate = users.get(body.user_tag.trim());
                if (candidate && candidate.user_id !== req.user.user_id) {
                    return res.status(409).json({ error: 'conflict', fields: { user_tag: 'already_exists' } });
                }
            }
        }
        for (const field of ['description', 'avatar_url']) {
            if (Object.hasOwn(body, field) && body[field] !== null && typeof body[field] !== 'string') {
                validationFields[field] = 'must_be_string_or_null';
            }
        }
        if (Object.keys(validationFields).length) return validationError(res, validationFields);

        // ---- Валидация и сохранение файла аватара ----
        let newAvatarUrl = null;
        if (hasAvatar) {
            if (!avatarFile.data.length) {
                return validationError(res, { avatar: 'required' });
            }
            if (avatarFile.data.length > MAX_IMAGE_BYTES) {
                return res.status(413).json({
                    error: 'payload_too_large',
                    message: 'Размер изображения не должен превышать 10 MiB',
                });
            }
            const extension = detectImageExtension(avatarFile.data);
            if (!extension) {
                return validationError(res, { avatar: 'unsupported_image_format' });
            }
            const filename = `${crypto.randomUUID()}.${extension}`;
            await writeFile(path.join(UPLOAD_DIR, filename), avatarFile.data, { flag: 'wx' });
            newAvatarUrl = `/images/${filename}`;
        }

        // ---- Применяем изменения ----
        if (Object.hasOwn(body, 'name')) req.user.name = body.name.trim();
        if (Object.hasOwn(body, 'user_tag')) {
            const oldTag = req.user.user_tag;
            const newTag = body.user_tag.trim();
            users.delete(oldTag);
            users.set(newTag, req.user);
            req.user.user_tag = newTag;
        }
        if (Object.hasOwn(body, 'description')) req.user.description = body.description;
        if (Object.hasOwn(body, 'birth_date')) req.user.birth_date = new Date(body.birth_date).toISOString();

        // Аватар: файл имеет приоритет над clear_avatar и над avatar_url.
        if (newAvatarUrl) {
            req.user.avatar_url = newAvatarUrl;
        } else if (Object.hasOwn(body, 'avatar_url')) {
            req.user.avatar_url = body.avatar_url;
        }

        return res.status(200).json(publicUser(req.user));
    } catch (error) {
        return next(error);
    }
});

// Помечает аккаунт удалённым и очищает связанные подписки.
app.delete('/api/v1/users/me', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    subscriptions.delete(String(req.user.user_id));
    for (const authors of subscriptions.values()) authors.delete(req.user.user_id);
    users.delete(req.user.user_tag);   // Удаляем по никнейму
    usersById.delete(req.user.user_id); // Удаляем по ID
    return res.status(204).end();
});

// -----------------------------------------------------------------------------
// Avatar upload — multipart, отдельный эндпоинт (dev-only).
// -----------------------------------------------------------------------------
// Обрабатывает отдельную загрузку аватара.
app.post('/api/v1/users/me/avatar', requireAuth, requireCsrf, requireActiveUser, async (req, res, next) => {
    try {
        const { files } = await readMultipart(req, MAX_MULTIPART_BYTES);
        const avatar = files.avatar;
        if (!avatar || !avatar.data.length) {
            return validationError(res, { avatar: 'required' });
        }
        if (avatar.data.length > MAX_IMAGE_BYTES) {
            return res.status(413).json({
                error: 'payload_too_large',
                message: 'Размер изображения не должен превышать 10 MiB',
            });
        }
        const extension = detectImageExtension(avatar.data);
        if (!extension) {
            return validationError(res, { avatar: 'unsupported_image_format' });
        }
        const filename = `${crypto.randomUUID()}.${extension}`;
        await writeFile(path.join(UPLOAD_DIR, filename), avatar.data, { flag: 'wx' });
        req.user.avatar_url = `/images/${filename}`;
        return res.status(200).json(publicUser(req.user));
    } catch (error) {
        return next(error);
    }
});

// -----------------------------------------------------------------------------
// Pins — соответствие PR #62.
// -----------------------------------------------------------------------------
// Общий поиск по выбранным полям с разбиением результатов на страницы.
function searchCollection(req, res, key, records, fields, serialize) {
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Number(req.query.limit ?? 20);
    const offset = Number(req.query.offset ?? 0);
    if (!q || Array.from(q).length > 100 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
        !Number.isSafeInteger(offset) || offset < 0) {
        return res.status(400).json({ error: 'invalid_search_parameters' });
    }
    const matches = records.filter(/* Оставляет совпадения по заданным полям. */ item => fields.some(/* Проверяет совпадение запроса с отдельным полем записи. */ field => item[field]?.toLowerCase().includes(q)));
    return res.json({ [key]: matches.slice(offset, offset + limit).map(/* Преобразует результат поиска в формат ответа. */ item => serialize(item)) });
}

// Ищет пользователей среди активных аккаунтов.
app.get('/api/v1/users/search', requireAuth, requireActiveUser, (req, res) => {
    const active = Array.from(usersById.values()).filter(/* Исключает удалённые аккаунты из поиска. */ user => !user.deleted_at);
    return searchCollection(req, res, 'users', active, ['name', 'user_tag'], /* Оставляет поля пользователя, необходимые в поисковой выдаче. */ ({ user_id, name, user_tag, description, avatar_url }) =>
        ({ user_id, name, user_tag, description, avatar_url }));
});

app.get('/api/v1/pins/search', /* Ищет пины по названию и описанию. */ (req, res) =>
    searchCollection(req, res, 'pins', Array.from(pins.values()), ['name', 'description'], serializePin));

// Ищет среди досок, доступных зрителю.
app.get('/api/v1/desks/search', (req, res) => {
    const viewer = getRequestUser(req);
    const visible = Array.from(desks.values()).filter(/* Оставляет доски, доступные этому пользователю. */ desk => canViewDesk(desk, viewer));
    return searchCollection(req, res, 'desks', visible, ['name', 'description'], serializeDesk);
});

// Формирует страницу ленты с сортировкой и курсором.
app.post('/api/v1/pins/search', (req, res) => {
    const requestedLimit = req.body?.limit == null ? 20 : Number(req.body.limit);
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
        return validationError(res, { limit: 'must_be_integer_between_1_and_100' });
    }

    let result = Array.from(pins.values()).sort(/* Сортирует публикации по времени с дополнительной сортировкой по идентификатору. */ (a, b) => {
        const timeDifference = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        return timeDifference || b.pin_id - a.pin_id;
    });

    const cursor = req.body?.cursor;
    if (cursor != null) {
        const cursorId = validId(cursor.id);
        const cursorDate = typeof cursor.created_at === 'string' ? new Date(cursor.created_at) : null;
        if (!cursorId || !cursorDate || Number.isNaN(cursorDate.getTime())) {
            return validationError(res, { cursor: 'invalid_cursor' });
        }
        result = result.filter(/* Выбирает пины старше курсора выдачи. */ (pin) => {
            const pinTime = new Date(pin.created_at).getTime();
            const cursorTime = cursorDate.getTime();
            return pinTime < cursorTime || (pinTime === cursorTime && pin.pin_id < cursorId);
        });
    }

    const hasMore = result.length > requestedLimit;
    const page = result.slice(0, requestedLimit);
    const lastPin = page.at(-1);
    const nextCursor = hasMore && lastPin
        ? { created_at: lastPin.created_at, id: lastPin.pin_id }
        : null;

    return res.status(200).json({ pins: page.map(serializePin), next_cursor: nextCursor });
});

// Читаем поля и файлы формы с ограничением на общий размер запроса.
function readMultipart(req, maxBytes) {
    return new Promise(/* Читает поток тела запроса и извлекает части формы. */ (resolve, reject) => {
        const contentType = req.get('Content-Type') || '';
        const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
        if (!/^multipart\/form-data/i.test(contentType) || !boundaryMatch) {
            reject(Object.assign(new Error('Ожидался multipart/form-data'), { status: 400 }));
            return;
        }

        const boundary = (boundaryMatch[1] || boundaryMatch[2]).trim();
        if (!boundary || boundary.length > 200) {
            reject(Object.assign(new Error('Некорректный multipart boundary'), { status: 400 }));
            return;
        }

        const chunks = [];
        let totalBytes = 0;
        let exceeded = false;
        // Накапливает части запроса с проверкой лимита размера.
        req.on('data', (chunk) => {
            totalBytes += chunk.length;
            if (totalBytes > maxBytes) {
                exceeded = true;
                chunks.length = 0;
                return;
            }
            if (!exceeded) chunks.push(chunk);
        });
        req.on('error', reject);
        // Разбирает накопленные поля и файлы после чтения запроса.
        req.on('end', () => {
            if (exceeded) {
                reject(Object.assign(new Error('Размер изображения или запроса превышает 10 MiB'), { status: 413 }));
                return;
            }
            try {
                const buffer = Buffer.concat(chunks);
                const delimiter = Buffer.from(`--${boundary}`);
                const nextDelimiter = Buffer.from(`\r\n--${boundary}`);
                const fields = {};
                const files = {};
                let position = 0;

                while (position < buffer.length) {
                    const delimiterIndex = buffer.indexOf(delimiter, position);
                    if (delimiterIndex < 0) break;
                    position = delimiterIndex + delimiter.length;
                    if (buffer.subarray(position, position + 2).toString() === '--') break;
                    if (buffer.subarray(position, position + 2).toString() === '\r\n') position += 2;

                    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n'), position);
                    if (headerEnd < 0) break;
                    const headerText = buffer.subarray(position, headerEnd).toString('utf8');
                    const contentStart = headerEnd + 4;
                    const partEnd = buffer.indexOf(nextDelimiter, contentStart);
                    if (partEnd < 0) break;

                    const contentDisposition = headerText.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || '';
                    const name = contentDisposition.match(/(?:^|;)\s*name="([^"]+)"/i)?.[1];
                    const filename = contentDisposition.match(/(?:^|;)\s*filename="([^"]*)"/i)?.[1];
                    const mimeType = headerText.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() || 'application/octet-stream';
                    const data = buffer.subarray(contentStart, partEnd);

                    if (name) {
                        if (filename !== undefined) files[name] = { filename, mimeType, data };
                        else fields[name] = data.toString('utf8');
                    }
                    position = partEnd + 2;
                }
                resolve({ fields, files });
            } catch (error) {
                reject(Object.assign(error, { status: 400 }));
            }
        });
    });
}

// Определяет расширение по содержимому загруженного изображения.
function detectImageExtension(buffer) {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
    if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) return 'gif';
    if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
        && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
    return null;
}

// Проверяет изображение и создаёт пин с загруженным файлом.
app.post('/api/v1/pins', requireAuth, requireCsrf, requireActiveUser, async (req, res, next) => {
    try {
        const { fields, files } = await readMultipart(req, MAX_MULTIPART_BYTES);
        const name = typeof fields.name === 'string' ? fields.name.trim() : '';
        const description = typeof fields.description === 'string' ? fields.description.trim() : '';
        let tags = [];
        if (fields.tags != null && fields.tags !== '') {
            try {
                tags = JSON.parse(fields.tags);
            } catch {
                return validationError(res, { tags: 'invalid_json' });
            }
            if (!Array.isArray(tags) || tags.some(/* Находит тег, переданный не строкой. */ (tag) => typeof tag !== 'string')) {
                return validationError(res, { tags: 'must_be_array_of_strings' });
            }
        }

        const image = files.image;
        if (!name) return validationError(res, { name: 'required' });
        if (!image || !image.data.length) return validationError(res, { image: 'required' });
        if (image.data.length > MAX_IMAGE_BYTES) {
            return res.status(413).json({ error: 'payload_too_large', message: 'Размер изображения не должен превышать 10 MiB' });
        }

        const extension = detectImageExtension(image.data);
        if (!extension) {
            return validationError(res, { image: 'unsupported_image_format' });
        }

        const filename = `${crypto.randomUUID()}.${extension}`;
        await writeFile(path.join(UPLOAD_DIR, filename), image.data, { flag: 'wx' });

        const pin = {
            pin_id: nextPinId++,
            creator_id: req.user.user_id,
            image_url: `/images/${filename}`,
            name,
            description,
            tags,
            created_at: new Date().toISOString(),
        };
        pins.set(pin.pin_id, pin);
        for (const [subscriber, authors] of subscriptions) {
            if (authors.has(req.user.user_id)) social.notify(Number(subscriber), req.user, 'new_pin', pin.pin_id);
        }
        getSet(savedPins, req.user.user_id).add(pin.pin_id);
        return res.status(201).json(serializePin(pin));
    } catch (error) {
        return next(error);
    }
});

// Возвращает данные одного пина.
app.get('/api/v1/pins/:pinID', (req, res) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id', message: 'Некорректный ID пина' });
    const pin = pins.get(pinId);
    if (!pin) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    const result = serializePin(pin);
    const author = usersById.get(Number(pin.creator_id));
    if (author) {
        const viewer = getRequestUser(req);
        result.author = {
            user_id: author.user_id,
            followers_count: followersCount(author.user_id),
            is_subscribed: viewer ? Boolean(subscriptions.get(String(viewer.user_id))?.has(author.user_id)) : false,
            name: author.name,
            user_tag: author.user_tag,
            avatar_url: assetUrl(author.avatar_url),
        };
    }
    return res.status(200).json(result);
});

// Проверяет владельца пина и применяет правки.
app.patch('/api/v1/pins/:pinID', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id', message: 'Некорректный ID пина' });
    const pin = pins.get(pinId);
    if (!pin) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    if (Number(pin.creator_id) !== Number(req.user.user_id)) {
        return res.status(403).json({ error: 'forbidden', message: 'Изменять пин может только его автор' });
    }

    const body = req.body || {};
    const allowedFields = ['name', 'description'];
    const keys = Object.keys(body);
    if (!keys.length || keys.some(/* Проверяет наличие лишних полей при изменении пина. */ (key) => !allowedFields.includes(key))) {
        return validationError(res, { body: 'empty_or_unknown_fields' });
    }
    if (Object.hasOwn(body, 'name') && typeof body.name !== 'string') {
        return validationError(res, { name: 'must_be_string' });
    }
    if (Object.hasOwn(body, 'description') && body.description !== null && typeof body.description !== 'string') {
        return validationError(res, { description: 'must_be_string_or_null' });
    }

    if (Object.hasOwn(body, 'name')) {
        const name = body.name.trim();
        if (!name) return validationError(res, { name: 'required' });
        pin.name = name;
    }
    if (Object.hasOwn(body, 'description')) {
        pin.description = body.description === null ? '' : body.description.trim();
    }
    return res.status(200).json(serializePin(pin));
});

// Удаляет пин и связанные с ним данные.
app.delete('/api/v1/pins/:pinID', requireAuth, requireCsrf, requireActiveUser, async (req, res, next) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id', message: 'Некорректный ID пина' });
    const pin = pins.get(pinId);
    if (!pin) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    if (Number(pin.creator_id) !== Number(req.user.user_id) && !req.user.is_admin) {
        return res.status(403).json({ error: 'forbidden', message: 'Удалять пин может его автор или администратор' });
    }

    pins.delete(pinId);
    for (const desk of desks.values()) desk.pin_ids = desk.pin_ids.filter(/* Убирает удалённый пин из привязок доски. */ (id) => Number(id) !== pinId);
    for (const userPins of savedPins.values()) userPins.delete(pinId);
    likedPins.delete(String(pinId));

    // Загруженный пользователем файл больше не нужен. Удаляем его только
    // внутри UPLOAD_DIR; внешние Unsplash URL и прочие пути не затрагиваем.
    const uploadedFilename = typeof pin.image_url === 'string'
        ? path.basename(pin.image_url)
        : '';
    if (/^[a-f0-9-]+\.(?:jpg|png|gif|webp)$/i.test(uploadedFilename)) {
        try {
            await unlink(path.join(UPLOAD_DIR, uploadedFilename));
        } catch (error) {
            if (error.code !== 'ENOENT') return next(error);
        }
    }
    return res.status(204).end();
});

// Выдаёт статистику лайков пина.
app.get('/api/v1/pins/:pinID/likes', (req, res) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id' });
    if (!pins.has(pinId)) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    const user = getRequestUser(req);
    const likes = getSet(likedPins, pinId);
    return res.status(200).json({
        likes_count: likes.size,
        liked_by_me: user ? likes.has(user.user_id) : false,
    });
});

// Ставит лайк выбранному пину.
app.post('/api/v1/pins/:pinID/like', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id' });
    if (!pins.has(pinId)) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    const likes = getSet(likedPins, pinId);
    likes.add(req.user.user_id);
    social.notify(pins.get(pinId).creator_id, req.user, 'pin_like', pinId);
    return res.status(200).json({ likes_count: likes.size, liked_by_me: true });
});

// Снимает лайк с пина.
app.delete('/api/v1/pins/:pinID/like', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const pinId = validId(req.params.pinID);
    if (!pinId) return res.status(400).json({ error: 'invalid_id' });
    if (!pins.has(pinId)) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    const likes = getSet(likedPins, pinId);
    likes.delete(req.user.user_id);
    social.removeNotice(pins.get(pinId).creator_id, req.user, 'pin_like', pinId);
    return res.status(200).json({ likes_count: likes.size, liked_by_me: false });
});

// Не входит в спецификацию v1: dev-only API сохранений, нужен текущему экрану профиля.
// Возвращает сохранённые пины для профиля.
app.get('/api/v1/users/:userID/saved-pins', requireAuth, requireActiveUser, (req, res) => {
    const targetUserId = validId(req.params.userID);
    if (!targetUserId) return res.status(400).json({ error: 'invalid_id' });
    if (targetUserId !== req.user.user_id) return res.status(403).json({ error: 'forbidden' });
    const userPins = Array.from(getSet(savedPins, targetUserId))
        .map(/* Находит сохранённый пин по идентификатору. */ (pinId) => pins.get(Number(pinId)))
        .filter(Boolean)
        .map(serializePin);
    return res.status(200).json({ pins: userPins });
});

// Desks — соответствует PR #62.
// -----------------------------------------------------------------------------
// Выдаёт доступные зрителю доски пользователя.
app.get('/api/v1/users/:userID/desks', (req, res) => {
    const userId = validId(req.params.userID);
    if (!userId) return res.status(400).json({ error: 'invalid_id' });
    const viewer = getRequestUser(req);
    const result = getUserDesks(userId)
        .filter(/* Оставляет доступные зрителю доски автора. */ (desk) => canViewDesk(desk, viewer))
        .slice(0, 100)
        .map(/* Готовит доступную доску к выдаче через API. */ (desk) => serializeDesk(desk));
    return res.status(200).json({ desks: result });
});

// Перечисляет доски текущего пользователя.
app.get('/api/v1/desks/me', requireAuth, requireActiveUser, (req, res) => {
    return res.status(200).json({ desks: getUserDesks(req.user.user_id).map(/* Готовит свою доску к выдаче через API. */ (desk) => serializeDesk(desk)) });
});

// Создаёт доску с проверенными полями.
app.post('/api/v1/desks', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const body = req.body || {};
    if (Object.hasOwn(body, 'name') && body.name !== null && typeof body.name !== 'string') {
        return validationError(res, { name: 'must_be_string_or_null' });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (body.description != null && typeof body.description !== 'string') return validationError(res, { description: 'must_be_string_or_null' });
    const entryStatus = body.entry_status == null ? 0 : Number(body.entry_status);
    if (![0, 1, 2].includes(entryStatus)) return validationError(res, { entry_status: 'must_be_0_1_or_2' });
    if (body.avatar_img_url != null && typeof body.avatar_img_url !== 'string') return validationError(res, { avatar_img_url: 'must_be_string_or_null' });

    const desk = {
        desk_id: nextDeskId++,
        creator_id: req.user.user_id,
        name: name || 'Untitled desk',
        description: body.description ?? null,
        avatar_img_url: body.avatar_img_url ?? null,
        entry_status: entryStatus,
        pin_ids: [],
        created_at: new Date().toISOString(),
    };
    desks.set(String(desk.desk_id), desk);
    return res.status(201).json(serializeDesk(desk));
});

// Возвращает выбранную доску после проверки видимости.
app.get('/api/v1/desks/:deskID', (req, res) => {
    const deskId = validId(req.params.deskID);
    if (!deskId) return res.status(400).json({ error: 'invalid_id' });
    const desk = desks.get(String(deskId));
    if (!desk) return res.status(404).json({ error: 'not_found', message: 'Доска не найдена' });

    const user = getRequestUser(req);
    if (!canViewDesk(desk, user)) {
        return res.status(403).json({ error: 'forbidden', message: 'Доступ к доске запрещён' });
    }
    return res.status(200).json(serializeDesk(desk, true));
});

// Обновляет указанные владельцем поля доски.
app.patch('/api/v1/desks/:deskID', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const deskId = validId(req.params.deskID);
    if (!deskId) return res.status(400).json({ error: 'invalid_id' });
    const desk = desks.get(String(deskId));
    if (!desk) return res.status(404).json({ error: 'not_found', message: 'Доска не найдена' });
    if (!isDeskOwner(desk, req.user)) return res.status(403).json({ error: 'forbidden', message: 'Вы не владелец доски' });

    const body = req.body || {};
    const fieldsAllowed = ['name', 'description', 'entry_status', 'avatar_img_url'];
    const keys = Object.keys(body);
    if (!keys.length || keys.some(/* Проверяет наличие лишних полей при изменении доски. */ (key) => !fieldsAllowed.includes(key))) {
        return validationError(res, { body: 'empty_or_unknown_fields' });
    }

    if (Object.hasOwn(body, 'name') && body.name !== null && typeof body.name !== 'string') {
        return validationError(res, { name: 'must_be_string_or_null' });
    }
    if (Object.hasOwn(body, 'description') && body.description !== null && typeof body.description !== 'string') {
        return validationError(res, { description: 'must_be_string_or_null' });
    }
    if (Object.hasOwn(body, 'avatar_img_url') && body.avatar_img_url !== null && typeof body.avatar_img_url !== 'string') {
        return validationError(res, { avatar_img_url: 'must_be_string_or_null' });
    }
    if (Object.hasOwn(body, 'entry_status') && ![0, 1, 2].includes(Number(body.entry_status))) {
        return validationError(res, { entry_status: 'must_be_0_1_or_2' });
    }

    if (Object.hasOwn(body, 'name')) desk.name = body.name === null || !body.name.trim() ? 'Untitled desk' : body.name.trim();
    if (Object.hasOwn(body, 'description')) desk.description = body.description;
    if (Object.hasOwn(body, 'avatar_img_url')) desk.avatar_img_url = body.avatar_img_url;
    if (Object.hasOwn(body, 'entry_status')) desk.entry_status = Number(body.entry_status);

    return res.status(200).json(serializeDesk(desk));
});

// Удаляет доску после проверки владельца.
app.delete('/api/v1/desks/:deskID', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const deskId = validId(req.params.deskID);
    if (!deskId) return res.status(400).json({ error: 'invalid_id' });
    const desk = desks.get(String(deskId));
    if (!desk) return res.status(404).json({ error: 'not_found', message: 'Доска не найдена' });
    if (!isDeskOwner(desk, req.user)) return res.status(403).json({ error: 'forbidden', message: 'Вы не владелец доски' });
    desks.delete(String(deskId));
    return res.status(204).end();
});

// Добавляет существующий пин на доску владельца.
app.post('/api/v1/desks/:deskID/pins/:pinID', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const deskId = validId(req.params.deskID);
    const pinId = validId(req.params.pinID);
    if (!deskId || !pinId) return res.status(400).json({ error: 'invalid_id' });
    const desk = desks.get(String(deskId));
    if (!desk) return res.status(404).json({ error: 'not_found', message: 'Доска не найдена' });
    if (!isDeskOwner(desk, req.user)) return res.status(403).json({ error: 'forbidden', message: 'Вы не владелец доски' });
    if (!pins.has(pinId)) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    if (!desk.pin_ids.includes(pinId)) desk.pin_ids.push(pinId);
    return res.status(204).end();
});

// Убирает пин с доски владельца.
app.delete('/api/v1/desks/:deskID/pins/:pinID', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const deskId = validId(req.params.deskID);
    const pinId = validId(req.params.pinID);
    if (!deskId || !pinId) return res.status(400).json({ error: 'invalid_id' });
    const desk = desks.get(String(deskId));
    if (!desk) return res.status(404).json({ error: 'not_found', message: 'Доска не найдена' });
    if (!isDeskOwner(desk, req.user)) return res.status(403).json({ error: 'forbidden', message: 'Вы не владелец доски' });
    if (!pins.has(pinId)) return res.status(404).json({ error: 'not_found', message: 'Пин не найден' });
    desk.pin_ids = desk.pin_ids.filter(/* Исключает выбранный пин из доски. */ (id) => id !== pinId);
    return res.status(204).end();
});

// -----------------------------------------------------------------------------
// Личные сообщения и события для участников чата.
// -----------------------------------------------------------------------------
// Готовит краткие данные собеседника, включая заглушку удалённого профиля.
function chatUser(user) {
    if (!user || user.deleted_at) return { user_id: user?.user_id || 0, name: 'Пользователь удалён', user_tag: '', avatar_url: null };
    return { user_id: user.user_id, name: user.name, user_tag: user.user_tag, avatar_url: user.avatar_url };
}

// Собираем карточку диалога глазами одного участника, включая его счётчик непрочитанного.
function serializeChat(chat, userId) {
    const participantId = chat.members.find(/* Находит второго участника чата. */ (id) => id !== userId);
    const list = chatMessages.get(chat.chat_id) || [];
    const read = chatReads.get(`${userId}:${chat.chat_id}`) || 0;
    return {
        chat_id: chat.chat_id,
        name: '',
        created_at: chat.created_at,
        participant: { ...chatUser(usersById.get(participantId)), user_id: participantId },
        last_read_message_id: read,
        unread_count: list.filter(/* Выбирает непрочитанные входящие сообщения. */ m => !m.deleted_at && m.author_id !== userId && m.message_id > read).length,
        last_message: list.findLast(/* Выбирает последнее видимое сообщение для карточки диалога. */ (message) => !message.deleted_at) || null,
        updated_at: chat.updated_at,
    };
}

// Проверяет участие пользователя в чате перед вызовом обработчика.
function requireChatMember(req, res, next) {
    const chat = chats.get(Number(req.params.chatID));
    if (!chat || !chat.members.includes(req.user.user_id)) {
        return res.status(404).json({ error: 'not_found', message: 'Чат не найден' });
    }
    req.chat = chat;
    return next();
}

// Возвращает публичные поля активного профиля.
app.get('/api/v1/users/:userID', requireAuth, requireActiveUser, (req, res) => {
    const user = usersById.get(Number(req.params.userID));
    if (!user || user.deleted_at) return res.status(404).json({ error: 'not_found', message: 'Пользователь не найден' });
    return res.json({
        ...chatUser(user),
        followers_count: followersCount(user.user_id),
        is_subscribed: Boolean(subscriptions.get(String(req.user.user_id))?.has(user.user_id)),
    });
});


// Собирает список диалогов пользователя.
app.get('/api/v1/chats', requireAuth, requireActiveUser, (req, res) => {
    const result = [...chats.values()].filter(/* Оставляет чаты, в которых состоит пользователь. */ (chat) => chat.members.includes(req.user.user_id))
        .map(/* Формирует карточку диалога для текущего пользователя. */ (chat) => serializeChat(chat, req.user.user_id))
        .sort(/* Ставит недавно обновлённые диалоги выше. */ (a, b) => b.updated_at.localeCompare(a.updated_at) || b.chat_id - a.chat_id);
    return res.json(result);
});

// Находит или создаёт личный диалог с собеседником.
app.post('/api/v1/chats', requireAuth, requireCsrf, requireActiveUser, (req, res) => {
    const userId = req.body?.user_id;
    if (!Number.isSafeInteger(userId) || userId <= 0 || userId === req.user.user_id) {
        return res.status(400).json({ error: 'bad_request', message: 'Выберите другого пользователя' });
    }
    const user = usersById.get(userId);
    if (!user || user.deleted_at) return res.status(404).json({ error: 'not_found', message: 'Пользователь не найден' });
    let chat = [...chats.values()].find(/* Ищет существующий диалог этой пары пользователей. */ (item) => item.members.includes(userId) && item.members.includes(req.user.user_id));
    if (chat) return res.status(201).json(serializeChat(chat, req.user.user_id));
    const now = new Date().toISOString();
    chat = { chat_id: nextChatId++, members: [req.user.user_id, userId], created_at: now, updated_at: now };
    chats.set(chat.chat_id, chat);
    chatMessages.set(chat.chat_id, []);
    return res.status(201).json(serializeChat(chat, req.user.user_id));
});

// Сдвигает границу прочтения в чате.
app.patch('/api/v1/chats/:chatID/read', requireAuth, requireCsrf, requireActiveUser, requireChatMember, (req, res) => {
    const list = chatMessages.get(req.chat.chat_id);
    const id = req.body?.last_read_message_id ?? list.at(-1)?.message_id ?? 0;
    if (id && !list.some(/* Проверяет, что граница прочтения относится к чату. */ message => message.message_id === id)) return res.sendStatus(404);
    const key = `${req.user.user_id}:${req.chat.chat_id}`;
    chatReads.set(key, Math.max(chatReads.get(key) || 0, id));
    res.sendStatus(204);
});

// Страница истории строится относительно идентификатора предыдущего сообщения.
// Выдаёт страницу сообщений выбранного чата.
app.get('/api/v1/chats/:chatID/messages', requireAuth, requireActiveUser, requireChatMember, (req, res) => {
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    const beforeId = req.query.before_id === undefined ? 0 : Number(req.query.before_id);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(beforeId) || beforeId < 0) {
        return res.status(400).json({ error: 'некорректные параметры пагинации' });
    }
    return res.json((chatMessages.get(req.chat.chat_id) || [])
        .filter(/* Выбирает сообщения до границы запрошенной страницы. */ (message) => !beforeId || message.message_id < beforeId).slice(-limit));
});

// Сохраняет сообщение и публикует событие для участников чата.
app.post('/api/v1/chats/:chatID/messages', requireAuth, requireCsrf, requireActiveUser, requireChatMember, (req, res) => {
    // body — контракт Go; text поддерживает старую вкладку фронта до обновления.
    const rawBody = req.body?.body ?? req.body?.text;
    const body = typeof rawBody === 'string' ? rawBody.trim() : '';
    if (!body || Array.from(body).length > 4000) return res.status(400).json({ error: 'bad_request', message: 'Сообщение должно содержать от 1 до 4000 символов' });
    const participant = usersById.get(req.chat.members.find(/* Определяет адресата нового сообщения. */ (id) => id !== req.user.user_id));
    if (!participant || participant.deleted_at) return res.status(404).json({ error: 'not_found', message: 'Собеседник удалил аккаунт' });
    const list = chatMessages.get(req.chat.chat_id);
    const relatedTo = req.body.related_to ?? null;
    if (relatedTo !== null && (!Number.isSafeInteger(relatedTo) || !list.some(/* Проверяет, что цитируемое сообщение существует и доступно. */ (item) => item.message_id === relatedTo && !item.deleted_at))) {
        return res.status(400).json({ error: 'bad_request', message: 'Сообщение для ответа не найдено в этом чате' });
    }
    const message = {
        message_id: nextMessageId++, chat_id: req.chat.chat_id, author_id: req.user.user_id,
        author_name: req.user.name, author_tag: req.user.user_tag,
        body, related_to: relatedTo, created_at: new Date().toISOString(), deleted_at: null,
    };
    list.push(message);
    req.chat.updated_at = message.created_at;
    publish('chats', req.chat.members, { type: 'message', message });
    return res.status(201).json(message);
});

// Будущий маршрут chat_service. В mock — мягкое удаление для обоих участников.
// Скрывает удалённое сообщение у обоих участников чата.
app.delete('/api/v1/chats/:chatID/messages/:messageID', requireAuth, requireCsrf, requireActiveUser, requireChatMember, (req, res) => {
    const message = chatMessages.get(req.chat.chat_id).find(/* Ищет сообщение для удаления в текущем чате. */ (item) => item.message_id === Number(req.params.messageID));
    if (!message) return res.status(404).json({ error: 'not_found', message: 'Сообщение не найдено' });
    if (message.author_id !== req.user.user_id) return res.status(403).json({ error: 'forbidden', message: 'Можно удалить только свои сообщения' });
    message.body = '';
    message.deleted_at ||= new Date().toISOString();
    publish('chats', req.chat.members, { type: 'message_deleted', chat_id: req.chat.chat_id, message_id: message.message_id });
    return res.status(204).end();
});

// -----------------------------------------------------------------------------
// Dev-only image URLs and static uploaded files.
// -----------------------------------------------------------------------------
// Рисует локальную SVG-заглушку с цветом, зависящим от идентификатора.
function demoSvg(id) {
    const hue = (Number(id) * 37) % 360;
    const hue2 = (hue + 75) % 360;
    const label = `IDEA ${Number(id)}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800" viewBox="0 0 640 800">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="hsl(${hue},62%,78%)"/><stop offset="1" stop-color="hsl(${hue2},55%,45%)"/></linearGradient><filter id="s"><feGaussianBlur stdDeviation="24"/></filter></defs>
<rect width="640" height="800" fill="url(#g)"/><circle cx="480" cy="180" r="150" fill="#fff" opacity=".22" filter="url(#s)"/><circle cx="130" cy="600" r="190" fill="#fff" opacity=".2"/>
<path d="M0 610 Q160 500 300 620 T640 600 V800 H0Z" fill="#fff" opacity=".2"/><rect x="70" y="80" width="500" height="640" rx="42" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="4"/>
<text x="320" y="390" text-anchor="middle" font-family="Arial,sans-serif" font-size="56" font-weight="700" fill="#fff">${label}</text><text x="320" y="445" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#fff" opacity=".9">LOCAL DEV PREVIEW</text></svg>`;
}

// Отдаёт загруженное изображение или тестовую заглушку.
app.get('/images/:filename', async (req, res, next) => {
    const filename = path.basename(req.params.filename);
    const demoMatch = filename.match(/^demo-pin-(\d+)\.svg$/);
    if (demoMatch) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.type('image/svg+xml').send(demoSvg(Number(demoMatch[1])));
        return;
    }

    if (filename !== req.params.filename || !/^[a-f0-9-]+\.(?:jpg|png|gif|webp)$/i.test(filename)) {
        return res.status(404).json({ error: 'not_found', message: 'Изображение не найдено' });
    }
    return res.sendFile(path.join(UPLOAD_DIR, filename), /* Возвращает ошибку чтения изображения, если ответ ещё не отправлен. */ (error) => {
        if (error && !res.headersSent) {
            if (error.statusCode === 404) res.status(404).json({ error: 'not_found', message: 'Изображение не найдено' });
            else next(error);
        }
    });
});

// -----------------------------------------------------------------------------
// Ошибки и запуск.
// -----------------------------------------------------------------------------
// Возвращает JSON-ошибку для неизвестного маршрута API.
app.use('/api', (req, res) => {
    return res.status(404).json({ error: 'not_found', message: 'API endpoint не найден' });
});

// Преобразует ошибку обработки запроса в HTTP-ответ.
app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    const status = Number(error.status || error.statusCode) || 500;
    if (status === 413) {
        return res.status(413).json({ error: 'payload_too_large', message: 'Размер запроса превышает допустимый лимит' });
    }
    if (status === 400) {
        return res.status(400).json({ error: 'bad_request', message: error.message || 'Некорректный запрос' });
    }
    console.error('[dev api] request failed:', error);
    return res.status(500).json({ error: 'internal_server_error', message: 'Внутренняя ошибка dev API' });
});

if (process.argv[1] === __filename) {
    const server = app.listen(PORT, /* Выводит адрес запущенного локального API. */ () => {
        console.log(`[dev api] Mock API: http://localhost:${PORT}`);
        console.log('[dev api] Demo account: demo / DemoPass123');
        console.log(`[dev api] Uploaded images: ${UPLOAD_DIR}`);
    });
    attachMockSockets(server);
}
