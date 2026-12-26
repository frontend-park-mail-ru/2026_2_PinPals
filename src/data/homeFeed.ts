import { fetchPinLikesStatistics, fetchPins } from '../api/pins';
import { PAGE_SIZE } from '../api/pageSize';
import type { Pin, PinCursor } from '../types/models';
import { pinPages } from './pins';
import { isApiError } from '../utils/errors';

export type HomeSort = 'newest' | 'oldest' | 'popular';

export class HomeFeed {
    private cursor: PinCursor | null = null;
    private sortedPins: Pin[] | null = null;
    private offset = 0;
    hasMore = true;

    constructor(private sort: HomeSort, private signal: AbortSignal) {}

    async next(): Promise<Pin[]> {
        if (!this.hasMore) return [];
        try {
            if (this.sort === 'newest') {
                const page = await fetchPins(PAGE_SIZE, this.cursor, this.signal);
                const pins = page.pins ?? [];
                const next = page.next_cursor ?? null;
                this.hasMore = pins.length > 0 || this.cursor !== null;
                this.cursor = pins.length && JSON.stringify(next) !== JSON.stringify(this.cursor) ? next : null;
                return pins;
            }

            if (!this.sortedPins) {
                const allPins: Pin[] = [];
                for await (const page of pinPages(this.signal, Infinity)) allPins.push(...page);
                this.sortedPins = this.sort === 'oldest' ? allPins.reverse() : await this.sortByPopularity(allPins);
            }
            const pins = this.sortedPins.slice(this.offset, this.offset + PAGE_SIZE);
            this.offset += pins.length;
            this.hasMore = this.sortedPins.length > 0;
            if (this.offset >= this.sortedPins.length) this.offset = 0;
            return pins;
        } catch (error: unknown) {
            this.hasMore = false;
            throw error;
        }
    }

    private async sortByPopularity(pins: Pin[]): Promise<Pin[]> {
        const ranked: { pin: Pin; likes: number }[] = [];
        const batchSize = 8;
        for (let index = 0; index < pins.length && !this.signal.aborted; index += batchSize) {
            const batch = await Promise.all(pins.slice(index, index + batchSize).map(async pin => {
                try {
                    const { likes_count } = await fetchPinLikesStatistics(pin.pin_id, this.signal);
                    return { pin, likes: likes_count };
                } catch (error: unknown) {
                    if (isApiError(error) && error.status === 404) return null;
                    throw error;
                }
            }));
            ranked.push(...batch.filter(Boolean));
        }
        return ranked.sort((a, b) => b.likes - a.likes).map(({ pin }) => pin);
    }
}
