// Запросы к доскам, их превью и спискам пинов.
import { apiRequest } from './client';
import type { Desk, Pin } from '../types/models';

// Получает открытые доски указанного пользователя.
export async function fetchUserPublicDesks(userId: string): Promise<Desk[]> {
    const result = await apiRequest<{ desks?: Desk[] }>(`/api/v1/users/${encodeURIComponent(userId)}/desks`);
    return result.desks || [];
}

// Запрашивает список досок текущего пользователя.
export async function fetchMyDesks(): Promise<Desk[]> {
    const result = await apiRequest<{ desks?: Desk[] }>('/api/v1/desks/me');
    return result.desks || [];
}

// Загружает данные одной доски по её идентификатору.
export async function fetchBoardById(deskId: string | number): Promise<Desk> {
    return apiRequest<Desk>(`/api/v1/desks/${encodeURIComponent(deskId)}`);
}

// Получает пины для превью доски.
export async function fetchBoardPreview(deskId: string | number): Promise<Pin[]> {
    const result = await apiRequest<{ pins: Pin[] }>(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/preview`);
    return result.pins;
}

// Создаёт доску с заданным названием, описанием и видимостью.
export async function createBoard(board: { title: string; description?: string; visibility: string; avatar_img_url?: string }): Promise<Desk & { board_id?: number | string; id?: number | string }> {
    return apiRequest<Desk & { board_id?: number | string; id?: number | string }>('/api/v1/desks', {
        method: 'POST',
        body: JSON.stringify({
            name: board.title,
            description: board.description || '',
            entry_status: board.visibility === 'private' ? 2 : board.visibility === 'subscribers' ? 1 : 0,
            ...(board.avatar_img_url !== undefined ? { avatar_img_url: board.avatar_img_url } : {}),
        }),
    });
}

// Отправляет серверу изменённые поля доски.
export async function updateBoard(deskId: string | number, patch: Partial<Pick<Desk, 'name' | 'description' | 'entry_status' | 'avatar_img_url'>>) {
    return apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

// Удаляет доску по её идентификатору.
export async function deleteBoard(deskId: string | number): Promise<void> {
    await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}`, {
        method: 'DELETE',
    });
}

// Привязывает существующий пин к доске.
export async function addPinToBoard(deskId: string | number, pinId: string | number): Promise<void> {
    await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/${encodeURIComponent(pinId)}`, {
        method: 'POST',
    });
}

// Убирает пин из указанной доски.
export async function removePinFromBoard(deskId: string | number, pinId: string | number): Promise<void> {
    await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/${encodeURIComponent(pinId)}`, {
        method: 'DELETE',
    });
}
