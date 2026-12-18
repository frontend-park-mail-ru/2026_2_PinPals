import { CHAT_PAGE_SIZE, fetchChatMessages } from '../api/chat';
import type { ChatMessage } from '../types/models';

export function mergeChatMessages(current: ChatMessage[], incoming: ChatMessage[], deletedMessages: Map<number, string>): ChatMessage[] {
    for (const message of incoming) {
        if (message.deleted_at) deletedMessages.set(message.message_id, message.deleted_at);
    }
    const merged = new Map([...current, ...incoming].map((message) => [message.message_id, message]));
    // Запоздалый ответ HTTP или WebSocket не должен восстанавливать удалённый текст.
    return [...merged.values()].map((message) => {
        const deletedAt = deletedMessages.get(message.message_id);
        return deletedAt ? { ...message, body: '', deleted_at: deletedAt } : message;
    }).sort((a, b) => a.message_id - b.message_id);
}

type HistoryRange = {
    latestKnownId: number;
    oldestToCheck: number;
    wasLoaded: boolean;
};

export async function syncChatHistory(
    chatId: number,
    range: HistoryRange,
    signal: AbortSignal,
    isCurrent: () => boolean,
): Promise<{ messages: ChatMessage[]; newestId: number } | null> {
    let messages = await fetchChatMessages(chatId, signal);
    const newestId = messages.at(-1)?.message_id ?? range.latestKnownId;
    let page = messages;

    // После долгого разрыва могут понадобиться несколько страниц истории.
    while (range.wasLoaded && page.length === CHAT_PAGE_SIZE && page[0].message_id > range.oldestToCheck) {
        if (!isCurrent()) return null;
        page = await fetchChatMessages(chatId, signal, page[0].message_id);
        messages = [...page, ...messages];
    }

    return isCurrent() ? { messages, newestId } : null;
}
