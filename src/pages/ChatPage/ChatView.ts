import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
// Отрисовка диалогов, сообщений, ответов и превью ссылок в чате.
import type { Chat, ChatMessage, User } from '../../types/models';
import type { DomRoot } from '../../types/dom';
import { hasUnread } from '../../data/chatInbox';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl, resolveImageUrl } from '../../utils/images';
import { CHAT_MESSAGE_LIMIT, getMessageLength } from '../../data/chatMessage';
import { fetchPinById } from '../../api/pins';
import { fetchBoardById } from '../../api/boards';

// Распознаёт ссылку на пин или доску в тексте сообщения.
function sharedResource(body: string) {
    const text = body.trim();
    const path = text.startsWith(location.origin + '/') ? text.slice(location.origin.length) : text;
    const match = /^\/(pin|board)\/([1-9]\d*)\/?$/.exec(path);
    if (!match) return;
    return { isBoard: match[1] === 'board', id: match[2], href: `/${match[1]}/${match[2]}` };
}

type ResourcePreview = { name?: string | null; image?: string | null };

// Запрашивает название и изображение для карточки ссылки.
async function fetchResourcePreview(resource: NonNullable<ReturnType<typeof sharedResource>>): Promise<ResourcePreview | null> {
    if (resource.isBoard) {
        const board = await fetchBoardById(resource.id);
        if (board.entry_status !== 0) return null;
        return {
            name: board.name,
            image: board.avatar_img_url || board.preview_images?.[0] || board.pins?.[0]?.image_url,
        };
    }
    const pin = await fetchPinById(resource.id);
    return { name: pin.name, image: pin.image_url };
}

// Подбирает короткий текст сообщения для списка диалогов.
function previewText(message: ChatMessage): string {
    const resource = sharedResource(message.body);
    if (!resource) return message.body;
    return resource.isBoard ? 'Доска' : 'Пин';
}

export class ChatView {
    // Переиспользуем запросы превью для повторяющихся ссылок на одну публикацию.
    private resourcePreviews = new Map<string, Promise<ResourcePreview | null>>();

    // Получает корневой элемент разметки чата.
    constructor(private readonly element: DomRoot) {}

