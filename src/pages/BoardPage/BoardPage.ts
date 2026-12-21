// Загрузка доски и действия владельца с настройками и пинами.
import { openShareDialog } from '../../components/ShareDialog/ShareDialog';
import { getUserId } from '../../data/session';

import './BoardPage.scss';
import { deleteBoard, removePinFromBoard, updateBoard } from '../../api/boards';
import { loadMyPins } from '../../data/pins';
import { Header } from '../../components/Header/Header';
import { addPinsToBoard, getBoardPatch, loadBoard } from '../../data/boards';
import { BoardView } from './BoardView';
import { SavedPinsPicker } from '../../components/SavedPinsPicker/SavedPinsPicker';
import template from './BoardPage.hbs';
import type { Desk, Pin } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';

export class BoardPage {
    private view: BoardView | null = null;
    boardId: string;
    router?: Router;
    board: (Desk & { pins: Pin[] }) | null;
    element: DomRoot | null;
    header: Header | null;
    isDestroyed: boolean;
    isOwner: boolean;
    savedPinsPicker: SavedPinsPicker | null;
    notice: string | null;

    // Сохраняет идентификатор открытой доски и параметры переходов.
    constructor(boardId: string | number, { router }: { router?: Router } = {}) {
        this.boardId = String(boardId);
        this.router = router;
        this.board = null;
        this.element = null;
        this.header = null;
        this.isDestroyed = false;
        this.isOwner = false;

        this.savedPinsPicker = null;
        this.notice = new URLSearchParams(window.location.search).get('notice');
    }

