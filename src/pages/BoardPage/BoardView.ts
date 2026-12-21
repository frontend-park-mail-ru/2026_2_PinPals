// Вывод данных доски и её пинов в разметку.
import { createLink } from '../../components/createLink';
import { PinCard } from '../../components/PinCard/PinCard';
import { PinColumns } from '../../components/PinCard/pinColumns';
import type { Desk, Pin } from '../../types/models';
import type { DomRoot } from '../../types/dom';
import { formatCount } from '../../utils/formatCount';

const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// Подбирает подпись для настройки видимости доски.
function getVisibilityLabel(entryStatus: Desk['entry_status']): string {
    const labels: Record<Desk['entry_status'], string> = {
        0: 'Публичный для всех',
        1: 'Для подписчиков',
        2: 'Приватный',
    };
    return labels[entryStatus] ?? labels[0];
}

export class BoardView {
    private pinColumns = new PinColumns();

    // Получает корневой элемент, в который выводятся данные доски.
    constructor(private readonly element: DomRoot) {}

    // Заполняет заголовок и настройки доски и показывает её пины.
    renderBoard(board: Desk & { pins: Pin[] }, isOwner: boolean): void {
        const { pins } = board;
        this.element.querySelector('#boardTitle').textContent = board.name || 'Без названия';
        this.element.querySelector('#boardVisibility').textContent = getVisibilityLabel(board.entry_status);
        this.element.querySelector('#boardPinsCount').textContent = formatCount(pins.length || board.pins_count || 0, ['пин', 'пина', 'пинов']);
        this.element.querySelector('#boardDescription').textContent = board.description || '';

        this.element.querySelector('#boardShare').hidden = board.entry_status !== 0;
        this.element.querySelector('#boardDelete').hidden = !isOwner;
        this.element.querySelector('#boardAddPins').hidden = !isOwner;
        this.element.querySelector('#boardEdit').hidden = !isOwner;

        this.renderPins(pins, isOwner);
        if (!pins.length && isOwner) {
            this.element.querySelector('#boardMessage').append(createLink('pin', board.desk_id));
        }
    }

    // Перестраивает галерею с действиями удаления для владельца.
    private renderPins(pins: Pin[], isOwner: boolean): void {
        const grid = this.element.querySelector('#boardPinsGrid');
        grid.replaceChildren();

        this.pinColumns.disconnect();
        // Добавляет карточке кнопку удаления при просмотре доски владельцем.
        this.pinColumns.append(grid, pins, pin => {
            const card = new PinCard(pin).render();
            // Кнопка удаления пина с доски — только для владельца
            if (isOwner) {
                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'board-pin-remove';
                removeBtn.dataset.pinId = String(pin.pin_id);
                removeBtn.setAttribute('aria-label', 'Убрать пин с доски');
                removeBtn.innerHTML = CLOSE_ICON;
                card.append(removeBtn);
            }

            return card;
        });

        this.showMessage(pins.length ? '' : isOwner ? 'Добавьте первую идею на доску' : 'На этой доске пока нет пинов');
    }


    // Показывает или скрывает сообщение о состоянии доски.
    showMessage(message: string): void {
        const messageElement = this.element?.querySelector('#boardMessage');
        if (!messageElement) return;
        messageElement.textContent = message;
        messageElement.hidden = !message;
    }

    // Останавливает пересчёт размеров карточек при уходе со страницы.
    destroy(): void {
        this.pinColumns.disconnect();
    }
}
