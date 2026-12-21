// Отрисовка карточек досок и общих карточек с коллажем.
import './BoardCard.scss';
import template from './BoardCard.hbs';
import { formatCount } from '../../utils/formatCount';
import { resolveImageUrl } from '../../utils/images';
import type { Pin } from '../../types/models';

export interface BoardCardData {
    desk_id?: number | string;
    board_id?: number | string;
    id?: number | string;
    name?: string;
    title?: string;
    pins?: Array<Pick<Pin, 'image_url'>>;
    pins_count?: number;
    pinsCount?: number;
    preview_images?: string[];
    images?: string[];
    avatar_img_url?: string | null;
}

/** Карточка доски с коллажем из трёх изображений. */
export class BoardCard {
    id: number | string;
    title: string;
    pinsCount: number;
    pinsLabel: string;
    images: string[];
    needsPreview: boolean;
    /**
     * @param {Object} board - Объект доски, полученный от API.
     */
    // Готовит данные доски и адреса изображений для коллажа.
    constructor(board: BoardCardData) {
        this.id = board.desk_id ?? board.board_id ?? board.id ?? '';
        this.title = board.name || board.title || 'Без названия';


        const hasPinsCount = Array.isArray(board.pins)
            || board.pins_count != null
            || board.pinsCount != null;
        this.pinsCount = board.pins_count ?? board.pinsCount ?? board.pins?.length ?? 0;
        this.pinsLabel = hasPinsCount ? formatCount(this.pinsCount, ['пин', 'пина', 'пинов']) : '';

        let images = (board.preview_images || board.images || []).filter(Boolean);
        if (!images.length && Array.isArray(board.pins)) {
            images = board.pins.map(/* Извлекает изображения из данных пинов доски. */ (pin: Pick<Pin, 'image_url'>) => pin.image_url).filter(Boolean);
        }
        if (board.avatar_img_url) {
            images = [board.avatar_img_url, ...images.filter(/* Исключает повтор изображения обложки. */ url => url !== board.avatar_img_url)];
        }
        this.images = images.slice(0, 3);
        this.needsPreview = !this.images.length && !board.preview_images && !Array.isArray(board.pins) && board.pins_count !== 0;
    }

    /** @returns {HTMLElement} */
    // Отрисовывает карточку с текущим набором изображений.
    render(images = this.images): HTMLElement {
        return renderCollageCard({
            href: `/board/${encodeURIComponent(this.id)}`,
            title: this.title,
            pinsLabel: this.pinsLabel,
        }, images);
    }
}

// Создаёт карточку с коллажем для доски или профиля автора.
export function renderCollageCard(info: {
    href: string;
    title: string;
    pinsLabel?: string;
    author?: { avatar: string; tag: string };
}, images: string[]): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({
        ...info,
        isSingleImage: images.length === 1,
        firstImage: resolveImageUrl(images[0]),
        secondImage: resolveImageUrl(images[1]),
        thirdImage: resolveImageUrl(images[2]),
    });
    return wrapper.firstElementChild as HTMLElement;
}
