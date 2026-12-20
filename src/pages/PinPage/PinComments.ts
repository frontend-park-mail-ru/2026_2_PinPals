import { createComment, deleteComment, fetchComments, updateComment } from '../../api/social';
import { renderComment } from '../../components/Comment/Comment';
import { confirmAction } from '../../components/Modal/confirmAction';
import { getUserId, isAuthenticated } from '../../data/session';
import type { DomRoot } from '../../types/dom';
import type { Comment } from '../../types/models';

export class PinComments {
    private items: Comment[] = [];
    private beforeId?: number;
    private editing?: number;
    private busy = false;
    private loadFailed = false;
    private list: HTMLElement;
    private input: HTMLInputElement;
    private submit: HTMLButtonElement;
    private cancel: HTMLButtonElement;
    private error: HTMLElement;

    constructor(private root: DomRoot, private pinId: string, private owner: string, private signal: AbortSignal) {
        this.list = root.querySelector('#pinCommentsList');
        this.input = root.querySelector('#pinCommentInput');
        this.submit = root.querySelector('#pinCommentForm button');
        this.cancel = root.querySelector('#cancelCommentEdit');
        this.error = root.querySelector('#pinCommentError');
        this.list.addEventListener('click', event => this.handleClick(event));
        this.input.addEventListener('input', () => this.updateForm());
        this.cancel.addEventListener('click', () => this.edit());
        root.querySelector('#pinCommentForm').addEventListener('submit', event => {
            event.preventDefault();
            void this.save();
        });
        window.addEventListener('app:session-changed', () => {
            this.edit();
            this.render();
        }, { signal });
        this.updateForm();
    }

    async load() {
        if (this.busy) return;
        this.busy = true;
        this.updateForm();
        this.showError('');
        const target = Number(new URLSearchParams(location.search).get('comment'));
        const initial = !this.beforeId;
        if (initial && target && window.matchMedia('(max-width: 1024px)').matches) {
            this.root.querySelector<HTMLDialogElement>('#pinCommentsDialog').showModal();
        }
        try {
            // Список идёт от новых к старым. По ссылке из уведомления доходим до нужной страницы.
            do {
                const page = await fetchComments(this.pinId, this.beforeId);
                if (this.signal.aborted) return;
                this.loadFailed = false;
                this.items.push(...page.items);
                this.beforeId = page.next_before_id;
            } while (initial && target > 0 && this.beforeId && this.beforeId > target);
            this.render();
            if (initial && target) {
                const selected = this.list.querySelector(`[data-comment-id="${target}"]`);
                if (selected) selected.scrollIntoView({ block: 'nearest' });
                else this.showError('Этот комментарий больше недоступен');
            }
        } catch {
            this.loadFailed = true;
            this.render();
            this.showError('Не удалось загрузить комментарии');
        } finally {
            this.busy = false;
            this.updateForm();
        }
    }

    private render() {
        const user = getUserId();
        const target = new URLSearchParams(location.search).get('comment');
        const scrollTop = this.list.scrollTop;
        this.list.replaceChildren();
        for (const item of this.items) {
            const row = renderComment(item, user, this.owner);
            if (String(item.id) === target) row.classList.add('pin-comment--selected');
            this.list.append(row);
        }
        if (!this.items.length && !this.loadFailed) {
            this.list.innerHTML = '<p class="pin-comments-empty">Комментариев пока нет</p>';
        }
        if (this.beforeId || this.loadFailed) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'comment-link';
            more.dataset.action = 'more';
            more.textContent = this.loadFailed ? 'Повторить' : 'Показать ещё';
            this.list.append(more);
        }
        this.list.scrollTop = scrollTop;
        this.root.querySelector('#pinCommentsCount').textContent = this.items.length + (this.beforeId ? '+' : '');
    }

    private updateForm() {
        const guest = !isAuthenticated();
        this.root.querySelector('#pinCommentForm').hidden = guest;
        this.root.querySelector('.comment-login').hidden = !guest;
        this.cancel.hidden = !this.editing || guest;
        this.cancel.disabled = this.busy;
        this.input.disabled = guest || this.busy || (this.loadFailed && !this.items.length);
        this.submit.disabled = this.input.disabled || !this.input.value.trim();
        this.submit.setAttribute('aria-label', this.editing ? 'Сохранить изменения' : 'Отправить комментарий');
    }

    private showError(message: string) {
        this.error.textContent = message;
        this.error.hidden = !message;
    }

    private edit(item?: Comment) {
        this.editing = item?.id;
        this.input.value = item?.body || '';
        this.updateForm();
        this.showError('');
        if (item) this.input.focus();
    }

    private async handleClick(event: Event) {
        const button = (event.target as Element).closest('button');
        if (!button || this.busy) return;
        if (button.dataset.action === 'more') return this.load();
        const id = Number(button.closest<HTMLElement>('[data-comment-id]').dataset.commentId);
        if (button.dataset.action === 'edit') return this.edit(this.items.find(item => item.id === id));
        if (!await confirmAction('Удалить комментарий?', 'Удалить', this.signal)) return;

        this.busy = true;
        this.updateForm();
        this.showError('');
        try {
            await deleteComment(id);
            this.items = this.items.filter(item => item.id !== id);
            if (this.editing === id) this.edit();
            this.render();
        } catch {
            this.showError('Не удалось удалить комментарий');
        } finally {
            this.busy = false;
            this.updateForm();
        }
    }

    private async save() {
        const body = this.input.value.trim();
        if (!body || this.busy || !isAuthenticated()) return;
        if (Array.from(body).length > 2000) return this.showError('В комментарии может быть до 2000 символов');
        this.busy = true;
        this.updateForm();
        this.showError('');
        try {
            if (this.editing) {
                const updated = await updateComment(this.editing, body);
                this.items = this.items.map(item => item.id === updated.id ? updated : item);
            } else {
                const created = await createComment(this.pinId, body);
                this.items.unshift(created);
                this.list.scrollTop = 0;
            }
            this.edit();
            this.render();
        } catch {
            this.showError('Не удалось сохранить комментарий. Попробуйте ещё раз');
        } finally {
            this.busy = false;
            this.updateForm();
        }
    }
}
