// Подстраиваем высоту карточек в сетке под размеры изображений.
import { renderPinBatches } from '../../utils/renderPinBatches';
import './pinColumns.scss';
import { PinCard } from './PinCard';
import type { Pin } from '../../types/models';

const rowHeight = 8;

export class PinColumns {
    private pendingRows = new Map<HTMLElement, string>();
    private layoutFrame: number | null = null;
    private observer = new ResizeObserver(/* Пересчитывает число строк карточек после изменения их высоты. */ entries => {
        for (const { target, contentRect } of entries) {
            if (!contentRect.width) continue;
            const card = target as HTMLElement;
            // Переводим высоту карточки с отступом в число строк CSS Grid.
            const rows = Math.ceil((contentRect.height + rowHeight) / rowHeight);
            const span = `span ${rows}`;
            if (card.style.gridRowEnd !== span) this.pendingRows.set(card, span);
        }
        if (!this.pendingRows.size || this.layoutFrame !== null) return;

        // Изменение сетки может снова изменить размеры карточек.
        this.layoutFrame = requestAnimationFrame(/* Применяет накопленные размеры карточек в следующем кадре. */ () => {
            this.layoutFrame = null;
            for (const [card, span] of this.pendingRows) card.style.gridRowEnd = span;
            this.pendingRows.clear();
        });
    });

    // Добавляет карточки в сетку и начинает следить за изменением их размеров.
    append<T extends Pick<Pin, 'pin_id' | 'image_url' | 'name'>>(grid: HTMLElement, pins: T[], renderCard: (pin: T) => HTMLElement = pin => new PinCard(pin).render()) {
        grid.classList.add('pin-columns');
        grid.style.setProperty('--pin-row-height', rowHeight + 'px');
        // Создаёт карточку и подключает измерение её размеров.
        renderPinBatches(grid, pins, pin => {
            const card = renderCard(pin);
            this.observer.observe(card);
            return card;
        });
    }

    // Останавливает наблюдение и отменяет отложенные изменения сетки.
    disconnect() {
        this.observer.disconnect();
        if (this.layoutFrame !== null) cancelAnimationFrame(this.layoutFrame);
        this.layoutFrame = null;
        this.pendingRows.clear();
    }
}
