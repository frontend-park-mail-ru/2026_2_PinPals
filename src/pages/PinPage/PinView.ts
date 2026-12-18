import { Comment as CommentComponent } from '../../components/Comment/Comment';
import type { DomRoot } from '../../types/dom';
import type { Comment, LikeStatistics, Pin } from '../../types/models';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl, resolveImageUrl } from '../../utils/images';

export class PinView {
    constructor(private readonly element: DomRoot, private readonly mobileLayout: MediaQueryList, private readonly pinId: string) {}

    /** Заполняет основной блок данными пина. */
    renderPin(pin: Pin, isMyPin: boolean, viewerName: string | null, viewerAvatar: string | null): void {
        const img = this.element.querySelector<HTMLImageElement>('#pinMainImage');
        img.src = resolveImageUrl(pin.image_url);
        img.alt = pin.name || 'Пин';
        img.onerror = () => img.classList.add('pin-main-image--failed');

        const title = this.element.querySelector('#pinTitle');
        const name = pin.name || '';
        if (name && !/^pin\s*#?\s*\d+$/i.test(name.trim())) {
            title.textContent = name;
            title.hidden = false;
        } else {
            title.hidden = true;
        }

        const description = this.element.querySelector('#pinDescription');
        description.textContent = pin.description || '';
        description.hidden = !pin.description;

        const author = pin.author;
        const authorId = author?.user_id || pin.creator_id;
        for (const link of this.element.querySelectorAll<HTMLAnchorElement>('#pinChatLink')) {
            link.hidden = isMyPin || !authorId;
            if (authorId) link.href = `/chats?user=${encodeURIComponent(authorId)}`;
        }
        const editPinAction = this.element.querySelector<HTMLButtonElement>('[data-action="edit-pin"]');
        const deletePinAction = this.element.querySelector<HTMLButtonElement>('[data-action="delete-pin"]');

        if (editPinAction) editPinAction.hidden = !isMyPin;
        if (deletePinAction) deletePinAction.hidden = !isMyPin;
        const sheetEdit = this.element.querySelector<HTMLButtonElement>('[data-action="sheet-edit"]');
        const sheetDelete = this.element.querySelector<HTMLButtonElement>('[data-action="sheet-delete"]');

        if (sheetEdit) sheetEdit.hidden = !isMyPin;
        if (sheetDelete) sheetDelete.hidden = !isMyPin;
        const authorName = author?.name?.trim() || author?.user_tag?.trim()
            || (isMyPin ? (viewerName || 'Вы') : 'Автор пина');
        this.element.querySelector('#pinAuthorName').textContent = authorName;
        if (authorId) {
            const profileUrl = isMyPin ? '/profile'
                : `/profile/${encodeURIComponent(authorId)}?pinId=${encodeURIComponent(this.pinId)}`;
            this.element.querySelector<HTMLAnchorElement>('#pinAuthorName').href = profileUrl;
            this.element.querySelector<HTMLAnchorElement>('#pinAuthorAvatar').href = profileUrl;
        }

        const avatar = this.element.querySelector('#pinAuthorAvatar');
        const avatarUrl = author ? author.avatar_url : (isMyPin ? viewerAvatar : '');
        avatar.replaceChildren();
        const avatarImage = document.createElement('img');
        avatarImage.src = resolveAvatarUrl(avatarUrl);
        avatarImage.alt = '';
        avatarImage.addEventListener('error', () => { avatarImage.src = DEFAULT_AVATAR_URL; }, { once: true });
        avatar.append(avatarImage);
        avatar.classList.add('pin-author-avatar--image');


        this.element.querySelector('#pinLoading').hidden = true;
        this.element.querySelector('#pinLayout').hidden = false;
    }

    setupMobileDialogs(signal: AbortSignal) {
        const commentsDialog = this.element.querySelector<HTMLDialogElement>('#pinCommentsDialog');
        const moreDialog = this.element.querySelector<HTMLDialogElement>('#pinMoreDialog');
        const comments = this.element.querySelector('.pin-comments');
        const inlinePanel = comments.parentElement;

        // Переносим ту же форму, чтобы при повороте экрана сохранился черновик.
        const updateLayout = () => {
            if (this.mobileLayout.matches) {
                this.element.querySelector<HTMLDialogElement>('#pinEditModal').close();
                commentsDialog.append(comments);
            } else {
                commentsDialog.close();
                moreDialog.close();
                inlinePanel.append(comments);
            }
        };
        updateLayout();
        this.mobileLayout.addEventListener('change', updateLayout, { signal: signal });

        this.element.querySelector('[data-action="comments"]').addEventListener('click', () => commentsDialog.showModal());
        this.element.querySelector('[data-action="more"]').addEventListener('click', () => moreDialog.showModal());
        for (const dialog of [commentsDialog, moreDialog]) {
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const bounds = dialog.getBoundingClientRect();
                if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) {
                    dialog.close();
                }
            });
        }
    }

    showEditMessage(message: string): void {
        const element = this.element?.querySelector('#pinEditMessage');
        if (!element) return;
        element.textContent = message;
        element.hidden = !message;
    }

    /** Обновляет кнопку лайка по данным сервера. */
    updateLike(interactions: Pick<LikeStatistics, 'is_liked' | 'likes_count'>): void {
        const button = this.element?.querySelector<HTMLButtonElement>('[data-action="like"]');
        if (!button) return;
        button.classList.toggle('is-active', Boolean(interactions.is_liked));
        button.querySelector('[data-like-count]').textContent = String(interactions.likes_count || 0);
        button.setAttribute('aria-pressed', String(Boolean(interactions.is_liked)));
    }

    /** Отрисовывает комментарии, полученные с сервера. */
    renderComments(comments: Comment[]): void {
        const list = this.element?.querySelector('#pinCommentsList');
        if (!list) return;
        list.replaceChildren();

        comments.forEach((comment) => {
            list.append(new CommentComponent({
                author: comment.author || 'Пользователь',
                text: comment.text || '',
            }).render());
        });
        if (!comments.length) this.renderCommentsMessage('Оставьте первый комментарий', 0);
        this.element.querySelector('#pinCommentsCount').textContent = String(comments.length);
    }

    /** Показывает сообщение под заголовком комментариев. */
    renderCommentsMessage(message: string, commentCount: number): void {
        const list = this.element?.querySelector('#pinCommentsList');
        if (!list) return;
        list.replaceChildren();
        const state = document.createElement('p');
        state.className = 'pin-comments-empty';
        state.textContent = message;
        list.append(state);
        const count = this.element.querySelector('#pinCommentsCount');
        if (count) count.textContent = String(commentCount);
    }

    /** Отключает отправку комментариев, если соответствующего API нет. */
    setCommentComposerEnabled(enabled: boolean): void {
        const input = this.element?.querySelector<HTMLInputElement>('#pinCommentInput');
        if (input) {
            input.disabled = !enabled;
            input.placeholder = enabled ? 'Добавьте комментарий' : 'Комментарии пока недоступны';
        }
        this.updateCommentButton();
    }

    updateCommentButton(): void {
        const input = this.element?.querySelector<HTMLInputElement>('#pinCommentInput');
        const button = this.element?.querySelector<HTMLButtonElement>('#pinCommentForm button[type="submit"]');
        if (input && button) button.disabled = input.disabled || !input.value.trim();
    }

    /** Показывает сообщение о результате действия. */
    showActionMessage(message: string): void {
        const element = this.element?.querySelector('#pinActionMessage');
        if (!element) return;
        element.textContent = message;
        element.hidden = !message;
    }

}