    // Показывает данные собеседника и переключает состояние области переписки.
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
        this.element.querySelector('#chatHistory').replaceChildren(createLoadingSkeleton('Загрузка сообщений', 'rows'));
    }

    // Открывает меню выбранного сообщения или закрывает его повторным нажатием.
    toggleMessageMenu(target: HTMLButtonElement): void {
        const menu = target.parentElement?.querySelector<HTMLElement>('.chat-message-menu-list');
        const shouldOpen = Boolean(menu?.hidden);

        // Скрывает ранее открытые меню сообщений.
        this.element.querySelectorAll<HTMLElement>('.chat-message-menu-list').forEach((item) => {
            item.hidden = true;
        });
        // Сбрасывает состояние кнопок меню сообщений.
        this.element.querySelectorAll<HTMLButtonElement>('.chat-message-menu-toggle').forEach((item) => {
            item.setAttribute('aria-expanded', 'false');
        });

        if (menu && shouldOpen) {
            menu.hidden = false;
            target.setAttribute('aria-expanded', 'true');
        }
    }

    // Переключает поле поиска между диалогами и новыми собеседниками.
    setSearchMode(newChat: boolean): void {
        this.element.querySelector('[data-action="new"]').textContent = newChat ? 'К диалогам' : 'Новый чат';
        const input = this.element.querySelector<HTMLInputElement>('#chatSearch');
        input.value = '';
        input.placeholder = newChat ? 'Имя или логин пользователя' : 'Поиск чатов';
    }

    // Показывает ошибку в области списка или переписки.
    showError(text: string, conversationSelected: boolean): void {
        const error = this.element.querySelector('#chatError');
        error.textContent = text;
        error.hidden = !text;
        // На мобильном список и переписка показаны по отдельности.
        if (text && !conversationSelected) this.element.querySelector('#chatListStatus').textContent = text;
    }

    // Создаёт элемент аватара собеседника с запасным изображением.
    private avatar(user: User): HTMLImageElement {
        const image = document.createElement('img');
        image.className = 'chat-avatar';
        image.src = resolveAvatarUrl(user.avatar_url);
        image.alt = '';
        // Подставляет стандартный аватар собеседника.
        image.addEventListener('error', () => { image.src = DEFAULT_AVATAR_URL; }, { once: true });
        return image;
    }

    // В зависимости от режима отрисовываем список чатов или найденных собеседников.
    renderList(chats: Chat[], selectedChatId: number | undefined, newChat: boolean, deletedMessages: ReadonlyMap<number, string>, users?: User[]): void {
        const list = this.element.querySelector('#chatList');
        list.replaceChildren();

        const query = this.element.querySelector<HTMLInputElement>('#chatSearch').value.trim().toLocaleLowerCase();
        const entries = users || chats.map(/* Достаёт собеседников для строк диалогов. */ (chat) => chat.participant);
        // Создаёт строку диалога или найденного пользователя.
        entries.forEach((user, index) => {
            const chat = users ? undefined : chats[index];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chat-list-item';
            if (chat) {
                button.dataset.chat = String(chat.chat_id);
                if (hasUnread(chat)) {
                    button.setAttribute('data-unread', '');
                    button.dataset.unread = String(chat.unread_count);
                    button.setAttribute('aria-description', `Непрочитанных сообщений — ${chat.unread_count}`);
                }
                button.setAttribute('aria-current', String(selectedChatId === chat.chat_id));
            } else button.dataset.user = String(user.user_id);
            const copy = document.createElement('span');
            copy.className = 'chat-list-copy';
            const name = document.createElement('strong');
            name.textContent = user.name || user.user_tag;
            const preview = document.createElement('span');
            const lastMessage = chat?.last_message;
            const previewMessage = lastMessage && !this.isDeleted(lastMessage, deletedMessages) ? lastMessage : undefined;
            preview.textContent = chat ? (previewMessage ? previewText(previewMessage) : 'Начните переписку') : `@${user.user_tag}`;
            copy.append(name, preview);
            button.append(this.avatar(user), copy);
            if (previewMessage) {
                const time = document.createElement('time');
                time.className = 'chat-list-time';
                time.dateTime = previewMessage.created_at;
                time.textContent = new Date(previewMessage.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
                button.append(time);
            }
            list.append(button);
        });
        this.element.querySelector('#chatListStatus').textContent = entries.length ? '' : newChat
            ? (query ? 'Пользователи не найдены' : 'Введите имя или логин пользователя')
            : (query ? 'Чаты не найдены' : 'Начните разговор с кнопки «Новый чат»');
    }

    // Собирает содержимое сообщения из обычного текста или ссылки с превью.
    private messageContent(message: ChatMessage): HTMLElement {
        const resource = sharedResource(message.body);
        if (!resource) {
            const text = document.createElement('p');
            text.className = 'chat-message-text';
            text.textContent = message.body;
            return text;
        }

        const link = document.createElement('a');
        link.className = 'chat-share-card';
        link.href = resource.href;
        const title = document.createElement('strong');
        title.textContent = resource.isBoard ? 'Открыть доску' : 'Открыть пин';
        link.append(title);

        let preview = this.resourcePreviews.get(resource.href);
        if (!preview) {
            preview = fetchResourcePreview(resource).catch(/* Очищает неудачное превью, чтобы разрешить повторную загрузку. */ (): null => {
                this.resourcePreviews.delete(resource.href);
                return null;
            });
            this.resourcePreviews.set(resource.href, preview);
        }
        void preview.then(/* Обновляет ещё видимую карточку ссылки после загрузки превью. */ data => {
            if (!data || !link.isConnected) return;
            if (data.name) title.textContent = data.name;
            const src = resolveImageUrl(data.image);
            if (!src) return;
            const image = document.createElement('img');
            image.alt = '';
            image.width = 56;
            image.height = 56;
            image.loading = 'lazy';
            // Убирает пустое превью, если картинка недоступна.
            image.addEventListener('error', () => image.remove(), { once: true });
            image.src = src;
            link.prepend(image);
        });
        return link;
    }

    // Проверяет, удалено ли сообщение по данным сервера или локальной отметке.
    private isDeleted(message: ChatMessage, deletedMessages: ReadonlyMap<number, string>): boolean {
        return Boolean(message.deleted_at) || deletedMessages.has(message.message_id);
    }

    // Отрисовывает историю, разделитель непрочитанного и кнопку подгрузки.
    renderMessages(messages: ChatMessage[], userId: number, hasOlder: boolean, loadingOlder: boolean, deletedMessages: ReadonlyMap<number, string>, unreadAfter?: number): void {
        const history = this.element.querySelector('#chatHistory');
        const scrollTop = history.scrollTop;
        history.replaceChildren();
        if (hasOlder) {
            const older = document.createElement('button');
            older.type = 'button';
            older.dataset.action = 'older';
            older.textContent = loadingOlder ? 'Загружаем…' : 'Загрузить предыдущие сообщения';
            older.disabled = loadingOlder;
            history.append(older);
        }
        let previousDate = '';
        // Готовит видимые реплики с учётом дат и ответов.
        messages.forEach((message) => {
            if (this.isDeleted(message, deletedMessages)) return;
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
            if (unreadAfter !== undefined && !own && message.message_id > unreadAfter) {
                const divider = document.createElement('div');
                divider.className = 'chat-unread-divider';
                divider.textContent = 'Новые сообщения';
                history.append(divider);
                unreadAfter = undefined;
            }
            const article = document.createElement('article');
            article.className = `chat-message${own ? ' chat-message--own' : ''}`;
            article.setAttribute('aria-label', own ? 'Ваше сообщение' : 'Сообщение собеседника');
            if (message.related_to) {
                const original = messages.find(/* Находит исходное сообщение для цитаты. */ (item) => item.message_id === message.related_to);
                const quote = document.createElement('blockquote');
                const deleted = deletedMessages.has(message.related_to) || (original && this.isDeleted(original, deletedMessages));
                quote.textContent = deleted ? 'Сообщение удалено' : (original ? previewText(original) : 'Сообщение недоступно');
                article.append(quote);
            }

            const topLine = document.createElement('div');
            topLine.className = 'chat-message-topline';

            const time = document.createElement('time');
            time.className = 'chat-message-time';
            time.dateTime = message.created_at;
            time.textContent = date.toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit'
            });

            topLine.append(this.messageContent(message), time);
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

    // Показывает цитату сообщения, на которое пользователь отвечает.
    renderReply(messages: ChatMessage[], replyId: number | null, deletedMessages: ReadonlyMap<number, string>): void {
        const message = messages.find(/* Ищет сообщение, на которое пользователь отвечает. */ (item) => item.message_id === replyId);
        const visible = message && !this.isDeleted(message, deletedMessages);
        this.element.querySelector('#chatReply').hidden = !visible;
        this.element.querySelector('#chatReplyText').textContent = visible ? `Ответ: ${previewText(message)}` : '';
    }

    // Обновляет состояние поля, счётчика и кнопки отправки сообщения.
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
