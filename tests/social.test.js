// Проверяем сценарии работы социального API через локальный HTTP-сервер.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { app, attachMockSockets } from '../server.dev.js';

let server;
let base;
let owner;
let visitor;

// Выполняет тестовый запрос и сверяет код ответа.
async function request(path, method = 'GET', headers = {}, data, status = 200) {
    const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(data),
    });
    assert.equal(response.status, status, method + ' ' + path);
    if (response.ok && status !== 204) return response.json();
}

// Входит под тестовым пользователем и собирает заголовки для следующих запросов.
async function login(user_tag) {
    const response = await fetch(base + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_tag, password: 'DemoPass123' }),
    });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie().map(/* Берёт только имя и значение каждой cookie. */ value => value.split(';')[0]);
    const csrf = cookies.find(/* Извлекает cookie с CSRF-токеном из тестового ответа. */ value => value.startsWith('csrf_token='));
    return { Cookie: cookies.join('; '), 'X-CSRF-Token': csrf.split('=')[1] };
}

// Запускает локальный API на свободном порту перед тестами.
before(async () => {
    server = app.listen(0, '127.0.0.1');
    attachMockSockets(server);
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
    await request('/auth/register', 'POST', {}, {
        name: 'Полина', user_tag: 'visitor', password: 'DemoPass123', birth_date: '2001-01-01',
    }, 201);
    owner = await login('demo');
    visitor = await login('visitor');
});

after(/* Закрывает HTTP-сервер после тестового набора. */ () => server.close());

// Проверяет гостевое чтение, защиту записи и действия с комментариями.
test('Комментарии доступны гостям, а запись требует авторизации и CSRF', async () => {
    const path = '/social/pins/1/comments';
    const data = { body: ' Привет ' };
    await request(path, 'POST', {}, data, 401);
    await request(path, 'POST', { Cookie: visitor.Cookie }, data, 403);
    await request(path, 'POST', visitor, { body: 'а'.repeat(2001) }, 400);
    const first = await request(path, 'POST', visitor, data, 201);
    assert.equal(first.body, 'Привет');
    const second = await request(path, 'POST', owner, { body: 'Ответ', parent_id: first.id }, 201);
    assert.equal(second.parent_id, first.id);
    assert.equal(second.author_avatar_url, null);
    await request('/social/pins/2/comments', 'POST', visitor, { body: 'Ответ', parent_id: first.id }, 404);
    const page = await request(path + '?limit=1');
    assert.equal(page.total_count, 2);
    assert.equal(page.items[0].id, second.id);
    const next = await request(path + '?before_id=' + page.next_before_id);
    assert.equal(next.items[0].id, first.id);

    const comment = '/social/comments/' + first.id;
    await request(comment, 'PATCH', owner, data, 404);
    const updated = await request(comment, 'PATCH', visitor, { body: 'Новый текст' });
    assert.equal(updated.body, 'Новый текст');
    await request(comment, 'DELETE', owner, undefined, 404);
    await request(comment, 'DELETE', visitor, undefined, 204);
    assert.equal((await request(path)).items.length, 1);
});

// Проверяет создание уведомлений и отметки их прочтения.
test('Уведомления о комментарии, лайке и подписке можно читать по одному и все сразу', async () => {
    const path = '/notifications';
    await request('/social/pins/2/comments', 'POST', visitor, { body: 'Здорово!' }, 201);
    await request('/pins/2/like', 'POST', visitor);
    await request('/users/1/subscription', 'POST', visitor, undefined, 204);
    const { items } = await request(path, 'GET', owner);
    assert.deepEqual(items.slice(0, 3).map(/* Собирает типы уведомлений для проверки. */ n => n.type), ['follow', 'pin_like', 'pin_comment']);
    const read = path + '/' + items[0].id + '/read';
    await request(read, 'PATCH', visitor, undefined, 404);
    await request(read, 'PATCH', owner, undefined, 204);
    assert.ok((await request(path, 'GET', owner)).items[0].read_at);
    await request(path + '/read-all', 'PATCH', owner, undefined, 204);
    assert.equal((await request(path + '/unread-count', 'GET', owner)).count, 0);
});

// Проверяет открытие, отзыв и ограничения публичных ссылок.
test('Публичные ссылки доступны без входа до отзыва, приватные доски закрыты', async () => {
    const path = '/social/shares';
    for (const type of ['pin', 'desk']) {
        const share = await request(path, 'POST', visitor, { resource_type: type, resource_id: 1 }, 201);
        const url = path + '/' + share.url.split('/').pop();
        assert.equal((await request(url)).resource_type, type);
        assert.equal((await request(path, 'GET', visitor)).items[0].url, undefined);
        await request(path + '/' + share.id, 'DELETE', owner, undefined, 404);
        await request(path + '/' + share.id, 'DELETE', visitor, undefined, 204);
        await request(url, 'GET', {}, undefined, 404);
    }
    await request(path, 'POST', visitor, { resource_type: 'desk', resource_id: 3 }, 404);
});

// Проверяет события общего сокета и частичное прочтение переписки.
test('Общий сокет чатов и частичное прочтение сообщений', { timeout: 6000 }, async t => {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/chats/ws', { headers: owner });
    t.after(/* Закрывает тестовое соединение чата. */ () => ws.terminate());
    await once(ws, 'open');
    const chat = await request('/chats', 'POST', visitor, { user_id: 1 }, 201);
    const path = '/chats/' + chat.chat_id;
    const event = once(ws, 'message');
    const first = await request(path + '/messages', 'POST', visitor, { body: 'Первое' }, 201);
    assert.deepEqual(JSON.parse((await event)[0]), { type: 'message', message: first });
    await request(path + '/messages', 'POST', visitor, { body: 'Второе' }, 201);
    // Читает состояние проверяемого диалога перед очередным утверждением.
    const state = async () => (await request('/chats', 'GET', owner))[0];
    assert.equal((await state()).unread_count, 2);
    const read = { last_read_message_id: first.message_id };
    await request(path + '/read', 'PATCH', owner, read, 204);
    assert.equal((await state()).unread_count, 1);
    assert.equal((await state()).last_read_message_id, first.message_id);
    await request(path + '/read', 'PATCH', owner, undefined, 204);
    await request(path + '/read', 'PATCH', owner, read, 204);
    assert.equal((await state()).unread_count, 0);
});

// Сверяет данные уведомления из сокета и ответа HTTP.
test('Событие уведомления совпадает с HTTP-ответом', { timeout: 6000 }, async t => {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/notifications/ws', { headers: owner });
    t.after(/* Закрывает тестовое соединение уведомлений. */ () => ws.terminate());
    await once(ws, 'open');
    const event = once(ws, 'message');
    await request('/pins/3/like', 'POST', visitor);
    const notice = JSON.parse((await event)[0]);
    assert.equal(notice.type, 'notification');
    assert.deepEqual(notice.notification, (await request('/notifications', 'GET', owner)).items[0]);
});
