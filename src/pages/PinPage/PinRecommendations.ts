// Подгрузка и распределение рекомендаций рядом с пином и под ним.
import { PAGE_SIZE } from '../../api/pageSize';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { RecommendationsFeed } from '../../data/recommendations';
import type { DomRoot } from '../../types/dom';

export class PinRecommendations {
    private columns = new PinColumns();
    private observers: IntersectionObserver[] = [];
    private stopped = false;
    private feed: RecommendationsFeed;

    // Создаёт общую очередь рекомендаций для открытого пина.
    constructor(private readonly element: DomRoot, pinId: string) {
        this.feed = new RecommendationsFeed(pinId);
    }

    // Наполняет блоки рекомендаций и подключает подгрузку при прокрутке.
    async start(): Promise<void> {
        const sideBox = this.element.querySelector('#pinSideRecommendations');
        const bottomBox = this.element.querySelector('#pinBottomRecommendations');
        const sideSentinel = this.element.querySelector('#pinSideRecommendationsSentinel');
        const bottomSentinel = this.element.querySelector('#pinBottomRecommendationsSentinel');
        if (!sideBox || !bottomBox || !sideSentinel || !bottomSentinel) return;

        sideSentinel.dataset.loadMore = '';
        bottomSentinel.dataset.loadMore = '';
        sideBox.append(sideSentinel);
        bottomBox.append(bottomSentinel);

        // Сначала наполняем обе колонки, чтобы лента была видна без прокрутки.
        await this.appendBatch(sideBox);
        await this.appendBatch(bottomBox);
        if (!('IntersectionObserver' in window) || this.stopped) return;

        this.observe(sideBox, sideSentinel);
        this.observe(bottomBox, bottomSentinel);
    }

    // Добавляет в указанный блок до одной страницы рекомендаций.
    private async appendBatch(container: HTMLElement): Promise<boolean> {
        let remaining = PAGE_SIZE;
        try {
            while (remaining > 0 && !this.stopped && container.isConnected) {
                const pins = await this.feed.take(remaining);
                if (this.stopped || !container.isConnected || !pins.length) return false;
                this.columns.append(container, pins);
                remaining -= pins.length;
            }
            return !this.stopped;
        } catch (error: unknown) {
            console.warn('Не удалось загрузить рекомендации', error);
            return true;
        }
    }

    // Подгружаем следующую порцию, когда маркер приближается к видимой области.
    private observe(container: HTMLElement, sentinel: Element): void {
        let loading = false;
        const observer = new IntersectionObserver(/* Следит за маркером и догружает порцию рекомендаций. */ async (entries) => {
            if (this.stopped || !sentinel.isConnected) {
                observer.disconnect();
                return;
            }
            if (loading || !entries.some(/* Проверяет приближение маркера рекомендаций к экрану. */ (entry) => entry.isIntersecting)) return;
            loading = true;
            const hasPins = await this.appendBatch(container);
            loading = false;
            if (!this.stopped && sentinel.isConnected && hasPins) {
                observer.unobserve(sentinel);
                observer.observe(sentinel);
            }
        }, { rootMargin: '800px 0px' });
        this.observers.push(observer);
        observer.observe(sentinel);
    }

    // Останавливает наблюдение и очищает очередь рекомендаций.
    destroy(): void {
        this.stopped = true;
        this.feed.destroy();
        this.columns.disconnect();
        this.observers.forEach(/* Отключает наблюдатель каждого блока рекомендаций. */ (observer) => observer.disconnect());
    }
}
