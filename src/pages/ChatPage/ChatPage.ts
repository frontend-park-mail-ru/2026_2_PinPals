import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
// Управление списком диалогов, историей выбранного чата и отправкой сообщений.
import { getUserId } from '../../data/session';
import './ChatPage.scss';
import template from './ChatPage.hbs';
import { Header } from '../../components/Header/Header';
import { CHAT_PAGE_SIZE, createChat, fetchChatMessages, sendChatMessage, searchChatUsers, deleteChatMessage } from '../../api/chat';
import { markChatRead, refreshInbox } from '../../data/chatInbox';
import { ChatSocket } from '../../api/chatSocket';
import { CHAT_MESSAGE_LIMIT, getMessageLength } from '../../data/chatMessage';
import { mergeChatMessages, syncChatHistory } from '../../data/chatHistory';
import { ChatView } from './ChatView';
import type { Chat, ChatMessage, User } from '../../types/models';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import { getErrorMessage } from '../../utils/errors';

/** Страница диалогов с историей сообщений и обновлениями через HTTP и WebSocket. */
export class ChatPage {
    private router?: Router;
    private element!: DomRoot;
    private header: Header | null = null;
    private controller = new AbortController();
    private searchTimer?: ReturnType<typeof setTimeout>;
    private searchVersion = 0;
    private pendingDeleteId: number | null = null;
    private socket = new ChatSocket();
    private view!: ChatView;
    private hasOlder = false;
    private historyLoaded = false;
    private unreadAfter?: number;
    // Границу синхронизации сдвигает только загруженная HTTP-история, а не WebSocket.
    private syncedThroughId = 0;
    private historySocket: WebSocket | null = null;
    private lastFullSync = 0;
    private deletedMessages = new Map<number, string>();
    private loadingOlder = false;
    private conversationVersion = 0;
    private chats: Chat[] = [];

    private messages: ChatMessage[] = [];
    private selected: Chat | null = null;
    private replyId: number | null = null;
    private newChat = false;
    private loading = false;
    private sending = false;
    private opening = false;
    private historyVersion = 0;
    private userId = Number(getUserId());
    isDestroyed = false;

