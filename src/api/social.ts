import { apiRequest } from './client';
import type { AppNotification, Comment, Share, ShareView } from '../types/models';

const social = '/api/v1/social';
const notifications = '/api/v1/notifications';

interface Page<T> {
    items: T[];
    next_before_id?: number;
}

function fetchPage<T>(path: string, beforeId?: number) {
    const query = beforeId ? `?before_id=${beforeId}` : '';
    return apiRequest<Page<T>>(path + query);
}

export function fetchComments(pinId: string, beforeId?: number) {
    const query = beforeId ? `?before_id=${beforeId}` : '';
    return apiRequest<Page<Comment> & { total_count: number }>(
        `${social}/pins/${encodeURIComponent(pinId)}/comments${query}`
    );
}

export function createComment(pinId: string, body: string, parentId?: number) {
    return apiRequest<Comment>(`${social}/pins/${encodeURIComponent(pinId)}/comments`, {
        method: 'POST', body: JSON.stringify({ body, parent_id: parentId }),
    });
}

export function updateComment(id: number, body: string) {
    return apiRequest<Comment>(`${social}/comments/${id}`, {
        method: 'PATCH', body: JSON.stringify({ body }),
    });
}

export function deleteComment(id: number) {
    return apiRequest<void>(`${social}/comments/${id}`, { method: 'DELETE' });
}

export function fetchNotifications(beforeId?: number) {
    return fetchPage<AppNotification>(notifications, beforeId);
}

export function fetchUnreadCount() {
    return apiRequest<{ count: number }>(`${notifications}/unread-count`);
}

export function markRead(id?: number) {
    const action = id ? `${id}/read` : 'read-all';
    return apiRequest<void>(`${notifications}/${action}`, { method: 'PATCH' });
}

export function createShare(type: Share['resource_type'], id: number, hours: number) {
    return apiRequest<Share & { url: string }>(`${social}/shares`, {
        method: 'POST',
        body: JSON.stringify({ resource_type: type, resource_id: id, expires_in_hours: hours }),
    });
}

export function fetchShare(token: string) {
    return apiRequest<ShareView>(`${social}/shares/${encodeURIComponent(token)}`, { cache: 'no-store' });
}

export function fetchShares(beforeId?: number) {
    return fetchPage<Share>(`${social}/shares`, beforeId);
}

export function revokeShare(id: number) {
    return apiRequest<void>(`${social}/shares/${id}`, { method: 'DELETE' });
}
