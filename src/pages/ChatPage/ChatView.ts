import type { Chat, ChatMessage, User } from '../../types/models';
import type { DomRoot } from '../../types/dom';
import { hasUnread } from '../../data/chatInbox';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';
import { CHAT_MESSAGE_LIMIT, getMessageLength } from '../../data/chatMessage';

export class ChatView {
    constructor(private readonly element: DomRoot) {}

    setConversation(participant: User | null): void {
        const selected = Boolean(participant);
        this.element.classList.toggle('chat-page--selected', selected);
        this.element.querySelector('#chatEmpty').hidden = selected;
        this.element.querySelector('#chatHeading').hidden = !selected;
        this.element.querySelector('#chatHistory').hidden = !selected;
        this.element.querySelector('#chatForm').hidden = !selected;
        if (!participant) return;

        const link = this.element.querySelector<HTMLAnchorElement>('#chatParticipant');
        link.href = `/profile/${participant.user_id}`;
        link.replaceChildren(this.avatar(participant), document.createTextNode(participant.name || participant.user_tag));
        this.element.querySelector('#chatHistory').textContent = 'Загружаем сообщения…';
    }

    toggleMessageMenu(target: HTMLButtonElement): void {
        const menu = target.parentElement?.querySelector<HTMLElement>('.chat-message-menu-list');
        const shouldOpen = Boolean(menu?.hidden);

        this.element.querySelectorAll<HTMLElement>('.chat-message-menu-list').forEach((item) => {
            item.hidden = true;
        });
        this.element.querySelectorAll<HTMLButtonElement>('.chat-message-menu-toggle').forEach((item) => {
            item.setAttribute('aria-expanded', 'false');
        });

        if (menu && shouldOpen) {
            menu.hidden = false;
            target.setAttribute('aria-expanded', 'true');
        }
    }

    setSearchMode(newChat: boolean): void {
        this.element.querySelector('[data-action="new"]').textContent = newChat ? 'К диалогам' : 'Новый чат';
        const input = this.element.querySelector<HTMLInputElement>('#chatSearch');
        input.value = '';
        input.placeholder = newChat ? 'Имя или логин пользователя' : 'Поиск чатов';
    }

    showError(text: string, conversationSelected: boolean): void {
        const error = this.element.querySelector('#chatError');
        error.textContent = text;
        error.hidden = !text;
        // На мобильном список и переписка показаны по отдельности.
        if (text && !conversationSelected) this.element.querySelector('#chatListStatus').textContent = text;
    }

    private avatar(user: User): HTMLImageElement {
        const image = document.createElement('img');
        image.className = 'chat-avatar';
        image.src = resolveAvatarUrl(user.avatar_url);
        image.alt = '';
        image.addEventListener('error', () => { image.src = DEFAULT_AVATAR_URL; }, { once: true });
        return image;
    }

