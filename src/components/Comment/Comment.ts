// Подготовка текста, аватара и доступных действий для комментария.
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';
import template from './Comment.hbs';
import type { Comment } from '../../types/models';

interface CommentOptions {
    userId: string | null;
    pinOwner: string;
    admin: boolean;
    parentName?: string;
    replies: number;
    expanded: boolean;
}

// Собирает элемент комментария с учётом авторства и прав на действия.
export function renderComment(comment: Comment, options: CommentOptions) {
    const { userId, pinOwner } = options;
    const mine = String(comment.author_id) === userId;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({
        ...comment,
        ...options,
        avatar: resolveAvatarUrl(comment.author_avatar_url),
        time: new Date(comment.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        canReply: Boolean(userId),
        pinAuthor: String(comment.author_id) === pinOwner,
        name: comment.author_name || comment.author_tag || 'Пользователь',
        canEdit: mine,
        canDelete: mine || options.admin,
        edited: comment.updated_at !== comment.created_at,
    });
    const image = wrapper.querySelector('img');
    // Подставляет стандартный аватар при ошибке загрузки.
    image.addEventListener('error', () => { image.src = DEFAULT_AVATAR_URL; }, { once: true });
    return wrapper.firstElementChild as HTMLElement;
}