    // Создаёт разметку доски и подключает окно выбора пинов.
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as DomRoot;
        this.view = new BoardView(this.element);

        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        this.savedPinsPicker = new SavedPinsPicker({
            boardId: this.boardId,
            loadPins: loadMyPins,
            // Исключает из выбора пины, которые уже входят в доску.
            excludePinIds: () => (this.board?.pins || []).map(/* Передаёт идентификаторы пинов для исключения из выбора. */ (pin) => pin.pin_id),
            // Добавляет выбранные пины и заново загружает доску.
            onConfirm: async (ids) => {
                await addPinsToBoard(this.boardId, ids);
                await this.loadBoard();
            },
        });
        // Модалка находится непосредственно в body, чтобы её не перекрывали
        // stacking context, overflow и элементы разметки самой страницы.
        document.body.append(this.savedPinsPicker.render());
        this.setupEvents();
        this.loadBoard();
        return this.element;
    }

    // Загружает доску, определяет права зрителя и передаёт данные представлению.
    async loadBoard() {
        try {
            const board = await loadBoard(this.boardId);
            if (this.isDestroyed || !this.element?.isConnected) return;

            this.board = board;
            this.isOwner = String(board.creator_id) === String(getUserId());
            this.view.renderBoard(board, this.isOwner);
            if (this.notice === 'pins') {
                this.view?.showMessage('Доска создана, но не все выбранные пины удалось добавить. Их можно добавить через кнопку «Добавить пины»');
                this.notice = null;
            }
        } catch (error: unknown) {
            if (this.isDestroyed || !this.element?.isConnected) return;
            this.view?.showMessage(getErrorMessage(error) || 'Не удалось загрузить доску');
        }
    }

    // Подключает действия просмотра, редактирования и удаления доски.
    setupEvents() {
        // Открывает диалог публикации для текущей доски.
        this.element.querySelector('#boardShare').addEventListener('click', () => {
            openShareDialog(this.element, 'desk', Number(this.boardId), this.board.name);
        });
        // Удаление пина с доски (делегирование)
        // Находит кнопку удаления пина в галерее и передаёт его идентификатор.
        this.element.querySelector('#boardPinsGrid').addEventListener('click', (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof Element)) return;
            const removeBtn = target.closest<HTMLButtonElement>('.board-pin-remove');
            if (!removeBtn) return;
            event.preventDefault();
            this.removePinFromBoard(removeBtn.dataset.pinId, removeBtn);
        });

        // Удаление доски
        const deleteModal = this.element.querySelector('#deleteConfirmModal');
        // Открывает подтверждение удаления доски.
        this.element.querySelector('#boardDelete').addEventListener('click', () => {
            deleteModal.hidden = false;
        });
        // Скрывает окно подтверждения удаления доски.
        const closeDelete = () => { deleteModal.hidden = true; };
        this.element.querySelector('#closeDeleteModal').addEventListener('click', closeDelete);
        this.element.querySelector('#cancelDeleteBtn').addEventListener('click', closeDelete);
        // Запускает удаление доски после подтверждения.
        this.element.querySelector('#confirmDeleteBtn').addEventListener('click', () => { this.removeBoard(); });

        // Редактирование доски
        const editModal = this.element.querySelector('#editBoardModal');
        // Открывает форму текущих настроек доски.
        this.element.querySelector('#boardEdit').addEventListener('click', () => this.openEditModal());
        // Закрывает окно изменения свойств доски.
        const closeEdit = () => { editModal.hidden = true; };
        this.element.querySelector('#editBoardClose').addEventListener('click', closeEdit);
        this.element.querySelector('#editBoardCancel').addEventListener('click', closeEdit);
        // Сохраняет правки из окна редактирования.
        this.element.querySelector('#editBoardSave').addEventListener('click', () => { this.saveBoardEdit(); });

        // Добавление пинов
        // Открывает выбор пинов для доски.
        this.element.querySelector('#boardAddPins').addEventListener('click', () => { this.savedPinsPicker?.open(); });
    }

    // Заполняет форму редактирования текущими настройками доски.
    openEditModal() {
        const modal = this.element.querySelector('#editBoardModal');
        this.element.querySelector<HTMLInputElement>('#editBoardName').value = this.board?.name || '';
        this.element.querySelector<HTMLTextAreaElement>('#editBoardDescription').value = this.board?.description || '';

        const status = String(this.board?.entry_status ?? 0);
        // Выбирает переключатель текущей видимости доски.
        this.element.querySelectorAll<HTMLInputElement>('input[name="editEntryStatus"]').forEach((radio) => {
            radio.checked = radio.value === status;
        });

        this.showEditMessage('');
        modal.hidden = false;
    }

    // Выводит состояние сохранения или сообщение об ошибке в форме доски.
    showEditMessage(message: string): void {
        const el = this.element?.querySelector('#editBoardMessage');
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;
    }

    /**
     * PATCH /desks/{id}. Отправляем только изменённые поля.
     * Если description очистили, передаём null, чтобы бэкенд удалил значение.
     */
    async saveBoardEdit() {
        const nameInput = this.element.querySelector<HTMLInputElement>('#editBoardName');
        const descriptionInput = this.element.querySelector<HTMLTextAreaElement>('#editBoardDescription');
        const saveBtn = this.element.querySelector<HTMLButtonElement>('#editBoardSave');

        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();

        if (!name) {
            this.showEditMessage('Придумайте название доски');
            nameInput.focus();
            return;
        }
        if (name.length > 40) {
            this.view?.showMessage('Название доски не должно превышать 40 символов');
            return;
        }

        if (description.length > 300) {
            this.view?.showMessage('Описание доски не должно превышать 300 символов');
            descriptionInput.focus();
            return;
        }

        if (!this.board) return;
        const checked = this.element.querySelector<HTMLInputElement>('input[name="editEntryStatus"]:checked');
        const patch = getBoardPatch(this.board, {
            name,
            description,
            entry_status: checked ? Number(checked.value) as Desk['entry_status'] : this.board.entry_status ?? 0,
        });

        if (!Object.keys(patch).length) {
            this.showEditMessage('Вы пока ничего не изменили');
            return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Сохранение…';

        try {
            await updateBoard(this.boardId, patch);
            if (this.isDestroyed) return;
            this.element.querySelector('#editBoardModal').hidden = true;
            await this.loadBoard();
        } catch (error: unknown) {
            this.showEditMessage(getErrorMessage(error) || 'Не удалось сохранить доску');
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Сохранить';
        }
    }

    // Убирает пин из доски и обновляет содержимое страницы.
    async removePinFromBoard(pinId: string | number, button: HTMLButtonElement): Promise<void> {
        if (!this.isOwner) return;
        button.disabled = true;
        try {
            await removePinFromBoard(this.boardId, pinId);
            if (this.isDestroyed || !this.element?.isConnected) return;
            await this.loadBoard();
        } catch (error: unknown) {
            button.disabled = false;
            this.view?.showMessage(getErrorMessage(error) || 'Не удалось убрать пин с доски');
        }
    }

    // Удаляет доску после подтверждения и выполняет переход при успехе.
    async removeBoard() {
        const button = this.element.querySelector<HTMLButtonElement>('#confirmDeleteBtn');
        button.disabled = true;
        try {
            await deleteBoard(this.boardId);
            if (!this.isDestroyed) {
                this.element.querySelector('#deleteConfirmModal').hidden = true;
                this.router.navigateTo('/profile/boards');
            }
        } catch (error: unknown) {
            button.disabled = false;
            this.view?.showMessage(getErrorMessage(error) || 'Не удалось удалить доску');
        }
    }

    // Обновляет верхнюю панель после смены состояния входа.
    refreshHeader() { this.header?.refresh(); }

    // Освобождает представление, диалоги и верхнюю панель доски.
    destroy() {
        this.view?.destroy();
        this.view = null;
        this.isDestroyed = true;
        this.header?.destroy();
        this.header = null;
        this.savedPinsPicker?.destroy();
        this.savedPinsPicker = null;
        this.element = null;
    }
}
