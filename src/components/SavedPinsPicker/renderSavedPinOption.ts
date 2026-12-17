import type { Pin } from '../../types/models';
import { resolveImageUrl } from '../../utils/images';

export function renderSavedPinOption(pin: Pin, isSelected: boolean): HTMLButtonElement {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'saved-pin-option';
    card.dataset.pinId = String(pin.pin_id);
    card.classList.toggle('is-selected', isSelected);
    card.setAttribute('aria-pressed', String(isSelected));
    card.setAttribute('aria-label', pin.name || `Пин ${pin.pin_id}`);

    const image = document.createElement('img');
    image.src = resolveImageUrl(pin.image_url);
    image.alt = pin.name || 'Сохранённый пин';
    image.loading = 'lazy';
    image.onerror = () => {
        image.alt = 'Не удалось загрузить изображение';
        card.classList.add('has-image-error');
    };

    const check = document.createElement('span');
    check.className = 'saved-pin-check';
    check.setAttribute('aria-hidden', 'true');
    card.append(image, check);
    return card;
}
