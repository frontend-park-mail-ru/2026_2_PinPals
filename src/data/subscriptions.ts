import { setUserSubscription } from '../api/user';
import { getUserId } from './session';

function subscriptionKey(viewerId: string, authorId: string): string {
    return `subscription:${viewerId}:${authorId}`;
}

export function isSubscribed(viewerId: string, authorId: string): boolean {
    return localStorage.getItem(subscriptionKey(viewerId, authorId)) === 'true';
}

function saveSubscription(viewerId: string, authorId: string, subscribed: boolean): void {
    const key = subscriptionKey(viewerId, authorId);
    if (subscribed) localStorage.setItem(key, 'true');
    else localStorage.removeItem(key);
}

export function syncSubscriptionStorage(authorId: string, subscribed?: boolean): void {
    const viewerId = getUserId();
    if (viewerId && typeof subscribed === 'boolean') saveSubscription(viewerId, authorId, subscribed);
}

export async function changeSubscription(viewerId: string, authorId: string, subscribed: boolean): Promise<void> {
    await setUserSubscription(authorId, subscribed);
    saveSubscription(viewerId, authorId, subscribed);
    window.dispatchEvent(new Event('app:subscription-changed'));
}
