    // Запросы комментариев, уведомлений и ссылок для публикаций.
import { apiRequest } from './client';
import type { AppNotification, Comment, Share, ShareView } from '../types/models';

const social = '/api/v1/social';
const notifications = '/api/v1/notifications';

interface Page<T> {
    items: T[];
    next_before_id?: number;
}

// Загружает страницу записей до указанного идентификатора.
function fetchPage<T>(path: string, beforeId?: number, signal?: AbortSignal) {
    const query = beforeId ? `?before_id=${beforeId}` : '';
    return apiRequest<Page<T>>(path + query, { signal });
}

// Запрашивает страницу комментариев выбранного пина.
export function fetchComments(pinId: string, beforeId?: number) {
    const query = beforeId ? `?before_id=${beforeId}` : '';
    return apiRequest<Page<Comment> & { total_count: number }>(
        `${social}/pins/${encodeURIComponent(pinId)}/comments${query}`
    );
}

// Публикует комментарий или ответ на другое сообщение в ветке.
export function createComment(pinId: string, body: string, parentId?: number) {
    return apiRequest<Comment>(`${social}/pins/${encodeURIComponent(pinId)}/comments`, {
        method: 'POST', body: JSON.stringify({ body, parent_id: parentId }),
    });
}

// Заменяет текст существующего комментария.
export function updateComment(id: number, body: string) {
    return apiRequest<Comment>(`${social}/comments/${id}`, {
        method: 'PATCH', body: JSON.stringify({ body }),
    });
}

// Удаляет комментарий по идентификатору.
export function deleteComment(id: number) {
    return apiRequest<void>(`${social}/comments/${id}`, { method: 'DELETE' });
}

// Получает страницу уведомлений текущего пользователя.
export function fetchNotifications(beforeId?: number) {
    return fetchPage<AppNotification>(notifications, beforeId);
}

// Запрашивает число непрочитанных уведомлений.
export function fetchUnreadCount() {
    return apiRequest<{ count: number }>(`${notifications}/unread-count`);
}

// Отмечает одно или все уведомления прочитанными.
export function markRead(id?: number) {
    // Без идентификатора помечаем прочитанными все уведомления.
    const action = id ? `${id}/read` : 'read-all';
    return apiRequest<void>(`${notifications}/${action}`, { method: 'PATCH' });
}

// Создаёт публичную ссылку с заданным сроком действия.
export function createShare(type: Share['resource_type'], id: number, hours: number) {
    return apiRequest<Share & { url: string }>(`${social}/shares`, {
        method: 'POST',
        body: JSON.stringify({ resource_type: type, resource_id: id, expires_in_hours: hours }),
    });
}

// Получает сведения о публикации по токену ссылки.
export function fetchShare(token: string) {
    return apiRequest<ShareView>(`${social}/shares/${encodeURIComponent(token)}`, { cache: 'no-store' });
}

// Загружает страницу созданных пользователем ссылок.
export function fetchShares(beforeId?: number, signal?: AbortSignal) {
    return fetchPage<Share>(`${social}/shares`, beforeId, signal);
}

// Отзывает ссылку по её идентификатору.
export function revokeShare(id: number) {
    return apiRequest<void>(`${social}/shares/${id}`, { method: 'DELETE' });
}
