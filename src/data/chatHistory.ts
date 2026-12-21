// Объединяем сообщения из разных источников и догружаем пропуски в истории.
import { CHAT_PAGE_SIZE, fetchChatMessages } from '../api/chat';
import type { ChatMessage } from '../types/models';

// Сводит старые и новые сообщения по идентификаторам с учётом удалений.
export function mergeChatMessages(current: ChatMessage[], incoming: ChatMessage[], deletedMessages: Map<number, string>): ChatMessage[] {
    for (const message of incoming) {
        if (message.deleted_at) deletedMessages.set(message.message_id, message.deleted_at);
    }
    const merged = new Map([...current, ...incoming].map(/* Индексирует сообщения по идентификатору. */ (message) => [message.message_id, message]));
    // Запоздалый ответ HTTP или WebSocket не должен восстанавливать удалённый текст.
    return [...merged.values()].map(/* Скрывает содержимое сообщения с отметкой удаления. */ (message) => {
        const deletedAt = deletedMessages.get(message.message_id);
        return deletedAt ? { ...message, body: '', deleted_at: deletedAt } : message;
    }).sort(/* Расставляет сообщения по идентификаторам от старых к новым. */ (a, b) => a.message_id - b.message_id);
}

type HistoryRange = {
    latestKnownId: number;
    oldestToCheck: number;
    wasLoaded: boolean;
    unreadCount?: number;
    userId?: number;
};

// Догружает нужный диапазон истории и возвращает её новую границу.
export async function syncChatHistory(
    chatId: number,
    range: HistoryRange,
    signal: AbortSignal,
    isCurrent: () => boolean,
): Promise<{ messages: ChatMessage[]; newestId: number; hasOlder: boolean } | null> {
    let messages = await fetchChatMessages(chatId, signal);
    const newestId = messages.at(-1)?.message_id ?? range.latestKnownId;
    let page = messages;

    // Первое непрочитанное сообщение может быть за пределами последней страницы.
    let remaining = range.unreadCount || 0;
    while (!range.wasLoaded && remaining > 0) {
        remaining -= page.filter(/* Оставляет действующие входящие сообщения. */ item => !item.deleted_at && item.author_id !== range.userId).length;
        if (remaining <= 0 || page.length < CHAT_PAGE_SIZE || !isCurrent()) break;
        page = await fetchChatMessages(chatId, signal, page[0].message_id);
        messages = [...page, ...messages];
    }
    // После долгого разрыва могут понадобиться несколько страниц истории.
    while (range.wasLoaded && page.length === CHAT_PAGE_SIZE && page[0].message_id > range.oldestToCheck) {
        if (!isCurrent()) return null;
        page = await fetchChatMessages(chatId, signal, page[0].message_id);
        messages = [...page, ...messages];
    }

    return isCurrent() ? { messages, newestId, hasOlder: page.length === CHAT_PAGE_SIZE } : null;
}
