import { addPinToBoard } from '../api/boards';
import { PAGE_SIZE } from '../api/pageSize';
import { createPin, fetchPins } from '../api/pins';
import { getUserId } from './session';
import type { Pin, PinCursor } from '../types/models';

export async function loadUserPins(userId: string | number): Promise<Pin[]> {
    // Общий для mock и Go backend контракт: получаем пины через поиск и оставляем созданные пользователем
    const result: Pin[] = [];
    const seenCursors = new Set<string>();
    let cursor: PinCursor | null = null;

    for (let page = 0; page < Math.ceil(2000 / PAGE_SIZE); page += 1) {
        const data = await fetchPins(PAGE_SIZE, cursor);
        const pagePins = data.pins || [];
        result.push(...pagePins.filter((pin) => String(pin.creator_id) === String(userId)));

        const nextCursor = data.next_cursor ?? null;
        if (!nextCursor) break;
        const cursorKey = JSON.stringify(nextCursor);
        if (seenCursors.has(cursorKey)) break;
        seenCursors.add(cursorKey);
        cursor = nextCursor;
        if (pagePins.length === 0) break;
    }

    return result;
}

export async function loadMyPins(): Promise<Pin[]> {
    const userId = getUserId();
    if (!userId) throw new Error('Войдите в аккаунт, чтобы выбрать свои пины.');
    return loadUserPins(userId);
}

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