    // Сохраняет роутер и создаёт верхнюю панель чата.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;
    }

    /** Создаёт страницу и подключает обработчики действий пользователя. */
    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as HTMLElement;
        this.view = new ChatView(this.element);
        this.element.querySelector('#chatListStatus').append(createLoadingSkeleton('Загрузка чатов', 'rows'));
        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        const options = { signal: this.controller.signal };
        // Принимает обновлённый список диалогов и сверяет выбранный чат.
        window.addEventListener('chat:list', (event: CustomEvent<Chat[]>) => {
            const chats = event.detail;
            const changed = JSON.stringify(this.chats) !== JSON.stringify(chats);
            this.chats = chats;
            if (!this.newChat && (changed || !chats.length)) this.renderList();
            const current = chats.find(/* Находит выбранный чат в обновлённом списке. */ chat => chat.chat_id === this.selected?.chat_id);
            if (!current) return;
            this.selected = current;
            const lastId = this.messages.at(-1)?.message_id || 0;
            if (!this.loading && !this.sending && (current.last_message?.message_id || 0) > lastId) {
                void this.loadHistory();
            } else if (changed) this.readVisible();
        }, options);
        // Применяет удаление сообщения, если открыт его диалог.
        window.addEventListener('chat:deleted', (event: CustomEvent<{chat_id: number; message_id: number}>) => {
            if (event.detail.chat_id === this.selected?.chat_id) this.markDeleted(event.detail.message_id);
        }, options);
        this.element.querySelector('#chatHistory').addEventListener('scroll', this.readVisible, options);
        document.addEventListener('visibilitychange', this.readVisible, options);
        window.addEventListener('resize', this.readVisible, options);
        // Обрабатывает подсказку о сообщении, когда нужный чат уже открыт.
        document.addEventListener('click', (event) => {
            const toast = (event.target as Element).closest<HTMLAnchorElement>('.chat-toast');
            if (toast && toast.href === location.href) {
                const chat = this.chats.find(/* Подбирает чат, указанный в подсказке. */ item => item.chat_id === Number(toast.dataset.chat));
                if (chat) this.select(chat);
                this.scrollToLatest();
            }
        }, options);
        this.element.addEventListener('click', this.onClick, options);
        // Сбрасывает сообщение, выбранное для удаления.
        this.element.querySelector('#chatDeleteDialog').addEventListener('close', () => {
            this.pendingDeleteId = null;
        }, options);
        this.element.querySelector('#chatSearch').addEventListener('input', this.onSearch, options);
        // Обновляет счётчик и кнопку отправки при вводе.
        this.element.querySelector('#chatText').addEventListener('input', () => this.view.updateComposer(this.sending), options);
        // Передаёт отправку сообщения приложению.
        this.element.querySelector('#chatForm').addEventListener('submit', (event) => {
            event.preventDefault();
            this.send();
        }, options);
        // Отправляет по Enter при обычном вводе, сохраняя Shift+Enter для переноса строки.
        this.element.querySelector('#chatText').addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                this.send();
            }
        }, options);
        this.initialize();
        return this.element;
    }

    /** Загружает диалоги и открывает чат или собеседника из URL. */
    private async initialize(): Promise<void> {
        await this.refresh();
        if (this.isDestroyed || this.selected || this.opening) return;
        const params = new URLSearchParams(location.search);
        const chat = this.chats.find(/* Открывает чат из параметра адреса. */ item => item.chat_id === Number(params.get('chat')));
        if (chat) return this.select(chat);
        const userId = Number(params.get('user'));
        if (userId) await this.openUser(userId);
    }

    // Преобразует ошибку в текст для текущей области переписки.
    private showError(error: unknown = ''): void {
        if (this.isDestroyed) return;
        const text = typeof error === 'string' ? error : getErrorMessage(error);
        this.view.showError(text, Boolean(this.selected));
    }

    /** Обновляет список диалогов и историю выбранного чата. */
    private async refresh(): Promise<void> {
        if (this.loading || this.sending || this.isDestroyed) return;
        this.loading = true;
        try {
            await refreshInbox();
            if (this.isDestroyed) return;
            if (this.selected) {
                await this.loadHistory();
            }
        } catch (error: unknown) {
            this.showError(error);
        } finally {
            this.loading = false;
        }
    }

    // Передаёт представлению актуальный список диалогов или найденных пользователей.
    private renderList(users?: User[]): void {
        const query = this.element.querySelector<HTMLInputElement>('#chatSearch').value.trim().toLocaleLowerCase();
        const chats = this.chats.filter(/* Оставляет чаты с совпадениями по имени или логину. */ ({ participant }) =>
            `${participant.name} ${participant.user_tag}`.toLocaleLowerCase().includes(query));
        this.view.renderList(chats, this.selected?.chat_id, this.newChat, this.deletedMessages, users);
    }

    // Обрабатывает ввод поискового запроса с задержкой.
    private onSearch = (): void => {
        clearTimeout(this.searchTimer);
        const version = ++this.searchVersion;
        this.showError();
        if (!this.newChat) { this.renderList(); return; }
        const query = this.element.querySelector<HTMLInputElement>('#chatSearch').value.trim();
        this.element.querySelector('#chatList').replaceChildren();
        if (!query) { this.renderList([]); return; }
        this.element.querySelector('#chatListStatus').replaceChildren(createLoadingSkeleton('Поиск пользователей', 'rows'));
        // Ждём паузу во вводе, чтобы не отправлять запрос на каждый символ.
        this.searchTimer = setTimeout(/* Запускает поиск собеседников для текущей версии запроса. */ () => { this.searchUsers(query, version); }, 300);
    };

    // Загружает подходящих собеседников и отбрасывает устаревший ответ.
    private async searchUsers(query: string, version: number): Promise<void> {
        try {
            const users = await searchChatUsers(query, this.controller.signal);
            // Результаты предыдущего поискового запроса уже неактуальны.
            if (this.isDestroyed || version !== this.searchVersion || !this.newChat) return;
            this.renderList(users.filter(/* Исключает текущего пользователя из результатов поиска. */ (user) => user.user_id !== this.userId));
        } catch (error: unknown) {
            if (!this.isDestroyed && version === this.searchVersion && this.newChat) {
                this.element.querySelector('#chatListStatus').textContent = getErrorMessage(error);
            }
        }
    }

    // Определяет по элементу, какое действие с диалогом или сообщением выбрано.
    private onClick = (event: MouseEvent): void => {
        const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
        if (!target) return;
        if (target.dataset.action === 'message-menu') {
            this.view.toggleMessageMenu(target);
            return;
        }
        if (target.dataset.chat) {
            const chat = this.chats.find(/* Ищет диалог, выбранный в списке. */ (item) => item.chat_id === Number(target.dataset.chat));
            if (chat) this.select(chat);
        } else if (target.dataset.user) this.openUser(Number(target.dataset.user));
        else if (target.dataset.reply) {
            this.replyId = Number(target.dataset.reply);
            this.renderReply();
            this.element.querySelector('#chatText').focus();
        } else if (target.dataset.delete) {
            this.pendingDeleteId = Number(target.dataset.delete);
            this.element.querySelector<HTMLDialogElement>('#chatDeleteDialog').showModal();
        } else if (target.dataset.action === 'cancel-delete') {
            this.pendingDeleteId = null;
            this.element.querySelector<HTMLDialogElement>('#chatDeleteDialog').close();
        } else if (target.dataset.action === 'confirm-delete') {
            const messageId = this.pendingDeleteId;
            this.pendingDeleteId = null;
            this.element.querySelector<HTMLDialogElement>('#chatDeleteDialog').close();
            if (messageId !== null) this.removeMessage(messageId);
        } else if (target.dataset.action === 'older') this.loadOlder();
        else if (target.dataset.action === 'cancel-reply') { this.replyId = null; this.renderReply(); }
        else if (target.dataset.action === 'back') {
            this.historyVersion++;
            this.conversationVersion++;
            this.socket.disconnect();
            this.selected = null;
            this.replyId = null;
            this.router.replaceSearch('');
            this.view.setConversation(null);
            this.showError();
        } else if (target.dataset.action === 'new') {
            this.newChat = !this.newChat;
            this.view.setSearchMode(this.newChat);
            this.onSearch();
            this.element.querySelector('#chatSearch').focus();
        }
    };

    /** Получает диалог с пользователем и переключается на него. */
    private async openUser(userId: number): Promise<void> {
        if (this.opening) return;
        this.opening = true;
        try {
            const chat = await createChat(userId, this.controller.signal);
            if (this.isDestroyed) return;
            if (!this.chats.some(/* Проверяет, присутствует ли выбранный чат в списке. */ (item) => item.chat_id === chat.chat_id)) this.chats.unshift(chat);
            this.newChat = false;
            clearTimeout(this.searchTimer);
            this.searchVersion++;
            this.view.setSearchMode(false);
            this.renderList();
            this.select(chat);
        } catch (error: unknown) { this.showError(error); }
        finally { this.opening = false; }
    }

    /** Сбрасывает состояние переписки и загружает выбранный диалог. */
    private select(chat: Chat): void {
        if (this.selected?.chat_id === chat.chat_id) return this.scrollToLatest();
        this.socket.disconnect();
        this.conversationVersion++;
        this.hasOlder = false;
        this.historyLoaded = false;
        this.syncedThroughId = 0;
        this.historySocket = null;
        this.lastFullSync = 0;
        this.loadingOlder = false;
        this.selected = chat;
        this.unreadAfter = chat.unread_count ? chat.last_read_message_id : undefined;
        this.router.replaceSearch(`?chat=${chat.chat_id}`);
        this.messages = [];
        this.replyId = null;
        this.historyVersion++;
        this.element.querySelector<HTMLTextAreaElement>('#chatText').value = '';
        this.view.updateComposer(this.sending);
        this.view.setConversation(chat.participant);
        this.renderReply();
        if (!this.newChat) this.renderList();
        this.showError();
        this.connectSocket(chat.chat_id);
        this.loadHistory(true).catch(/* Показывает ошибку начальной загрузки переписки. */ (error: unknown) => this.showError(error));
    }

    /** Синхронизирует историю, догружая сообщения, пропущенные между обновлениями. */
    private async loadHistory(forceScroll = false): Promise<void> {
        const chatId = this.selected?.chat_id;
        if (!chatId) return;
        const version = ++this.historyVersion;
        const latestKnownId = this.syncedThroughId;
        const wasLoaded = this.historyLoaded;
        const openSocket = this.socket.connection;
        // После переподключения сверяем также старые страницы. Без сокета делаем это раз в минуту.
        const syncLoadedRange = openSocket !== this.historySocket || (!openSocket && Date.now() - this.lastFullSync >= 60_000);
        const oldestToCheck = syncLoadedRange ? this.messages[0]?.message_id ?? latestKnownId : latestKnownId;
        // Проверяем, что ответ ещё относится к выбранному чату и текущей загрузке.
        const isCurrent = () => !this.isDestroyed && this.selected?.chat_id === chatId && version === this.historyVersion;
        let result: Awaited<ReturnType<typeof syncChatHistory>>;
        try {
            result = await syncChatHistory(chatId, {
                latestKnownId, oldestToCheck, wasLoaded,
                unreadCount: this.selected.unread_count, userId: this.userId,
            }, this.controller.signal, isCurrent);
        } catch (error: unknown) {
            if (isCurrent()) this.showError(error);
            return;
        }
        if (!result || !isCurrent()) return;
        const { messages, newestId } = result;
        const history = this.element.querySelector('#chatHistory');
        const atBottom = history.scrollHeight - history.scrollTop - history.clientHeight < 80;
        const initial = !this.historyLoaded;
        if (initial) this.hasOlder = result.hasOlder;
        this.historyLoaded = true;
        this.historySocket = openSocket;
        if (initial || syncLoadedRange) this.lastFullSync = Date.now();
        this.syncedThroughId = Math.max(latestKnownId, newestId);
        const merged = mergeChatMessages(this.messages, messages, this.deletedMessages);
        const changed = JSON.stringify(this.messages) !== JSON.stringify(merged);
        this.messages = merged;
        if (changed || forceScroll || initial) this.renderMessages();
        // При первом открытии с непрочитанными начинаем просмотр с разделителя.
        const divider = history.querySelector<HTMLElement>('.chat-unread-divider');
        if (initial && divider) {
            history.scrollTop = divider.getBoundingClientRect().top - history.getBoundingClientRect().top + history.scrollTop;
            this.readVisible();
        } else if (initial || forceScroll || atBottom) this.scrollToLatest();
        this.renderReply();
        this.showError();
    }

    // Прокручивает переписку до последней реплики и проверяет прочтение.
    private scrollToLatest(): void {
        const history = this.element.querySelector('#chatHistory');
        history.scrollTop = history.scrollHeight;
        this.readVisible();
    }

    // Помечаем входящие сообщения по последнему видимому сообщению собеседника.
    private readVisible = (): void => {
        const last = this.messages.at(-1);
        if (document.hidden || !this.selected || !last || !this.historyLoaded) return;
        const history = this.element.querySelector('#chatHistory');
        if (!history.clientHeight || !this.selected.unread_count) return;
        const bottom = history.getBoundingClientRect().bottom;
        const rows = history.querySelectorAll('.chat-message');
        for (let i = rows.length - 1; i >= 0; i--) {
            if (rows[i].getBoundingClientRect().bottom <= bottom + 1) {
                const message = this.messages[i];
                if (message && !message.deleted_at && message.author_id !== this.userId) {
                    void markChatRead(message);
                    break;
                }
            }
        }
    };

    // Передаёт историю и границу непрочитанного представлению.
    private renderMessages(): void {
        this.view.renderMessages(this.messages, this.userId, this.hasOlder, this.loadingOlder, this.deletedMessages, this.unreadAfter);
    }

    // Обновляет блок ответа на сообщение и убирает ссылку на удалённую реплику.
    private renderReply(): void {
        if (this.replyId !== null && this.deletedMessages.has(this.replyId)) this.replyId = null;
        this.view.renderReply(this.messages, this.replyId, this.deletedMessages);
    }

    /** Отправляет сообщение и очищает черновик, если пользователь не сменил диалог. */
    private async send(): Promise<void> {
        const input = this.element.querySelector<HTMLTextAreaElement>('#chatText');
        const text = input.value.trim();
        const chatId = this.selected?.chat_id;
        this.view.updateComposer(this.sending);
        if (!chatId || !text || getMessageLength(text) > CHAT_MESSAGE_LIMIT || this.sending) return;
        const version = this.conversationVersion;
        const draft = input.value;
        const replyId = this.replyId;
        this.sending = true;
        this.historyVersion++;
        this.element.querySelector<HTMLButtonElement>('#chatSend').disabled = true;
        input.readOnly = true;
        let sent = false;
        try {
            const message = await sendChatMessage(chatId, text, replyId, this.controller.signal);
            sent = true;
            if (this.isDestroyed) return;
            // Поздний ответ не должен менять черновик после переключения диалога.
            if (this.selected?.chat_id === chatId && version === this.conversationVersion) {
                if (input.value === draft && this.replyId === replyId) {
                    input.value = '';
                    this.replyId = null;
                }
                this.renderReply();
                this.historyVersion++;
                this.messages = mergeChatMessages(this.messages, [message], this.deletedMessages);
                this.renderMessages();
                this.scrollToLatest();
                this.showError();
            }
        } catch (error: unknown) {
            if (version === this.conversationVersion) this.showError(error);
        } finally {
            this.sending = false;
            if (!this.isDestroyed) {
                input.readOnly = false;
                this.view.updateComposer(this.sending);
                if (sent) this.refresh();
            }
        }
    }

    /** Удаляет сообщение на сервере и заменяет его текст заглушкой. */
    private async removeMessage(messageId: number): Promise<void> {
        const chatId = this.selected?.chat_id;
        const version = this.conversationVersion;
        if (!chatId) return;
        this.historyVersion++;
        try {
            await deleteChatMessage(chatId, messageId, this.controller.signal);
            if (this.isDestroyed || version !== this.conversationVersion) return;
            this.historyVersion++;
            this.markDeleted(messageId);
            this.showError();
            this.refresh();
        } catch (error: unknown) {
            if (version === this.conversationVersion) this.showError(error);
        }
    }

    // Запоминает удаление и обновляет историю, ответ и список диалогов.
    private markDeleted(messageId: number, deletedAt = new Date().toISOString()): void {
        this.deletedMessages.set(messageId, deletedAt);
        this.messages = mergeChatMessages(this.messages, [], this.deletedMessages);
        this.renderMessages();
        this.renderReply();
        if (!this.newChat) this.renderList();
    }

    /** Подгружает предыдущую страницу истории, сохраняя положение прокрутки. */
    private async loadOlder(): Promise<void> {
        const chatId = this.selected?.chat_id;
        const beforeId = this.messages[0]?.message_id;
        if (!chatId || !beforeId || this.loadingOlder || !this.hasOlder) return;
        const version = this.conversationVersion;
        this.loadingOlder = true;
        this.renderMessages();
        try {
            const messages = await fetchChatMessages(chatId, this.controller.signal, beforeId);
            if (this.isDestroyed || version !== this.conversationVersion) return;
            const history = this.element.querySelector('#chatHistory');
            const height = history.scrollHeight;
            const top = history.scrollTop;
            this.hasOlder = messages.length === CHAT_PAGE_SIZE;
            this.messages = mergeChatMessages(this.messages, messages, this.deletedMessages);
            this.loadingOlder = false;
            this.renderMessages();
            // Компенсируем высоту добавленных сверху сообщений.
            history.scrollTop = top + history.scrollHeight - height;
        } catch (error: unknown) {
            if (version === this.conversationVersion) this.showError(error);
        } finally {
            if (!this.isDestroyed && version === this.conversationVersion) {
                this.loadingOlder = false;
                const button = this.element.querySelector<HTMLButtonElement>('[data-action="older"]');
                if (button) { button.disabled = false; button.textContent = 'Загрузить предыдущие сообщения'; }
            }
        }
    }

    // Новые сообщения подмешиваем в историю, а при подключении догружаем пропущенные.
    private connectSocket(chatId: number): void {
        this.socket.connect(chatId, {
            // Восстанавливает историю после открытия сокета.
            onOpen: () => { this.loadHistory().catch(/* Показывает ошибку догрузки после открытия сокета. */ (error: unknown) => this.showError(error)); },
            // Вставляет входящее сообщение и обновляет список чатов.
            onMessage: (message) => {
                const history = this.element.querySelector('#chatHistory');
                const atBottom = history.scrollHeight - history.scrollTop - history.clientHeight < 80;
                this.messages = mergeChatMessages(this.messages, [message], this.deletedMessages);
                this.renderMessages();
                this.renderReply();
                if (atBottom) this.scrollToLatest();
                this.refresh();
            },
            // Применяет удаление из сокета к локальной истории.
            onDelete: (messageId, deletedAt) => {
                if (!this.deletedMessages.has(messageId)) this.markDeleted(messageId, deletedAt);
                this.refresh();
            },
            // Показывает текст ошибки сокета в интерфейсе переписки.
            onError: (message) => this.showError(message),
            // Обновляет данные при ошибке разбора события сокета.
            onInvalidMessage: () => { this.refresh(); },
        });
    }

    // Обновляет верхнюю панель при смене состояния входа.
    refreshHeader(): void { this.header?.refresh(); }

    /** Останавливает таймеры, закрывает соединение и отменяет запросы и обработчики. */
    destroy(): void {
        this.isDestroyed = true;
        clearTimeout(this.searchTimer);
        this.socket.disconnect();
        this.controller.abort();
        this.header?.destroy();
        this.header = null;
    }
}
