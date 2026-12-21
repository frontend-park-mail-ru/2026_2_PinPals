// Синхронизируем статус подписки между API и хранилищем браузера.
import { setUserSubscription } from '../api/user';
import { getUserId } from './session';

// Формирует ключ подписки из идентификаторов зрителя и автора.
function subscriptionKey(viewerId: string, authorId: string): string {
    return `subscription:${viewerId}:${authorId}`;
}

// Читает сохранённый статус подписки на автора.
export function isSubscribed(viewerId: string, authorId: string): boolean {
    return localStorage.getItem(subscriptionKey(viewerId, authorId)) === 'true';
}

// Записывает или очищает отметку о подписке.
function saveSubscription(viewerId: string, authorId: string, subscribed: boolean): void {
    const key = subscriptionKey(viewerId, authorId);
    if (subscribed) localStorage.setItem(key, 'true');
    else localStorage.removeItem(key);
}

// Применяет статус подписки для текущего зрителя, если API его прислал.
export function syncSubscriptionStorage(authorId: string, subscribed?: boolean): void {
    const viewerId = getUserId();
    if (viewerId && typeof subscribed === 'boolean') saveSubscription(viewerId, authorId, subscribed);
}

// Сохраняет изменение на сервере и обновляет локальное состояние.
export async function changeSubscription(viewerId: string, authorId: string, subscribed: boolean): Promise<void> {
    await setUserSubscription(authorId, subscribed);
    saveSubscription(viewerId, authorId, subscribed);
    window.dispatchEvent(new Event('app:subscription-changed'));
}
