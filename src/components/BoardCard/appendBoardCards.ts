// Добавление списка досок и обновление их превью после загрузки.
import { fetchBoardPreview } from '../../api/boards';
import { BoardCard } from './BoardCard';
import type { BoardCardData } from './BoardCard';

/** Добавляет карточки сразу и подгружает недостающие изображения отдельно. */
export function appendBoardCards(container: HTMLElement, boards: BoardCardData[]): void {
    const fragment = document.createDocumentFragment();
    for (const board of boards) {
        const card = new BoardCard(board);
        const element = card.render();
        fragment.append(element);
        if (!card.id || !card.needsPreview) continue;
        // Сохраняет карточку с заглушкой при ошибке запроса превью.
        // Подставляет изображения доски в уже добавленную карточку.
        fetchBoardPreview(card.id).then((pins) => {
            if (!element.isConnected) return;
            const images = pins.map(/* Собирает адреса картинок для коллажа. */ (pin) => pin.image_url).filter(Boolean).slice(0, 3);
            element.replaceWith(card.render(images));
        }).catch(() => {
            // Оставляем заглушку, если превью недоступно.
        });
    }
    container.append(fragment);
}
