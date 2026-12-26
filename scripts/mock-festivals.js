// Локальные фестивали для dev-сервера. Изменения хранятся в памяти процесса.
const DAY = 86_400_000;
const MAX_ENTRIES = 5;

function error(res, status, message) {
    return res.status(status).json({ error: message });
}

function sendPage(req, res, key, rows) {
    const limit = Number(req.query.limit ?? 25);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
        return error(res, 400, 'Некорректные параметры страницы');
    }
    return res.json({ [key]: rows.slice(offset, offset + limit) });
}

export function registerFestivals(app, {
    pins, usersById, likedPins, festivalDemoPins, getRequestUser, requireAuth, requireActiveUser, requireCsrf, assetUrl, validId,
}) {
    const base = '/api/v1/festivals';
    const item = base + '/:id';
    const admin = '/api/v1/admin/festivals';
    const auth = [requireAuth, requireActiveUser];
    const write = [...auth, requireCsrf];
    const festivals = new Map();
    const now = Date.now();
    let nextId = 1;

    function addFestival(name, description, start, end) {
        const festival = { id: nextId++, name, description, created_at: new Date(start).toISOString(),
            ends_at: new Date(end).toISOString(), closed_at: null, closed: false };
        const record = { festival, entries: new Map(), snapshot: null, results: [] };
        festivals.set(festival.id, record);
        return record;
    }

    function work(entry) {
        const pin = pins.get(entry.pinId);
        if (!pin) return null;
        const author = usersById.get(pin.creator_id);
        return {
            pin_id: entry.pinId, author_id: pin.creator_id, name: pin.name, image_url: assetUrl(pin.image_url),
            published_at: entry.submittedAt, likes: likedPins.get(String(entry.pinId))?.size ?? 0, votes: entry.voters.size,
            author: author?.name || 'Автор пина', avatar_url: assetUrl(author?.avatar_url) || '',
        };
    }

    function works(record) {
        return record.snapshot ?? [...record.entries.values()].map(work).filter(Boolean);
    }

    function rankWorks(rows) {
        const byAuthor = new Map();
        const byDate = (a, b) => a.published_at.localeCompare(b.published_at) || a.pin_id - b.pin_id;
        for (const pin of rows) {
            const rank = byAuthor.get(pin.author_id) ?? {
                author_id: pin.author_id, author: pin.author, avatar_url: pin.avatar_url,
                votes: 0, best_pin: pin, firstPin: pin,
            };
            rank.votes += pin.votes;
            if (pin.votes > rank.best_pin.votes || (pin.votes === rank.best_pin.votes && byDate(pin, rank.best_pin) < 0)) {
                rank.best_pin = pin;
            }
            if (byDate(pin, rank.firstPin) < 0) rank.firstPin = pin;
            byAuthor.set(pin.author_id, rank);
        }
        return [...byAuthor.values()]
            .sort((a, b) => b.votes - a.votes || a.firstPin.published_at.localeCompare(b.firstPin.published_at) || a.best_pin.pin_id - b.best_pin.pin_id)
            .map(({ author_id, author, avatar_url, votes, best_pin }, index) => ({
                place: index + 1, author_id, author, avatar_url, votes, best_pin, reward: 0,
            }));
    }

    function close(record, closedAt) {
        record.snapshot = works(record);
        record.results = rankWorks(record.snapshot).map(rank => ({ ...rank, reward: Math.max(26 - rank.place, 0) }));
        record.festival.closed = true;
        record.festival.closed_at = closedAt;
    }

    function settle() {
        for (const record of festivals.values()) {
            if (!record.festival.closed && Date.parse(record.festival.ends_at) <= Date.now()) {
                close(record, record.festival.ends_at);
            }
        }
    }

    function totals(userId, until) {
        let coins = 0;
        let wins = 0;
        for (const record of festivals.values()) {
            if (!record.festival.closed || (until && record.festival.closed_at > until)) continue;
            const result = record.results.find(rank => rank.author_id === userId);
            if (result) {
                coins += result.reward;
                if (result.place === 1) wins += 1;
            }
        }
        return { coins, wins };
    }

    function withViewer(pin, record, userId) {
        return { ...pin, voted: record.entries.get(pin.pin_id).voters.has(userId) };
    }

    function leaderboard(record, userId) {
        const rows = record.festival.closed ? record.results : rankWorks(works(record));
        return rows.map(rank => ({
            ...rank, wins: totals(rank.author_id, record.festival.closed_at).wins,
            best_pin: pins.has(rank.best_pin.pin_id) ? withViewer(rank.best_pin, record, userId) : null,
        }));
    }

    function participation(record, user) {
        if (!user) return null;
        const used = [...record.entries.values()].filter(entry => entry.authorId === user.user_id).length;
        const result = record.results.find(rank => rank.author_id === user.user_id);
        const remaining = record.festival.closed ? 0 : MAX_ENTRIES - used;
        // В локальном превью можно отправить работу сразу после регистрации.
        return {
            remaining, eligible_at: user.created_at, can_submit: remaining > 0,
            status: result?.place === 1 ? 'won' : used ? 'participated' : 'none',
            place: result?.place ?? 0, reward: result?.reward ?? 0,
        };
    }

    function seed(name, description, start, end, entries) {
        const record = addFestival(name, description, now + start * DAY, now + end * DAY);
        const authorIds = [...new Set(festivalDemoPins.map(id => pins.get(id).creator_id))];
        for (const [index, [pinId, votes]] of entries.entries()) {
            const authorId = pins.get(pinId).creator_id;
            const eligibleVoters = authorIds.filter(id => id !== authorId);
            const offset = index % eligibleVoters.length;
            const voters = [...eligibleVoters.slice(offset), ...eligibleVoters.slice(0, offset)].slice(0, votes);
            record.entries.set(pinId, {
                pinId, authorId, submittedAt: new Date(now + start * DAY + (index + 1) * 3_600_000).toISOString(),
                voters: new Set(voters),
            });
            const likeKey = String(pinId);
            if (!likedPins.has(likeKey)) {
                likedPins.set(likeKey, new Set(authorIds.filter(id => id !== authorId).slice(0, 1 + index % 4)));
            }
        }
    }

    const [flowers, mountains, trail, forest, travel, waterfall, sea, lake, sunrise, sunset] = festivalDemoPins;
    seed('Вечерний свет', 'Город, природа и люди в последних лучах солнца.', -49, -42,
        [[sunset, 4], [forest, 2], [sea, 3], [flowers, 1]]);
    seed('Детали лета', 'Тёплые кадры, которые хочется сохранить.', -27, -20,
        [[flowers, 4], [mountains, 3], [waterfall, 4], [lake, 2], [sunrise, 1]]);
    seed('Места, куда хочется вернуться', 'Покажите место, которое хочется увидеть снова. Это может быть тропа у дома, берег моря или город, в котором осталась часть вашего лета.', -3, 10,
        [[mountains, 3], [flowers, 1], [trail, 2], [forest, 1], [travel, 4], [waterfall, 2], [sea, 3], [lake, 2], [sunrise, 3], [sunset, 1]]);

    function withFestival(handler) {
        return (req, res) => {
            settle();
            const id = validId(req.params.id);
            if (!id) return error(res, 400, 'Некорректный ID фестиваля');
            const record = festivals.get(id);
            if (!record) return error(res, 404, 'Фестиваль не найден');
            return handler(req, res, record);
        };
    }

    function requireAdmin(req, res, next) {
        if (!req.user.is_admin) return error(res, 403, 'Недостаточно прав');
        return next();
    }

    app.get(base, (req, res) => {
        settle();
        const status = req.query.status ?? '';
        if (!['', 'open', 'closed'].includes(status)) return error(res, 400, 'Некорректный статус фестиваля');
        const rows = [...festivals.values()].reverse().map(record => record.festival)
            .filter(festival => !status || festival.closed === (status === 'closed'));
        return sendPage(req, res, 'festivals', rows);
    });

    app.get(base + '/me', auth, (req, res) => {
        settle();
        res.json({ is_admin: Boolean(req.user.is_admin), ...totals(req.user.user_id) });
    });

    app.get(item, withFestival((req, res, record) => {
        const user = getRequestUser(req);
        res.json({
            festival: record.festival, participation: participation(record, user),
            leaderboard: record.festival.closed ? leaderboard(record, user?.user_id).slice(0, 25) : [],
            notice: record.festival.closed ? 'Фестиваль завершён. Итоги подведены.' : '',
        });
    }));

    app.get(item + '/remaining', auth, withFestival((req, res, record) => res.json(participation(record, req.user))));
    app.get(item + '/leaderboard', withFestival((req, res, record) =>
        sendPage(req, res, 'leaderboard', leaderboard(record, getRequestUser(req)?.user_id))));

    app.get(item + '/pins', withFestival((req, res, record) => {
        const sort = req.query.sort ?? 'date';
        if (!['', 'date', 'oldest', 'likes', 'votes'].includes(sort)) return error(res, 400, 'Некорректная сортировка работ');
        const rows = works(record).filter(pin => pins.has(pin.pin_id));
        rows.sort((a, b) => {
            const newest = b.published_at.localeCompare(a.published_at) || b.pin_id - a.pin_id;
            if (sort === 'oldest') return -newest;
            if (sort === 'likes' || sort === 'votes') return b[sort] - a[sort] || newest;
            return newest;
        });
        const userId = getRequestUser(req)?.user_id;
        return sendPage(req, res, 'pins', rows.map(pin => withViewer(pin, record, userId)));
    }));

    app.get('/api/v1/pins/:pinID/festivals', (req, res) => {
        settle();
        const pinId = validId(req.params.pinID);
        const filterId = req.query.festival_id === undefined ? null : validId(req.query.festival_id);
        if (!pinId || (req.query.festival_id !== undefined && !filterId)) return error(res, 400, 'Некорректный ID');
        if (!pins.has(pinId)) return error(res, 404, 'Пин не найден');
        const active = [];
        const closed = [];
        const viewer = getRequestUser(req);
        for (const { festival, entries } of [...festivals.values()].reverse()) {
            if ((!filterId || festival.id === filterId) && entries.has(pinId)) {
                (festival.closed ? closed : active).push(festival.id);
            }
        }
        const withdrawable = viewer?.user_id === pins.get(pinId).creator_id ? active : [];
        return res.json({ participating: Boolean(active.length || closed.length), active_ids: active, closed_ids: closed, withdrawable_ids: withdrawable });
    });

    app.delete(item + '/pins/:pinID', write, withFestival((req, res, record) => {
        if (record.festival.closed) return error(res, 409, 'Фестиваль завершён');
        const pinId = validId(req.params.pinID);
        const entry = record.entries.get(pinId);
        if (!entry) return error(res, 404, 'Работа не найдена');
        if (entry.authorId !== req.user.user_id) return error(res, 403, 'Убрать работу может её автор');
        record.entries.delete(pinId);
        return res.status(204).end();
    }));

    app.post(item + '/pins', write, withFestival((req, res, record) => {
        if (record.festival.closed) return error(res, 409, 'Фестиваль завершён');
        const pinId = validId(req.body?.pin_id);
        const pin = pins.get(pinId);
        if (!pinId) return error(res, 400, 'Укажите pin_id');
        if (pin?.creator_id !== req.user.user_id) return error(res, 404, 'Пин не найден');
        const quota = participation(record, req.user);
        if (!quota.remaining) return error(res, 409, 'Можно отправить не больше пяти пинов');
        if (record.entries.has(pinId)) return error(res, 409, 'Пин уже участвует');
        record.entries.set(pinId, { pinId, authorId: req.user.user_id, submittedAt: new Date().toISOString(), voters: new Set() });
        return res.status(201).json(participation(record, req.user));
    }));

    const vote = withFestival((req, res, record) => {
        if (record.festival.closed) return error(res, 409, 'Фестиваль завершён');
        const pinId = validId(req.params.pinID);
        if (!pinId) return error(res, 400, 'Некорректный ID пина');
        const entry = record.entries.get(pinId);
        if (!entry || !pins.has(pinId)) return error(res, 404, 'Работа не найдена');
        const userId = req.user.user_id;
        if (entry.authorId === userId) return error(res, 403, 'Нельзя голосовать за свой пин');
        if (req.method === 'PUT') entry.voters.add(userId);
        else entry.voters.delete(userId);
        return res.status(204).end();
    });
    app.put(item + '/pins/:pinID/vote', write, vote);
    app.delete(item + '/pins/:pinID/vote', write, vote);

    app.post(admin, write, requireAdmin, (req, res) => {
        settle();
        if ([...festivals.values()].some(({ festival }) => !festival.closed)) {
            return error(res, 409, 'Активный фестиваль уже идёт');
        }
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const description = req.body?.description ?? '';
        const end = Date.parse(req.body?.ends_at);
        const start = Date.now();
        if (!name || [...name].length > 120 || typeof description !== 'string' || [...description].length > 2000 || !(end > start)) {
            return error(res, 400, 'Проверьте название, описание и дату окончания');
        }
        return res.status(201).json(addFestival(name, description, start, end).festival);
    });

    app.post(admin + '/:id/close', write, requireAdmin, withFestival((req, res, record) => {
        if (!record.festival.closed) close(record, new Date().toISOString());
        return res.json(record.festival);
    }));
}