    renderList(chats: Chat[], selectedChatId: number | undefined, newChat: boolean, deletedMessages: ReadonlyMap<number, string>, users?: User[]): void {
        const list = this.element.querySelector('#chatList');
        list.replaceChildren();

        const query = this.element.querySelector<HTMLInputElement>('#chatSearch').value.trim().toLocaleLowerCase();
        const entries = users || chats.map((chat) => chat.participant);
        entries.forEach((user, index) => {
            const chat = users ? undefined : chats[index];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chat-list-item';
            if (chat) {
                button.dataset.chat = String(chat.chat_id);
                if (hasUnread(chat)) {
                    button.setAttribute('data-unread', '');
                    button.setAttribute('aria-description', 'Есть непрочитанные сообщения');
                }
                button.setAttribute('aria-current', String(selectedChatId === chat.chat_id));
            } else button.dataset.user = String(user.user_id);
            const copy = document.createElement('span');
            copy.className = 'chat-list-copy';
            const name = document.createElement('strong');
            name.textContent = user.name || user.user_tag;
            const preview = document.createElement('span');
            preview.textContent = chat ? (chat.last_message ? this.messageText(chat.last_message, deletedMessages) : 'Начните переписку') : `@${user.user_tag}`;
            copy.append(name, preview);
            button.append(this.avatar(user), copy);
            if (chat?.last_message) {
                const time = document.createElement('time');
                time.className = 'chat-list-time';
                time.dateTime = chat.last_message.created_at;
                time.textContent = new Date(chat.last_message.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
                button.append(time);
            }
            list.append(button);
        });
        this.element.querySelector('#chatListStatus').textContent = entries.length ? '' : newChat
            ? (query ? 'Пользователи не найдены' : 'Введите имя или логин пользователя')
            : (query ? 'Чаты не найдены' : 'Начните разговор с кнопки «Новый чат»');
    }

    private messageText(message: ChatMessage, deletedMessages: ReadonlyMap<number, string>): string {
        return message.deleted_at || deletedMessages.has(message.message_id) ? 'Сообщение удалено' : message.body;
    }

    renderMessages(messages: ChatMessage[], userId: number, hasOlder: boolean, loadingOlder: boolean, deletedMessages: ReadonlyMap<number, string>): void {
        const history = this.element.querySelector('#chatHistory');
        const scrollTop = history.scrollTop;
        history.replaceChildren();
        if (!messages.length) {
            return;
        }
        if (hasOlder) {
            const older = document.createElement('button');
            older.type = 'button';
            older.dataset.action = 'older';
            older.textContent = loadingOlder ? 'Загружаем…' : 'Загрузить предыдущие сообщения';
            older.disabled = loadingOlder;
            history.append(older);
        }
        let previousDate = '';
        messages.forEach((message) => {
            const date = new Date(message.created_at);
            const label = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
            if (label !== previousDate) {
                const divider = document.createElement('p');
                divider.className = 'chat-date';
                divider.textContent = label;
                history.append(divider);
                previousDate = label;
            }
            const own = message.author_id === userId;
            const article = document.createElement('article');
            article.className = `chat-message${own ? ' chat-message--own' : ''}`;
            article.setAttribute('aria-label', own ? 'Ваше сообщение' : 'Сообщение собеседника');
            if (message.related_to && !message.deleted_at) {
                const quote = document.createElement('blockquote');
                const original = messages.find((item) => item.message_id === message.related_to);
                quote.textContent = original ? this.messageText(original, deletedMessages) : 'Сообщение недоступно';
                article.append(quote);
            }

            const topLine = document.createElement('div');
            topLine.className = 'chat-message-topline';

            const text = document.createElement('p');
            text.className = 'chat-message-text';
            text.textContent = this.messageText(message, deletedMessages);

            const time = document.createElement('time');
            time.className = 'chat-message-time';
            time.dateTime = message.created_at;
            time.textContent = date.toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit'
            });

            topLine.append(text, time);
            article.append(topLine);

            if (!message.deleted_at) {
                const menuWrapper = document.createElement('div');
                menuWrapper.className = 'chat-message-menu';

                const toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.className = 'chat-message-menu-toggle';
                toggle.dataset.action = 'message-menu';
                toggle.setAttribute('aria-label', 'Действия с сообщением');
                toggle.setAttribute('aria-expanded', 'false');
                toggle.textContent = '⋯';

                const menu = document.createElement('div');
                menu.className = 'chat-message-menu-list';
                menu.hidden = true;

                const reply = document.createElement('button');
                reply.type = 'button';
                reply.textContent = 'Ответить';
                reply.dataset.reply = String(message.message_id);
                menu.append(reply);

                if (own) {
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.textContent = 'Удалить';
                    remove.title = 'Удалить для обоих участников';
                    remove.dataset.delete = String(message.message_id);
                    menu.append(remove);
                }

                menuWrapper.append(toggle, menu);
                article.append(menuWrapper);
            }

            history.append(article);
        });
        history.scrollTop = scrollTop;
    }

    renderReply(messages: ChatMessage[], replyId: number | null, deletedMessages: ReadonlyMap<number, string>): void {
        this.element.querySelector('#chatReply').hidden = replyId === null;
        const message = messages.find((item) => item.message_id === replyId);
        this.element.querySelector('#chatReplyText').textContent = message ? `Ответ: ${this.messageText(message, deletedMessages)}` : '';
    }

    updateComposer(sending: boolean): void {
        const input = this.element.querySelector<HTMLTextAreaElement>('#chatText');
        const length = getMessageLength(input.value);
        const tooLong = length > CHAT_MESSAGE_LIMIT;
        this.element.querySelector('#chatLength').textContent = `${length} / ${CHAT_MESSAGE_LIMIT}`;
        this.element.querySelector('#chatLengthError').hidden = !tooLong;
        input.setAttribute('aria-invalid', String(tooLong));
        this.element.querySelector<HTMLButtonElement>('#chatSend').disabled = sending || !length || tooLong;
    }

}
