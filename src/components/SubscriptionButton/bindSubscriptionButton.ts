// Связываем состояние кнопки подписки с данными автора.
import { changeSubscription, isSubscribed, syncSubscriptionStorage } from '../../data/subscriptions';
import { getUserId, isAuthenticated } from '../../data/session';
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

    // Если бэкенд прислал актуальный статус — обновляем хранилище до первой отрисовки
    syncSubscriptionStorage(authorId, initialSubscribed);

    // Обновляет подпись и состояние кнопки по сохранённому статусу подписки.
    const refresh = () => {
        const viewerId = getUserId();
        const subscribed = Boolean(viewerId && isSubscribed(viewerId, authorId));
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
    // Меняет подписку или направляет гостя на страницу входа.
    button.addEventListener('click', async () => {
        const viewerId = getUserId();
        if (!viewerId || !isAuthenticated()) {
            router?.navigateTo('/login');
            return;
        }
        const subscribe = !isSubscribed(viewerId, authorId);
        if (!subscribe) {
            const confirmed = await confirmAction('Отписаться от автора?', 'Отписаться', signal);
            if (!confirmed || signal.aborted || getUserId() !== viewerId) return;
        }
        button.disabled = true;
        errorMessage.hidden = true;
        try {
            await changeSubscription(viewerId, authorId, subscribe);
        } catch (error: unknown) {
            errorMessage.textContent = getErrorMessage(error) || 'Не удалось изменить подписку';
            errorMessage.hidden = false;
        } finally {
            button.disabled = false;
        }
    }, { signal });
}
