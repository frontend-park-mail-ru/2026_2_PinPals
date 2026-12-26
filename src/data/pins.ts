// Собираем пины по страницам ленты и сохраняем новые пины на доски.
import { addPinToBoard } from '../api/boards';
import { PAGE_SIZE } from '../api/pageSize';
import { createPin, fetchPins } from '../api/pins';
import { getUserId } from './session';
import type { Pin, PinCursor } from '../types/models';

// Выдаёт страницы пинов по очереди, пока API возвращает новые курсоры.
export async function* pinPages(signal?: AbortSignal, maxPages = Math.ceil(2000 / PAGE_SIZE)): AsyncGenerator<Pin[]> {
    // Запоминаем полученные курсоры, чтобы остановиться, если сервер вернёт тот же курсор повторно.
    const seenCursors = new Set<string>();
    let cursor: PinCursor | null = null;

    for (let page = 0; page < maxPages && !signal?.aborted; page += 1) {
        const data = await fetchPins(PAGE_SIZE, cursor, signal);
        const pagePins = data.pins || [];
        yield pagePins;

        const nextCursor = data.next_cursor ?? null;
        if (!nextCursor) break;
        const cursorKey = JSON.stringify(nextCursor);
        if (seenCursors.has(cursorKey)) break;
        seenCursors.add(cursorKey);
        cursor = nextCursor;
        if (pagePins.length === 0) break;
    }

}

// Выбираем пины автора из общей выдачи по идентификатору создателя.
export async function loadUserPins(userId: string | number, signal?: AbortSignal, maxPages?: number): Promise<Pin[]> {
    const result: Pin[] = [];
    for await (const page of pinPages(signal, maxPages)) {
        result.push(...page.filter(/* Выбирает публикации нужного автора. */ (pin) => String(pin.creator_id) === String(userId)));
    }
    return result;
}

// Собирает пины вошедшего пользователя.
export async function loadMyPins(signal?: AbortSignal, maxPages?: number): Promise<Pin[]> {
    const userId = getUserId();
    if (!userId) throw new Error('Войдите в аккаунт, чтобы выбрать свои пины');
    return loadUserPins(userId, signal, maxPages);
}

// Создаёт пин и при наличии доски пытается добавить его на неё.
export async function createPinInBoard(draft: Parameters<typeof createPin>[0], boardId: string | null) {
    const pin = await createPin(draft);
    const pinId = pin?.pin_id ?? pin?.pin?.pin_id;
    if (!boardId || !pinId) return { pinId, savedToBoard: false };

    try {
        await addPinToBoard(boardId, pinId);
        return { pinId, savedToBoard: true };
    } catch {
        // Пин уже создан и доступен на своей странице.
        return { pinId, savedToBoard: false };
    }
}
