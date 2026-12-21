// Приводим данные досок к единому виду и выполняем составные операции с пинами.
import { addPinToBoard, createBoard, fetchBoardById } from '../api/boards';
import type { Desk, Pin } from '../types/models';

type BoardResponse = Desk & { desk_pins?: Pin[]; items?: Pin[] };
type BoardDraft = Pick<Desk, 'name' | 'description' | 'entry_status'>;

// Загружает доску и приводит список её пинов к единому полю.
export async function loadBoard(deskId: string): Promise<Desk & { pins: Pin[] }> {
    const board: BoardResponse = await fetchBoardById(deskId);
    // Старые ответы сервера могут содержать пины под другим ключом.
    const pins = [board.pins, board.desk_pins, board.items]
        .find(/* Выбирает первое поле, содержащее массив пинов. */ (value): value is Pin[] => Array.isArray(value)) || [];
    return { ...board, pins };
}

// Сравниваем черновик с доской и передаём серверу только изменённые поля.
export function getBoardPatch(board: Desk, draft: BoardDraft): Partial<BoardDraft> {
    const patch: Partial<BoardDraft> = {};
    if (draft.name !== (board.name || '')) patch.name = draft.name;
    if (draft.description !== (board.description || '')) patch.description = draft.description || null;
    if (draft.entry_status !== Number(board.entry_status ?? 0)) patch.entry_status = draft.entry_status;
    return patch;
}

// Добавляет несколько пинов с ограничением числа одновременных запросов.
export async function addPinsToBoard(deskId: string | number, pinIds: Array<string | number>, concurrency = 4): Promise<void> {
    const safeConcurrency = Math.max(1, Math.min(8, Math.floor(concurrency) || 1));
    let nextIndex = 0;

    let hasFailed = false;
    let firstError: unknown;
    // Каждый обработчик берёт следующий пин из общей очереди запросов.
    const workers = Array.from({ length: Math.min(safeConcurrency, pinIds.length) }, /* Добавляет пины, пока в очереди есть задания и запросы проходят. */ async () => {
        while (nextIndex < pinIds.length && !hasFailed) {
            const pinId = pinIds[nextIndex++];
            try {
                await addPinToBoard(deskId, pinId);
            } catch (error: unknown) {
                if (!hasFailed) firstError = error;
                hasFailed = true;
            }
        }
    });

    await Promise.all(workers);
    if (hasFailed) throw firstError;
}

// Создаёт доску и добавляет на неё выбранные пины.
export async function createBoardWithPins(title: string, visibility: string, pinIds: string[], description: string) {
    const board = await createBoard({ title, visibility, description });
    const boardId = board.desk_id ?? board.board_id ?? board.id;
    if (!boardId) throw new Error('Сервер не вернул идентификатор созданной доски');

    try {
        if (pinIds.length) await addPinsToBoard(boardId, pinIds);
        return { boardId, pinsAdded: true };
    } catch {
        // Доска уже создана. Даже при частичном успехе повторять её создание не нужно.
        return { boardId, pinsAdded: false };
    }
}
