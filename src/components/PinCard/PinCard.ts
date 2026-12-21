// Карточка пина для ленты, поиска и досок.
import template from './PinCard.hbs';
import { resolveImageUrl } from '../../utils/images';
import type { Pin } from '../../types/models';

/**
 * Карточка одного пина в ленте.
 */
export class PinCard {
    pin: Pin;
    element: HTMLElement | null;
    /**
     * @param {Object} pin - Данные пина с бэкенда.
     * @param {string|number} pin.pin_id - ID пина.
     * @param {string} pin.image_url - URL изображения.
     * @param {string} [pin.name] - Название (идёт в alt).
     * @param {string} [pin.description] - Описание (идёт в title).
     */
    // Извлекает адрес, изображение и подпись из данных пина.
    constructor(pin: Pin) {
        this.pin = pin;
        /** @type {HTMLElement|null} */
        this.element = null;
    }

    /**
     * @returns {HTMLElement} Корневой DOM-элемент карточки.
     */
    // Создаёт DOM-элемент карточки из шаблона.
    render(): HTMLElement {
        const pinId = this.pin.pin_id;
        const html = template({
            url: pinId ? `/pin/${encodeURIComponent(pinId)}` : '/',
            imageUrl: resolveImageUrl(this.pin.image_url),
            alt: this.pin.name ?? '',
            title: this.pin.description ?? '',
        });

        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        this.element = wrapper.firstElementChild as HTMLElement;

        if (!pinId) {
            this.element.removeAttribute('href');
            this.element.setAttribute('aria-disabled', 'true');
        }

        return this.element;
    }
}
