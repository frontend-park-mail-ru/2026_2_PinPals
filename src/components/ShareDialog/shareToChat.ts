// Ищем получателя и отправляем ссылку на публикацию сообщением.
import { createChat, fetchChats, searchChatUsers, sendChatMessage } from '../../api/chat';
import { getUserId } from '../../data/session';
import type { User } from '../../types/models';

// Подключает отправку ссылки в чат к диалогу публикации.
export function setupShareToChat(dialog: HTMLDialogElement, sharePath: string, status: HTMLElement) {
    const toggle = dialog.querySelector<HTMLButtonElement>('[data-chat]');
    const form = dialog.querySelector<HTMLFormElement>('.share-chat');
    const search = form.querySelector<HTMLInputElement>('input[type="search"]');
    const picker = form.querySelector('details');
    const summary = picker.querySelector('summary');
    const results = picker.querySelector('.share-recipient-results');
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const existingChats = new Map<number, number>();
    let lookup: AbortController | undefined;
    let searchTimer: number;
    let selectedUserId: number | undefined;

    // Открывает или скрывает форму отправки ссылки собеседнику.
    function setOpen(open: boolean) {
        form.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (!open) {
            picker.open = false;
            clearTimeout(searchTimer);
            lookup?.abort();
        }
    }

    // Загружает список подходящих получателей для текущего запроса.
    async function loadRecipients() {
        const controller = new AbortController();
        lookup = controller;
        const { signal } = controller;
        const query = search.value.trim();
        let users: User[];
        try {
            if (query) {
                users = await searchChatUsers(query, signal);
            } else {
                const chats = await fetchChats(signal);
                if (signal.aborted) return;
                for (const chat of chats) existingChats.set(chat.participant.user_id, chat.chat_id);
                users = chats.map(/* Достаёт собеседника из каждого существующего чата. */ chat => chat.participant);
            }
            if (signal.aborted) return;
            const recipients = users.filter(/* Исключает свой профиль из списка получателей. */ user => String(user.user_id) !== String(getUserId()));
            results.replaceChildren();
            for (const { user_id, name, user_tag } of recipients) {
                const option = document.createElement('button');
                option.type = 'button';
                option.textContent = name ? `${name} · @${user_tag}` : `@${user_tag}`;
                // Запоминает выбранного получателя и разрешает отправку.
                option.addEventListener('click', () => {
                    selectedUserId = user_id;
                    summary.textContent = option.textContent;
                    submit.disabled = false;
                    picker.open = false;
                    summary.focus();
                });
                results.append(option);
            }
            status.textContent = recipients.length ? '' : query
                ? 'Пользователи не найдены.'
                : 'Диалогов пока нет. Найдите пользователя по имени или логину.';
        } catch {
            if (!signal.aborted) {
                results.replaceChildren();
                status.textContent = 'Не удалось загрузить получателей.';
            }
        }
    }

    // Сбрасывает выбор получателя и состояние поиска.
    function resetRecipients() {
        lookup?.abort();
        clearTimeout(searchTimer);
        results.textContent = 'Загружаем…';
        status.textContent = '';
    }

    // Переключает форму отправки и подготавливает чистое поле поиска.
    toggle.addEventListener('click', () => {
        status.textContent = '';
        if (!form.hidden) {
            setOpen(false);
            return;
        }
        search.value = '';
        selectedUserId = undefined;
        summary.textContent = 'Выберите получателя';
        submit.disabled = true;
        resetRecipients();
        setOpen(true);
        summary.focus();
        void loadRecipients();
    });
    // Сбрасывает результаты и запускает поиск после паузы во вводе.
    search.addEventListener('input', () => {
        resetRecipients();
        searchTimer = window.setTimeout(/* Обновляет список получателей после паузы. */ (): void => { void loadRecipients(); }, 250);
    });
    // Переносит фокус на поиск при раскрытии списка.
    picker.addEventListener('toggle', () => {
        if (picker.open) search.focus();
    });
    // Предотвращает отправку формы по Enter в поле поиска.
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') event.preventDefault();
    });
    // Скрывает форму отправки при закрытии диалога.
    dialog.addEventListener('close', () => setOpen(false), { once: true });

    // Находит или создаёт диалог с получателем и отправляет ссылку.
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (form.hidden || submit.disabled || !selectedUserId) return;
        const userId = selectedUserId;
        picker.open = false;
        picker.inert = true;
        toggle.disabled = submit.disabled = true;
        status.textContent = '';
        try {
            const chatId = existingChats.get(userId) ?? (await createChat(userId)).chat_id;
            existingChats.set(userId, chatId);
            await sendChatMessage(chatId, `${location.origin}${sharePath}`, null);
            dialog.close();
        } catch {
            status.textContent = 'Не удалось отправить в чат. Попробуйте ещё раз.';
        } finally {
            picker.inert = false;
            toggle.disabled = submit.disabled = false;
        }
    });

    return /* Переключает видимость отправки в чат и закрывает скрытую форму. */ (visible: boolean) => {
        toggle.hidden = !visible;
        if (!visible) setOpen(false);
    };
}
