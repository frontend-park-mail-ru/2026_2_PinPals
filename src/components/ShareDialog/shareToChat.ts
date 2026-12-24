
import {
    createChat,
    fetchChats,
    searchChatUsers,
    sendChatMessage,
} from '../../api/chat';

import { getUserId } from '../../data/session';
import type { User } from '../../types/models';

export function setupShareToChat(
    dialog: HTMLDialogElement,
    sharePath: string,
    status: HTMLElement,
): void {
    const search = dialog.querySelector<HTMLInputElement>('.share-search');
    const results = dialog.querySelector<HTMLElement>('.share-recipient-results');

    const existingChats = new Map<number, number>();
    const contacts = new Map<number, User>();

    let lookup: AbortController | undefined;
    let searchTimer = 0;

    // Загружает существующие контакты.
    async function loadContacts() {
        try {
            const chats = await fetchChats();

            for (const chat of chats) {
                existingChats.set(chat.participant.user_id, chat.chat_id);
                contacts.set(chat.participant.user_id, chat.participant);
            }

            await renderRecipients();
        } catch {
            results.replaceChildren();

            const error = document.createElement('p');
            error.className = 'share-empty';
            error.textContent = 'Не удалось загрузить контакты';

            results.append(error);
        }
    }

    // Создаёт строку пользователя.
    function createRecipient(user: User) {
        const row = document.createElement('div');
        row.className = 'share-recipient-row';
        row.setAttribute('role', 'listitem');

        const info = document.createElement('div');
        info.className = 'share-recipient-info';

        const name = document.createElement('strong');
        name.textContent = user.name || `@${user.user_tag}`;

        const tag = document.createElement('span');
        tag.textContent = `@${user.user_tag}`;

        info.append(name, tag);

        const send = document.createElement('button');
        send.type = 'button';
        send.className = 'btn-header btn-login-header share-send-button';
        send.textContent = 'Отправить';

        send.addEventListener('click', () => {
            void sendToUser(user.user_id, send);
        });

        row.append(info, send);

        return row;
    }

    // Отправляет ссылку в выбранный чат.
    async function sendToUser(
        userId: number,
        button: HTMLButtonElement,
    ) {
        button.disabled = true;
        button.textContent = 'Отправка…';
        status.textContent = '';

        try {
            let chatId = existingChats.get(userId);

            if (!chatId) {
                const chat = await createChat(userId);
                chatId = chat.chat_id;
                existingChats.set(userId, chatId);
            }

            await sendChatMessage(
                chatId,
                `${location.origin}${sharePath}`,
                null,
            );

            button.textContent = 'Отправлено';
            status.textContent = 'Пин отправлен в чат';

        } catch {
            button.disabled = false;
            button.textContent = 'Отправить';
            status.textContent = 'Не удалось отправить пин \n Попробуйте ещё раз';
        }
    }

    // Загружает контакты и результаты поиска.
    async function renderRecipients() {
        lookup?.abort();

        const controller = new AbortController();
        lookup = controller;

        const query = search.value.trim();
        let users: User[];

        results.replaceChildren();

        const loading = document.createElement('p');
        loading.className = 'share-empty';
        loading.textContent = 'Загружаем…';
        results.append(loading);

        try {
            if (!query) {
                // Без поиска показываем только существующие контакты.
                users = [...contacts.values()];
            } else {
                // Поиск по всем пользователям.
                users = await searchChatUsers(query, controller.signal);
            }

            if (controller.signal.aborted) return;

            // Исключаем текущего пользователя и убираем дубликаты.
            const uniqueUsers = new Map<number, User>();

            for (const user of users) {
                if (String(user.user_id) === String(getUserId())) continue;
                uniqueUsers.set(user.user_id, user);
            }

            // Сначала контакты, затем остальные найденные профили.
            const sortedUsers = [...uniqueUsers.values()].sort((a, b) => {
                const aContact = contacts.has(a.user_id);
                const bContact = contacts.has(b.user_id);

                return Number(bContact) - Number(aContact);
            });

            results.replaceChildren();

            if (!sortedUsers.length) {
                const empty = document.createElement('p');
                empty.className = 'share-empty';
                empty.textContent = query
                    ? 'Пользователи не найдены'
                    : 'Пока нет контактов\nНайдите пользователя через поиск';

                results.append(empty);
                return;
            }

            for (const user of sortedUsers) {
                results.append(createRecipient(user));
            }

        } catch {
            if (controller.signal.aborted) return;

            results.replaceChildren();

            const error = document.createElement('p');
            error.className = 'share-empty';
            error.textContent = 'Не удалось выполнить поиск';

            results.append(error);
        }
    }

    // Запускает поиск после небольшой паузы.
    search.addEventListener('input', () => {
        clearTimeout(searchTimer);
        lookup?.abort();

        searchTimer = window.setTimeout(() => {
            void renderRecipients();
        }, 250);
    });

    // Отменяет незавершённый поиск при закрытии окна.
    dialog.addEventListener('close', () => {
        clearTimeout(searchTimer);
        lookup?.abort();
    });

    void loadContacts();
}
