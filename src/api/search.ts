// Поиск пинов, досок и пользователей с загрузкой по страницам.
import { apiRequest } from './client';
import type { Desk, Pin, User } from '../types/models';

export type SearchType = 'pins' | 'desks' | 'users';

// Отправляет запрос в выбранную категорию поиска с указанными смещением и размером страницы.
export async function search(type: SearchType, query: string, offset: number, limit: number, signal: AbortSignal) {
    const params = new URLSearchParams({ q: query, offset: String(offset), limit: String(limit) });
    const url = `/api/v1/${type}/search?${params}`;
    if (type === 'users') {
        return apiRequest<{ users: User[] }>(url, { signal });
    }
    if (type === 'desks') {
        return apiRequest<{ desks: Desk[] }>(url, { signal });
    }
    return apiRequest<{ pins: Pin[] }>(url, { signal });
}
