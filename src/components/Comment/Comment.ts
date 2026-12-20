import template from './Comment.hbs';
import type { Comment } from '../../types/models';

export function renderComment(comment: Comment, userId: string | null, pinOwner: string) {
    const mine = String(comment.author_id) === userId;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({
        ...comment,
        name: comment.author_name || comment.author_tag || 'Пользователь',
        canEdit: mine,
        canDelete: mine || pinOwner === userId,
        edited: comment.updated_at !== comment.created_at,
    });
    return wrapper.firstElementChild as HTMLElement;
}
