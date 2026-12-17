import { renderPinBatches } from '../../utils/renderPinBatches';
import './pinColumns.scss';
import { PinCard } from './PinCard';
import type { Pin } from '../../types/models';

const rowHeight = 8;

export class PinColumns {
    private pendingRows = new Map<HTMLElement, string>();
    private layoutFrame: number | null = null;
    private observer = new ResizeObserver(entries => {
        for (const { target, contentRect } of entries) {
            if (!contentRect.width) continue;
            const card = target as HTMLElement;
            const rows = Math.ceil((contentRect.height + rowHeight) / rowHeight);
            const span = `span ${rows}`;
            if (card.style.gridRowEnd !== span) this.pendingRows.set(card, span);
        }
        if (!this.pendingRows.size || this.layoutFrame !== null) return;

        // Изменение сетки может снова изменить размеры карточек.
        this.layoutFrame = requestAnimationFrame(() => {
            this.layoutFrame = null;
            for (const [card, span] of this.pendingRows) card.style.gridRowEnd = span;
            this.pendingRows.clear();
        });
    });

    append(grid: HTMLElement, pins: Pin[], renderCard = (pin: Pin) => new PinCard(pin).render()) {
        grid.classList.add('pin-columns');
        grid.style.setProperty('--pin-row-height', rowHeight + 'px');
        renderPinBatches(grid, pins, pin => {
            const card = renderCard(pin);
            this.observer.observe(card);
            return card;
        });
    }

    disconnect() {
        this.observer.disconnect();
        if (this.layoutFrame !== null) cancelAnimationFrame(this.layoutFrame);
        this.layoutFrame = null;
        this.pendingRows.clear();
    }
}
