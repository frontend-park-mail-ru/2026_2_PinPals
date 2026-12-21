// Собираем очередную порцию карточек перед вставкой в галерею.
import { PAGE_SIZE } from '../api/pageSize';
import type { Pin } from '../types/models';

// Вставляет большой список пинов порциями, распределяя работу по кадрам.
export function renderPinBatches(grid: HTMLElement, pins: Pin[], renderCard: (pin: Pin) => HTMLElement) {
    let offset = 0;
    // Рисует очередную порцию карточек и при необходимости планирует следующую.
    function appendBatch() {
        const cards = pins.slice(offset, offset + PAGE_SIZE).map(renderCard);
        grid.append(...cards);
        offset += cards.length;
        if (offset < pins.length) {
            // Следующую порцию вставляем в новом кадре.
            // Вставляет новые карточки, пока прежняя галерея ещё открыта.
            requestAnimationFrame(() => {
                // Сетку могли очистить или заменить между порциями.
                if (grid.isConnected && cards[0].parentElement === grid) appendBatch();
            });
        }
    }
    appendBatch();
}
