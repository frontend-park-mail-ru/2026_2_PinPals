import { fetchPinById, fetchPinLikesStatistics } from '../api/pins';
import type { Pin } from '../types/models';
import { isApiError } from '../utils/errors';
import { pinPages } from './pins';

const HISTORY_LIMIT = 200;
const BATCH_SIZE = 8;

function historyKey(userId: string) {
    return `pin-view-history:${userId}`;
}

function readHistory(userId: string): string[] {
    try {
        const ids: unknown = JSON.parse(localStorage.getItem(historyKey(userId)) ?? '[]');
        return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && /^\d+$/.test(id)).slice(0, HISTORY_LIMIT) : [];
    } catch {
        return [];
    }
}

export function rememberViewedPin(userId: string, pinId: Pin['pin_id']): void {
    try {
        const id = String(pinId);
        const history = readHistory(userId).filter(previous => previous !== id);
        localStorage.setItem(historyKey(userId), JSON.stringify([id, ...history].slice(0, HISTORY_LIMIT)));
    } catch {
        // Просмотр пина остаётся доступен, когда браузер отключил хранилище.
    }
}

export async function* viewedPinPages(userId: string, signal: AbortSignal): AsyncGenerator<Pin[]> {
    const ids = readHistory(userId);
    for (let offset = 0; offset < ids.length && !signal.aborted; offset += BATCH_SIZE) {
        const pins = await Promise.all(ids.slice(offset, offset + BATCH_SIZE).map(async id => {
            try {
                return await fetchPinById(id, signal);
            } catch (error: unknown) {
                if (isApiError(error) && [403, 404, 410].includes(error.status)) return null;
                throw error;
            }
        }));
        yield pins.filter(Boolean);
    }
}

export async function* likedPinPages(signal: AbortSignal): AsyncGenerator<Pin[]> {
    for await (const pins of pinPages(signal, Infinity)) {
        for (let offset = 0; offset < pins.length && !signal.aborted; offset += BATCH_SIZE) {
            const liked = await Promise.all(pins.slice(offset, offset + BATCH_SIZE).map(async pin => {
                try {
                    const stats = await fetchPinLikesStatistics(pin.pin_id, signal);
                    return (stats.liked_by_me ?? stats.is_liked) ? pin : null;
                } catch (error: unknown) {
                    if (isApiError(error) && error.status === 404) return null;
                    throw error;
                }
            }));
            yield liked.filter(Boolean);
        }
    }
}
