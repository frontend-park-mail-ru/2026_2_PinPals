// Следим за курсором и выданными пинами в ленте рекомендаций.
import { PAGE_SIZE } from '../api/pageSize';
import { fetchPins } from '../api/pins';
import type { Pin, PinCursor } from '../types/models';

/** Общая очередь для обеих колонок рекомендаций. */
export class RecommendationsFeed {
    private cursor: PinCursor | null = null;
    private queue: Pin[] = [];
    private pending: Promise<void> | null = null;
    private seen: Set<string>;
    private ended = false;
    private stopped = false;

    // Запоминает открытый пин, чтобы исключить его из рекомендаций.
    constructor(private readonly pinId: string) {
        this.seen = new Set([pinId]);
    }

    // Выдаёт до указанного числа пинов из общей очереди.
    async take(limit: number): Promise<Pin[]> {
        while (!this.queue.length && !this.ended && !this.stopped) {
            // Оба блока рекомендаций могут дождаться одной загрузки страницы.
            this.pending ??= this.load().finally(/* Освобождает состояние текущей загрузки после её завершения. */ () => { this.pending = null; });
            await this.pending;
        }
        return this.queue.splice(0, limit);
    }

    // Пополняет очередь новой страницей и отслеживает уже выданные пины.
    private async load(): Promise<void> {
        const page = await fetchPins(PAGE_SIZE, this.cursor);
        if (this.stopped) return;
        this.cursor = page.next_cursor ?? null;
        let pins = (page.pins || []).filter(/* Исключает уже показанные рекомендации. */ (pin) => !this.seen.has(String(pin.pin_id)));

        // По окончании выдачи начинаем новый цикл, исключая открытый пин.
        if (!pins.length && (page.pins?.length || this.seen.size > 1)) {
            const firstPage = await fetchPins(PAGE_SIZE);
            if (this.stopped) return;
            this.seen = new Set([this.pinId]);
            this.cursor = firstPage.next_cursor ?? null;
            pins = (firstPage.pins || []).filter(/* Исключает открытый пин из нового цикла. */ (pin) => !this.seen.has(String(pin.pin_id)));
        }

        if (!pins.length) this.ended = true;
        for (const pin of pins) this.seen.add(String(pin.pin_id));
        this.queue.push(...pins);
    }

    // Останавливает загрузку и освобождает очередь.
    destroy(): void {
        this.stopped = true;
        this.queue = [];
    }
}
