// Форма создания доски с начальным набором пинов.

import './CreateBoardPage.scss';
import { Header } from '../../components/Header/Header';
import { createBoardWithPins } from '../../data/boards';
import { fetchPinById } from '../../api/pins';
import { loadMyPins } from '../../data/pins';
import { resolveImageUrl } from '../../utils/images';
import { SavedPinsPicker } from '../../components/SavedPinsPicker/SavedPinsPicker';
import template from './CreateBoardPage.hbs';
import type { Pin } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';

/**
 * Страница создания доски с возможностью выбора своих пинов.
 */
export class CreateBoardPage {
    router?: Router;
    element: DomRoot | null;
    header: Header | null;
    selectedPinIds: Set<string>;
    initialPinId: string | null;
    initialPin: Pin | null;
    selectedPins: Pin[];
    savedPinsPicker: SavedPinsPicker | null;
    isDestroyed: boolean;
    /**
     * @param {Object} [options]
     * @param {import('../../routes').Router} [options.router]
     */
    // Настраивает форму создания с учётом пина, переданного при переходе.
    constructor({ router, pinId }: { router?: Router; pinId?: string | null } = {}) {
        this.router = router;
        this.element = null;
        this.header = null;
        this.initialPinId = pinId && /^[1-9]\d*$/.test(pinId) ? pinId : null;
        this.initialPin = null;
        this.selectedPins = [];
        this.selectedPinIds = new Set(this.initialPinId ? [this.initialPinId] : []);
        this.savedPinsPicker = null;
        this.isDestroyed = false;
    }

    /**
     * Отрисовывает страницу и инициализирует компоненты.
     * @returns {HTMLElement}
     */
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as DomRoot;

        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        this.savedPinsPicker = new SavedPinsPicker({
            loadPins: loadMyPins,
            preserveSelectionAfterConfirm: true,
            // Исключает из окна выбора пин, с которого открыли форму.
            excludePinIds: () => this.initialPinId ? [this.initialPinId] : [],
            // Сохраняет выбор пинов в черновике и обновляет коллаж.
            onConfirm: (ids: string[], pins: Pin[]): void => {
                this.selectedPinIds = new Set(this.initialPinId ? [this.initialPinId, ...ids] : ids);
                this.renderSelectedPinsPreview(pins);
            },
        });
        // Модалка находится непосредственно в body, чтобы её не перекрывали
        // stacking context, overflow и элементы разметки самой страницы.
        document.body.append(this.savedPinsPicker.render());

        this.setupEvents();
        if (this.initialPinId) this.loadInitialPin();
        return this.element;
    }

    /** Показывает пин, который будет сохранён при создании доски. */
    async loadInitialPin(): Promise<void> {
        try {
            const pin = await fetchPinById(this.initialPinId);
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.initialPin = pin;
            this.renderSelectedPinsPreview(this.selectedPins);
        } catch {
            // Загрузка превью не влияет на добавление пина по его ID.
        }
    }

    /**
     * Подключает обработчики событий.
     */
    setupEvents() {
        // Отправка формы создания доски
        // Запускает создание доски при отправке формы.
        this.element.querySelector('#createBoardForm')
            .addEventListener('submit', (e) => { this.submitBoard(e); });

        // Окно выбора пинов управляется общим компонентом.
        // Открывает выбор пинов для новой доски.
        this.element.querySelector('#openSavedPins')
            .addEventListener('click', () => { this.savedPinsPicker?.open(); });
    }

    /** Отображает выбранные пины в превью создаваемой доски. */
    renderSelectedPinsPreview(selectedPins: Pin[]): void {
        this.selectedPins = selectedPins;
        const pins = this.initialPin ? [this.initialPin, ...selectedPins] : selectedPins;
        const preview = this.element.querySelector('#createBoardPreviewImages');
        preview.replaceChildren();
        // Добавляет изображения выбранных пинов в превью доски.
        pins.slice(0, 3).forEach((pin) => {
            const image = document.createElement('img');
            image.src = resolveImageUrl(pin.image_url);
            image.alt = pin.name || 'Превью доски';
            preview.append(image);
        });
    }

    /**
     * Отправляет запрос на создание доски и добавление в неё пинов.
     * @param {SubmitEvent} event
     */
    async submitBoard(event: Event): Promise<void> {
        event.preventDefault();

        const titleInput = this.element.querySelector<HTMLInputElement>('#boardTitleInput');
        const errorContainer = this.element.querySelector('#createBoardError');
        const submitButton = this.element.querySelector<HTMLButtonElement>('#createBoardSubmit');

        const title = titleInput.value.trim();
        const description = this.element.querySelector<HTMLTextAreaElement>('#boardDescriptionInput').value.trim();
        errorContainer.hidden = true;

        if (!title) {
            errorContainer.textContent = 'Введите название доски';
            errorContainer.hidden = false;
            titleInput.focus();
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Создание…';

        try {
            const visibility = this.element.querySelector<HTMLInputElement>('[name="visibility"]:checked').value;
            const { boardId, pinsAdded } = await createBoardWithPins(title, visibility, [...this.selectedPinIds], description);
            const notice = pinsAdded ? '' : '?notice=pins';
            this.router.navigateTo(`/board/${encodeURIComponent(boardId)}${notice}`);
        } catch (err: unknown) {
            errorContainer.textContent = getErrorMessage(err) || 'Не удалось создать доску';
            errorContainer.hidden = false;

            submitButton.disabled = false;
            submitButton.textContent = 'Создать';
        }
    }

    /**
     * Синхронизирует состояние шапки.
     */
    refreshHeader() {
        this.header?.refresh();
    }

    /**
     * Очищает используемые ресурсы при размонтировании страницы.
     */
    destroy() {
        this.isDestroyed = true;
        this.header?.destroy();
        this.header = null;
        this.savedPinsPicker?.destroy();
        this.savedPinsPicker = null;
        this.element = null;
    }
}
