import type { ChatMessage } from '../types/models';

type ChatSocketEvents = {
    onOpen: () => void;
    onMessage: (message: ChatMessage) => void;
    onDelete: (messageId: number, deletedAt?: string) => void;
    onError: (message: string) => void;
    onInvalidMessage: () => void;
};

export class ChatSocket {
    private socket: WebSocket | null = null;
    private reconnectTimer?: ReturnType<typeof setTimeout>;

    get connection(): WebSocket | null {
        return this.socket?.readyState === WebSocket.OPEN ? this.socket : null;
    }

    connect(chatId: number, events: ChatSocketEvents): void {
        this.disconnect();
        const url = new URL(`/api/v1/chats/${chatId}/ws`, location.origin);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(url);
        this.socket = socket;

        socket.addEventListener('open', () => {
            if (this.socket === socket) events.onOpen();
        });
        socket.addEventListener('message', (event) => {
            if (this.socket !== socket) return;
            try {
                const payload = JSON.parse(event.data);
                if (payload.type === 'error' && typeof payload.error === 'string') {
                    events.onError(payload.error);
                } else if (payload.type === 'message_deleted' && payload.chat_id === chatId
                    && Number.isSafeInteger(payload.message_id) && payload.message_id > 0) {
                    events.onDelete(payload.message_id, typeof payload.deleted_at === 'string' ? payload.deleted_at : undefined);
                } else if (payload.type === 'message' && payload.message?.chat_id === chatId
                    && Number.isSafeInteger(payload.message.message_id) && typeof payload.message.body === 'string') {
                    events.onMessage(payload.message);
                }
            } catch {
                events.onInvalidMessage();
            }
        });
        socket.addEventListener('close', () => {
            if (this.socket !== socket) return;
            this.socket = null;
            this.reconnectTimer = setTimeout(() => this.connect(chatId, events), 2000);
        });
    }

    disconnect(): void {
        clearTimeout(this.reconnectTimer);
        const socket = this.socket;
        this.socket = null;
        socket?.close();
    }
}
