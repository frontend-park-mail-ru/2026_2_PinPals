import { fetchPins } from '../api/pins';
import type { Pin, PinCursor } from '../types/models';

export class HomeFeed {
    private cursor: PinCursor | null = null;
    hasMore = true;

    async next(): Promise<Pin[]> {
        if (!this.hasMore) return [];
        try {
            const page = await fetchPins(undefined, this.cursor);
            const pins = page.pins || [];
            // Пустая первая страница завершает загрузку. Последующие циклы начинаем заново.
            if (!pins.length && this.cursor === null) this.hasMore = false;
            this.cursor = pins.length ? page.next_cursor ?? null : null;
            return pins;
        } catch (error: unknown) {
            this.hasMore = false;
            throw error;
        }
    }
}
