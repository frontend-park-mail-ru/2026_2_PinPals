import { setUserSubscription } from '../../api/user';
import { confirmAction } from '../Modal/confirmAction';
import type { Router } from '../../routes';
import { getErrorMessage } from '../../utils/errors';

type SubscriptionOptions = {
    authorId: string;
    button: HTMLButtonElement;
    errorMessage: HTMLElement;
    initialSubscribed?: boolean;
    router?: Router;
    signal: AbortSignal;
};

/** Синхронизирует состояние подписки в localStorage по ответу сервера. */
export function syncSubscriptionStorage(authorId: string, isSubscribed?: boolean): void {
    if (typeof isSubscribed !== 'boolean') return;
    const viewerId = localStorage.getItem('userId');
    if (!viewerId) return;

    const key = `subscription:${viewerId}:${authorId}`;
    if (isSubscribed) localStorage.setItem(key, 'true');
    else localStorage.removeItem(key);
}

/** Кнопка подписки в профиле и в меню пина использует одно состояние. */
export function bindSubscriptionButton({
                                           authorId,
                                           button,
                                           errorMessage,
                                           initialSubscribed,
                                           router,
                                           signal,
                                       }: SubscriptionOptions) {
    const labelElement = button.querySelector('[data-subscription-label]') ?? button;
    const label = labelElement.textContent.trim();
    const subscriptionKey = (viewerId: string) => `subscription:${viewerId}:${authorId}`;

    // Если бэкенд прислал актуальный статус — обновляем хранилище до первой отрисовки
    syncSubscriptionStorage(authorId, initialSubscribed);

    const refresh = () => {
        const viewerId = localStorage.getItem('userId');
        const subscribed = Boolean(viewerId && localStorage.getItem(subscriptionKey(viewerId)) === 'true');
        button.hidden = viewerId === authorId;
        if (button.classList.contains('btn')) {
            button.classList.toggle('btn-first', !subscribed);
            button.classList.toggle('btn-second', subscribed);
        }
        button.setAttribute('aria-pressed', String(subscribed));
        labelElement.textContent = subscribed ? 'Вы подписаны' : label;
    };

    refresh();
    window.addEventListener('storage', refresh, { signal });
    window.addEventListener('app:subscription-changed', refresh, { signal });
    window.addEventListener('app:auth-expired', refresh, { signal });
    button.addEventListener('click', async () => {
        const viewerId = localStorage.getItem('userId');
        if (!viewerId || localStorage.getItem('isAuth') !== 'true') {
            router?.navigateTo('/login');
            return;
        }
        const key = subscriptionKey(viewerId);
        const subscribe = localStorage.getItem(key) !== 'true';
        if (!subscribe) {
            const confirmed = await confirmAction('Отписаться от автора?', 'Отписаться', signal);
            if (!confirmed || signal.aborted || localStorage.getItem('userId') !== viewerId) return;
        }
        button.disabled = true;
        errorMessage.hidden = true;
        try {
            await setUserSubscription(authorId, subscribe);
            if (subscribe) localStorage.setItem(key, 'true');
            else localStorage.removeItem(key);
            window.dispatchEvent(new Event('app:subscription-changed'));
        } catch (error: unknown) {
            errorMessage.textContent = getErrorMessage(error) || 'Не удалось изменить подписку.';
            errorMessage.hidden = false;
        } finally {
            button.disabled = false;
        }
    }, { signal });
}
