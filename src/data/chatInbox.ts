// Состояние непрочитанных сообщений и подсказки рядом с боковым меню.
import { fetchChats, markMessagesRead } from '../api/chat';
import { watchEvents } from '../api/eventStream';
import type { Chat, ChatMessage } from '../types/models';
import { getUserId, isAuthenticated } from './session';

// Проверяет, есть ли в диалоге непрочитанные сообщения.
export function hasUnread(chat: Chat) {
    return chat.unread_count > 0;
}

const pendingReads = new Map<number, number>();

// Отправляет новую границу прочтения сообщения для его диалога.
export async function markChatRead(message: ChatMessage) {
    const { chat_id: id, message_id: through } = message;
    const chat = chats?.find(/* Находит диалог для обновления счётчика. */ item => item.chat_id === id);
    if (!chat || !hasUnread(chat) || chat.last_read_message_id >= through ||
        (pendingReads.get(id) || 0) >= through) return;
    pendingReads.set(id, through);
    try {
        await markMessagesRead(id, through);
        if (pendingReads.get(id) === through) await refreshInbox();
    } catch {
        // Оставляем точку до следующей успешной синхронизации.
    } finally {
        if (pendingReads.get(id) === through) pendingReads.delete(id);
    }
}

let chats: Chat[] | undefined;
let version = 0;
let inFlight: Promise<void> | undefined;

// Запускает обновление списка чатов и возвращает текущий запрос.
export function refreshInbox() {
    inFlight = loadInbox();
    return inFlight;
}

// Заменяет список чатов по ответу сервера и выявляет новые входящие.
async function loadInbox(): Promise<void> {
    // Версия запроса помогает отбросить ответ, если началась более свежая загрузка.
    const request = ++version;
    const next = await fetchChats();
    if (request !== version) return inFlight;
    const previous = chats;
    chats = next;
    window.dispatchEvent(new CustomEvent('chat:list', { detail: next }));

    // При первом входе показываем точки без всплывающих уведомлений о старых сообщениях.
    if (!previous) return;
    const latest = new Map(previous.map(/* Запоминает последнее сообщение каждого известного чата. */ chat => [chat.chat_id, chat.last_message?.message_id || 0]));
    const incoming = next.find(/* Ищет непрочитанное сообщение новее предыдущего снимка. */ chat => hasUnread(chat)
        && chat.last_message && chat.last_message.message_id > (latest.get(chat.chat_id) || 0));
    if (incoming) window.dispatchEvent(new CustomEvent('chat:incoming', { detail: incoming }));
}

// Подключает к пункту меню индикатор и подсказку о новом сообщении.
export function startChatInbox(link: HTMLElement) {
    const toast = document.createElement('a');
    toast.className = 'chat-toast';
    toast.setAttribute('aria-live', 'polite');
    toast.hidden = true;
    document.body.append(toast);
    let timer: number;
    let activeUser: string | null = null;
    let disconnect: (() => void) | undefined;

    // Обновляет отметку и подпись пункта меню по счётчику чатов.
    function update() {
        const count = chats?.reduce(/* Суммирует непрочитанные сообщения из всех диалогов. */ (sum, chat) => sum + chat.unread_count, 0) || 0;
        const unread = count > 0;
        link.toggleAttribute('data-unread', unread);
        link.setAttribute('aria-label', unread ? `Чаты, непрочитанных сообщений — ${count}` : 'Чаты');
        if (!chats?.some(/* Проверяет, осталось ли сообщение видимой подсказки непрочитанным. */ chat => chat.chat_id === Number(toast.dataset.chat) && hasUnread(chat))) {
            toast.hidden = true;
        }
    }

    // Обновляет входящие, пока вкладка видима и пользователь вошёл.
    async function poll() {
        if (document.hidden || !activeUser) return;
        try {
            await refreshInbox();
        } catch {
            // Временная ошибка сети не должна сбрасывать индикаторы.
        }
    }

    // Сбрасывает список при смене аккаунта и переподключает события чатов.
    function syncSession() {
        const user = isAuthenticated() ? getUserId() : null;
        if (user === activeUser) return;
        disconnect?.();
        pendingReads.clear();
        inFlight = undefined;
        activeUser = user;
        version++;
        chats = undefined;
        update();
        if (user) {
            disconnect = watchEvents('/api/v1/chats/ws', poll, /* Передаёт события чата подписчикам интерфейса и обновляет входящие. */ event => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'message_deleted') {
                        window.dispatchEvent(new CustomEvent('chat:deleted', { detail: data }));
                    }
                } catch { /* Список всё равно сверим по HTTP. */ }
                void poll();
            });
        }
        void poll();
    }

    // Показывает подсказку о новом непрочитанном сообщении.
    window.addEventListener('chat:incoming', (event: CustomEvent<Chat>) => {
        const chat = event.detail;
        if (document.hidden || !hasUnread(chat)) return;
        toast.textContent = `Новое сообщение от ${chat.participant.name || chat.participant.user_tag}`;
        toast.href = `/chats?chat=${chat.chat_id}`;
        toast.dataset.chat = String(chat.chat_id);
        toast.hidden = false;
        clearTimeout(timer);
        timer = window.setTimeout(/* Скрывает подсказку о новом сообщении по таймеру. */ () => { toast.hidden = true; }, 5000);
    });
    // Скрывает подсказку после перехода в чат.
    toast.addEventListener('click', () => { toast.hidden = true; });
    window.addEventListener('chat:list', update);
    window.addEventListener('app:session-changed', syncSession);
    window.addEventListener('storage', syncSession);
    document.addEventListener('visibilitychange', poll);
    syncSession();
}
