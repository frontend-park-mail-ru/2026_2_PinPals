import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from '../server.dev.js';

let server;
let base;
let owner;
let visitor;

async function request(path, method = 'GET', headers = {}, data, status = 200) {
    const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(data),
    });
    assert.equal(response.status, status, method + ' ' + path);
    if (response.ok && status !== 204) return response.json();
}

async function login(user_tag) {
    const response = await fetch(base + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_tag, password: 'DemoPass123' }),
    });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]);
    const csrf = cookies.find(value => value.startsWith('csrf_token='));
    return { Cookie: cookies.join('; '), 'X-CSRF-Token': csrf.split('=')[1] };
}

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
    await request('/auth/register', 'POST', {}, {
        name: 'Полина', user_tag: 'visitor', password: 'DemoPass123', birth_date: '2001-01-01',
    }, 201);
    owner = await login('demo');
    visitor = await login('visitor');
});

after(() => server.close());

test('Комментарии доступны гостям, а запись требует авторизации и CSRF', async () => {
    const path = '/social/pins/1/comments';
    const data = { body: ' Привет ' };
    await request(path, 'POST', {}, data, 401);
    await request(path, 'POST', { Cookie: visitor.Cookie }, data, 403);
    await request(path, 'POST', visitor, { body: 'а'.repeat(2001) }, 400);
    const first = await request(path, 'POST', visitor, data, 201);
    assert.equal(first.body, 'Привет');
    const second = await request(path, 'POST', owner, { body: 'Ответ' }, 201);
    const page = await request(path + '?limit=1');
    assert.equal(page.items[0].id, second.id);
    const next = await request(path + '?before_id=' + page.next_before_id);
    assert.equal(next.items[0].id, first.id);

    const comment = '/social/comments/' + first.id;
    await request(comment, 'PATCH', owner, data, 404);
    const updated = await request(comment, 'PATCH', visitor, { body: 'Новый текст' });
    assert.equal(updated.body, 'Новый текст');
    await request(comment, 'DELETE', owner, undefined, 204);
    assert.equal((await request(path)).items.length, 1);
});

test('Уведомления о комментарии, лайке и подписке можно читать по одному и все сразу', async () => {
    const path = '/notifications';
    await request('/social/pins/2/comments', 'POST', visitor, { body: 'Здорово!' }, 201);
    await request('/pins/2/like', 'POST', visitor);
    await request('/users/1/subscription', 'POST', visitor, undefined, 204);
    const { items } = await request(path, 'GET', owner);
    assert.deepEqual(items.slice(0, 3).map(n => n.type), ['follow', 'pin_like', 'pin_comment']);
    const read = path + '/' + items[0].id + '/read';
    await request(read, 'PATCH', visitor, undefined, 404);
    await request(read, 'PATCH', owner, undefined, 204);
    assert.ok((await request(path, 'GET', owner)).items[0].read_at);
    await request(path + '/read-all', 'PATCH', owner, undefined, 204);
    assert.equal((await request(path + '/unread-count', 'GET', owner)).count, 0);
});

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
