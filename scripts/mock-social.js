// Локальные обработчики комментариев, уведомлений и ссылок на публикации.
import { randomBytes } from 'node:crypto';

// Ограничиваем выдачу и возвращаем курсор для следующей страницы.
function sendPage(req, res, records, extra = {}) {
    const limit = Number(req.query.limit ?? 20);
    const before = Number(req.query.before_id ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(before) || before < 1) {
        return res.status(400).json({ error: 'invalid pagination' });
    }
    const rows = records.filter(/* Оставляет записи до курсора страницы. */ item => item.id < before);
    const items = rows.slice(0, limit);
    res.json({ ...extra, items, next_before_id: rows.length > limit ? items.at(-1).id : undefined });
}

// Проверяет длину текста комментария и убирает пробелы по краям.
function commentBody(req) {
    const body = req.body?.body;
    if (typeof body !== 'string' || body.includes('\0') || Array.from(body.trim()).length > 2000) return '';
    return body.trim();
}

// Регистрирует маршруты комментариев, уведомлений и публичных ссылок.
export function registerSocial(app, { publish, pins, desks, usersById, requireAuth, requireActiveUser, requireCsrf }) {
    const auth = [requireAuth, requireActiveUser];
    const write = [...auth, requireCsrf];
    const comments = new Map();
    const notifications = new Map();
    const shares = new Map();
    const hidden = new Set();
    let nextComment = 1;
    let nextNotification = 1;
    let nextShare = 1;

    // Возвращает ящик пользователя, создавая его при первом обращении.
    function inbox(id) {
        if (!notifications.has(id)) notifications.set(id, []);
        return notifications.get(id);
    }

    // Добавляет уведомление адресату и отправляет событие для открытого интерфейса.
    function notify(recipient, actor, type, resource, commentId) {
        if (actor.user_id === recipient) return;
        const list = inbox(recipient);
        if (!commentId) {
            const previous = list.find(/* Находит уже созданное уведомление об этом действии. */ n => n.actor_id === actor.user_id && n.type === type && n.resource_id === resource);
            if (previous) {
                hidden.delete(previous.id);
                return;
            }
        }
        list.unshift({
            id: nextNotification++, type, resource_type: type === 'follow' ? 'user' : 'pin',
            resource_id: resource, comment_id: commentId, actor_id: actor.user_id,
            actor_avatar_url: actor.avatar_url || null,
            actor_name: actor.name, actor_tag: actor.user_tag, created_at: new Date().toISOString(),
        });
        publish('notifications', [recipient], { type: 'notification', notification: list[0] });
    }

    // Удаляет уведомление об отменённом действии по его типу, автору и ресурсу.
    function removeNotice(recipient, actor, type, resource) {
        const item = inbox(recipient).find(/* Находит уведомление об отменяемом действии. */ n =>
            n.actor_id === actor.user_id && n.type === type && n.resource_id === resource);
        if (item) {
            item.read_at ??= new Date().toISOString();
            hidden.add(item.id);
        }
    }

    app.get('/api/v1/festivals/me', auth, /* Возвращает права модератора текущего пользователя. */ (req, res) => res.json({ is_admin: Boolean(req.user.is_admin) }));
    const notices = '/api/v1/notifications';
    app.get(notices, auth, /* Возвращает страницу доступных уведомлений. */ (req, res) => sendPage(req, res, inbox(req.user.user_id).filter(/* Исключает скрытые записи из ящика. */ n => !hidden.has(n.id))));
    // Подсчитывает непрочитанные уведомления для индикатора.
    app.get(notices + '/unread-count', auth, (req, res) => {
        res.json({ count: inbox(req.user.user_id).filter(/* Выбирает непрочитанные уведомления. */ item => !item.read_at).length });
    });
    // Отмечает все уведомления в ящике прочитанными.
    app.patch(notices + '/read-all', write, (req, res) => {
        for (const item of inbox(req.user.user_id)) item.read_at ??= new Date().toISOString();
        res.sendStatus(204);
    });
    // Сохраняет отметку прочтения одного уведомления.
    app.patch(notices + '/:id/read', write, (req, res) => {
        const item = inbox(req.user.user_id).find(/* Ищет уведомление в ящике пользователя по идентификатору. */ n => n.id === Number(req.params.id));
        if (!item || hidden.has(item.id)) return res.sendStatus(404);
        item.read_at ??= new Date().toISOString();
        res.sendStatus(204);
    });

    const pinComments = '/api/v1/social/pins/:pinID/comments';
    // Выдаёт страницу обсуждения существующего пина.
    app.get(pinComments, (req, res) => {
        const pinId = Number(req.params.pinID);
        if (!pins.has(pinId)) return res.sendStatus(404);
        const items = [...comments.values()].reverse().filter(/* Оставляет комментарии к запрошенному пину. */ item => item.pin_id === pinId);
        sendPage(req, res, items, { total_count: items.length });
    });
    // Публикует комментарий к пину и создаёт нужные уведомления.
    app.post(pinComments, write, (req, res) => {
        const pin = pins.get(Number(req.params.pinID));
        if (!pin) return res.sendStatus(404);
        const body = commentBody(req);
        if (!body) return res.sendStatus(400);
        const parent = req.body.parent_id;
        if (parent != null && comments.get(parent)?.pin_id !== pin.pin_id) return res.sendStatus(404);
        const now = new Date().toISOString();
        const item = {
            parent_id: parent, author_avatar_url: req.user.avatar_url || null,
            id: nextComment++, pin_id: pin.pin_id, body, created_at: now, updated_at: now,
            author_id: req.user.user_id, author_name: req.user.name, author_tag: req.user.user_tag,
        };
        comments.set(item.id, item);
        notify(pin.creator_id, req.user, 'pin_comment', pin.pin_id, item.id);
        res.status(201).json(item);
    });
    // Обновляет текст комментария от его автора.
    app.patch('/api/v1/social/comments/:id', write, (req, res) => {
        const item = comments.get(Number(req.params.id));
        if (!item || item.author_id !== req.user.user_id || !pins.has(item.pin_id)) return res.sendStatus(404);
        const body = commentBody(req);
        if (!body) return res.sendStatus(400);
        item.body = body;
        item.updated_at = new Date().toISOString();
        res.json(item);
    });
    // Удаляет комментарий с учётом роли и авторства.
    app.delete('/api/v1/social/comments/:id', write, (req, res) => {
        const item = comments.get(Number(req.params.id));
        if (!item || !pins.has(item.pin_id)) return res.sendStatus(404);
        if (!req.user.is_admin && item.author_id !== req.user.user_id) return res.sendStatus(404);
        comments.delete(item.id);
        res.sendStatus(204);
    });

    // Возвращает пин или доступную всем доску для публичной ссылки.
    function publicResource(type, id) {
        if (type === 'pin') return pins.get(id);
        const desk = desks.get(String(id));
        if (type === 'desk' && desk?.entry_status === 0) return desk;
    }

    const links = '/api/v1/social/shares';
    // Выпускает временную ссылку на доступную публикацию.
    app.post(links, write, (req, res) => {
        const { resource_type: type, resource_id: id, expires_in_hours: hours = 0 } = req.body || {};
        if (!['pin', 'desk'].includes(type) || !Number.isInteger(id) || id < 1 ||
            !Number.isInteger(hours) || hours < 0 || hours > 8760) return res.sendStatus(400);
        if (!publicResource(type, id)) return res.sendStatus(404);
        const token = randomBytes(32).toString('base64url');
        const share = {
            id: nextShare++, resource_type: type, resource_id: id, created_at: new Date().toISOString(),
            expires_at: hours ? new Date(Date.now() + hours * 3600000).toISOString() : undefined,
        };
        shares.set(token, { userId: req.user.user_id, share });
        res.status(201).json({ ...share, url: '/share/' + token });
    });
    // Перечисляет ссылки, созданные текущим пользователем.
    app.get(links, auth, (req, res) => {
        const mine = [...shares.values()].filter(/* Выбирает ссылки текущего пользователя. */ link => link.userId === req.user.user_id);
        sendPage(req, res, mine.reverse().map(/* Выдаёт публичные данные записей ссылок. */ link => link.share));
    });
    // Отзывает принадлежащую пользователю ссылку.
    app.delete(links + '/:id', write, (req, res) => {
        const link = [...shares.values()].find(/* Находит запись общей ссылки по идентификатору. */ item => item.share.id === Number(req.params.id));
        if (!link || link.userId !== req.user.user_id || link.share.revoked_at) return res.sendStatus(404);
        link.share.revoked_at = new Date().toISOString();
        res.sendStatus(204);
    });
    // Проверяет общую ссылку перед выдачей данных публикации.
    app.get(links + '/:token', (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const link = shares.get(req.params.token);
        const share = link?.share;
        if (!share || share.revoked_at || Date.parse(share.expires_at) <= Date.now()) return res.sendStatus(404);
        const resource = publicResource(share.resource_type, share.resource_id);
        const owner = usersById.get(resource?.creator_id);
        if (!owner || owner.deleted_at || usersById.get(link.userId)?.deleted_at) return res.sendStatus(404);
        res.json({
            share_id: share.id, resource_type: share.resource_type, resource_id: share.resource_id,
            title: resource.name, description: resource.description, image_url: resource.image_url || resource.avatar_img_url,
            owner_id: owner.user_id, owner_name: owner.name, owner_tag: owner.user_tag, created_at: share.created_at,
        });
    });

    return { notify, removeNotice };
}
