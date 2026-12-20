import { fetchChats } from '../api/chat';
import type { Chat, ChatMessage } from '../types/models';
import { getUserId, isAuthenticated } from './session';

// У gateway пока нет отметок прочтения. Храним только ID, отдельно для каждого аккаунта.
function readKey(chatId: number) {
    return `chat-read:${getUserId()}:${chatId}`;
}

export function hasUnread(chat: Chat) {
    const last = chat.last_message;
    return Boolean(last && !last.deleted_at && last.author_id !== Number(getUserId())
        && last.message_id > Number(localStorage.getItem(readKey(chat.chat_id))));
}

export function markChatRead(message: ChatMessage) {
    const key = readKey(message.chat_id);
    if (Number(localStorage.getItem(key)) >= message.message_id) return;
    localStorage.setItem(key, String(message.message_id));
    window.dispatchEvent(new Event('chat:read'));
}

let chats: Chat[] | undefined;
let version = 0;

export async function refreshInbox() {
    const request = ++version;
    const next = await fetchChats();
    if (request !== version) return;
    const previous = chats;
    chats = next;
    window.dispatchEvent(new CustomEvent('chat:list', { detail: next }));

    // При первом входе показываем точки без всплывающих уведомлений о старых сообщениях.
    if (!previous) return;
    const latest = new Map(previous.map(chat => [chat.chat_id, chat.last_message?.message_id || 0]));
    const incoming = next.find(chat => hasUnread(chat)
        && chat.last_message.message_id > (latest.get(chat.chat_id) || 0));
    if (incoming) window.dispatchEvent(new CustomEvent('chat:incoming', { detail: incoming }));
}

export function startChatInbox(link: HTMLElement) {
    const toast = document.createElement('a');
    toast.className = 'chat-toast';
    toast.setAttribute('aria-live', 'polite');
    toast.hidden = true;
    document.body.append(toast);
    let timer: number;
    let activeUser: string | null = null;
    let pending = false;

    function update() {
        const unread = chats?.some(hasUnread) ?? false;
        link.toggleAttribute('data-unread', unread);
        link.setAttribute('aria-label', unread ? 'Чаты, есть непрочитанные сообщения' : 'Чаты');
        if (!chats?.some(chat => chat.chat_id === Number(toast.dataset.chat) && hasUnread(chat))) {
            toast.hidden = true;
        }
    }

    async function poll() {
        if (pending || document.hidden || !activeUser) return;
        pending = true;
        try {
            await refreshInbox();
        } catch {
            // Временная ошибка сети не должна сбрасывать индикаторы.
        } finally {
            pending = false;
        }
    }

    function syncSession() {
        const user = isAuthenticated() ? getUserId() : null;
        if (user === activeUser) return;
        activeUser = user;
        version++;
        chats = undefined;
        update();
        void poll();
    }

    window.addEventListener('chat:incoming', (event: CustomEvent<Chat>) => {
        const chat = event.detail;
        if (document.hidden || !hasUnread(chat)) return;
        toast.textContent = `Новое сообщение от ${chat.participant.name || chat.participant.user_tag}`;
        toast.href = `/chats?chat=${chat.chat_id}`;
        toast.dataset.chat = String(chat.chat_id);
        toast.hidden = false;
        clearTimeout(timer);
        timer = window.setTimeout(() => { toast.hidden = true; }, 5000);
    });
    toast.addEventListener('click', () => { toast.hidden = true; });
    window.addEventListener('chat:list', update);
    window.addEventListener('chat:read', update);
    window.addEventListener('app:session-changed', syncSession);
    window.addEventListener('storage', event => {
        syncSession();
        if (event.key?.startsWith('chat-read:')) window.dispatchEvent(new Event('chat:read'));
    });
    document.addEventListener('visibilitychange', poll);
    window.setInterval(poll, 5000);
    syncSession();
}
