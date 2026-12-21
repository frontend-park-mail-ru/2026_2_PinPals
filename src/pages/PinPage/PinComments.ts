import { canModerateComments } from '../../api/user';
import { createComment, deleteComment, fetchComments, updateComment } from '../../api/social';
import { renderComment } from '../../components/Comment/Comment';
import { confirmAction } from '../../components/Modal/confirmAction';
import { getUserId, isAuthenticated } from '../../data/session';
import type { DomRoot } from '../../types/dom';
import type { Comment } from '../../types/models';

export class PinComments {
    private items: Comment[] = [];
    private beforeId?: number;
    private total = 0;
    private replying?: Comment;
    private collapsed = new Set<number>();
    private expandedText = new Set<number>();
    private fullCommentText = new WeakMap<HTMLElement, string>();
    private admin = false;
    private editing?: number;
    private busy = false;
    private loadFailed = false;
    private list: HTMLElement;
    private input: HTMLTextAreaElement;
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
        const resize = new ResizeObserver(() => this.updateReadMore());
        resize.observe(this.list);
        signal.addEventListener('abort', () => resize.disconnect(), { once: true });
        this.input.addEventListener('input', () => this.updateForm());
        this.cancel.addEventListener('click', () => this.edit());
        root.querySelector('#pinCommentForm').addEventListener('submit', event => {
            event.preventDefault();
            void this.save();
        });
        window.addEventListener('app:session-changed', () => {
            this.admin = false;
            this.edit();
            this.render();
        }, { signal });
        if (isAuthenticated()) {
            const userId = getUserId();
            canModerateComments().then(admin => {
                if (!admin || this.signal.aborted || userId !== getUserId()) return;
                this.admin = true;
                if (this.items.length) this.render();
            }).catch(() => { /* Оставляем права автора. */ });
        }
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
                this.total = page.total_count ?? this.items.length;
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
        // Ответ может прийти раньше родителя. Пока тот не загружен, показываем ответ отдельно.
        const byId = new Map(this.items.map(item => [item.id, item]));
        const children = new Map<number, Comment[]>();
        for (const item of this.items) {
            const parent = byId.has(item.parent_id) ? item.parent_id : 0;
            if (!children.has(parent)) children.set(parent, []);
            children.get(parent).push(item);
        }
        const append = (item: Comment) => {
            const parent = byId.get(item.parent_id);
            const replies = children.get(item.id) || [];
            const expanded = !this.collapsed.has(item.id);
            const row = renderComment(item, {
                userId: user, pinOwner: this.owner, admin: this.admin, expanded, replies: replies.length,
                parentName: parent?.author_name || parent?.author_tag ||
                    (this.beforeId && item.parent_id < this.beforeId ? 'Комментарий на другой странице' : 'Комментарий удалён'),
            });
            if (String(item.id) === target) row.classList.add('pin-comment--selected');
            row.querySelector('.comment-body').classList.toggle('comment-body--expanded', this.expandedText.has(item.id));
            this.list.append(row);
            if (expanded) replies.forEach(append);
        };
        children.get(0)?.forEach(append);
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
        this.updateReadMore();
        this.list.scrollTop = scrollTop;
        this.root.querySelector('#pinCommentsCount').textContent = String(this.total);
    }

    private updateReadMore() {
        for (const body of this.list.querySelectorAll<HTMLElement>('.comment-body')) {
            this.updateCommentText(body);
        }
    }

    private updateCommentText(body: HTMLElement) {
        if (!body.clientWidth) return;
        const text = body.querySelector('span');
        const button = body.querySelector('button');
        const fullText = this.fullCommentText.get(body) ?? text.textContent;
        this.fullCommentText.set(body, fullText);
        text.textContent = fullText;
        button.hidden = true;

        const maxHeight = Number.parseFloat(getComputedStyle(body).lineHeight) * 5 + 0.5;
        if (body.getBoundingClientRect().height <= maxHeight) return;

        const expanded = body.classList.contains('comment-body--expanded');
        button.setAttribute('aria-expanded', String(expanded));
        button.textContent = expanded ? 'Свернуть' : '…читать дальше';
        button.hidden = false;
        if (expanded) return;

        // Ищем самый длинный фрагмент, который помещается в пять строк вместе с кнопкой.
        const chars = Array.from(fullText);
        let start = 0;
        let end = chars.length;
        while (start < end) {
            const middle = Math.ceil((start + end) / 2);
            text.textContent = chars.slice(0, middle).join('').trimEnd();
            if (body.getBoundingClientRect().height <= maxHeight) start = middle;
            else end = middle - 1;
        }
        text.textContent = chars.slice(0, start).join('').trimEnd();
    }

    private updateForm() {
        const guest = !isAuthenticated();
        this.root.querySelector('#pinCommentForm').hidden = guest;
        this.root.querySelector('.comment-login').hidden = !guest;
        this.cancel.hidden = (!this.editing && !this.replying) || guest;
        this.cancel.textContent = this.replying
            ? `Ответ для ${this.replying.author_name || this.replying.author_tag} · Отменить`
            : 'Отменить редактирование';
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
        this.replying = undefined;
        this.editing = item?.id;
        this.input.value = item?.body || '';
        this.updateForm();
        this.showError('');
        if (item) this.input.focus();
    }

    private async handleClick(event: Event) {
        const button = (event.target as Element).closest('button');
        if (!button) return;
        if (button.dataset.action === 'read-more') {
            const body = button.closest<HTMLElement>('.comment-body');
            const id = Number(button.closest<HTMLElement>('[data-comment-id]').dataset.commentId);
            if (body.classList.toggle('comment-body--expanded')) this.expandedText.add(id);
            else this.expandedText.delete(id);
            this.updateCommentText(body);
            return;
        }
        if (this.busy) return;
        if (button.dataset.action === 'more') return this.load();
        const id = Number(button.closest<HTMLElement>('[data-comment-id]').dataset.commentId);
        const item = this.items.find(item => item.id === id);
        if (button.dataset.action === 'toggle') {
            if (this.collapsed.has(id)) this.collapsed.delete(id);
            else this.collapsed.add(id);
            return this.render();
        }
        if (button.dataset.action === 'reply') {
            this.edit();
            this.replying = item;
            this.updateForm();
            this.input.focus();
            return;
        }
        button.closest('details')?.removeAttribute('open');
        if (button.dataset.action === 'edit') return this.edit(item);
        if (button.dataset.action !== 'delete') return;
        if (!await confirmAction('Удалить комментарий?', 'Удалить', this.signal)) return;

        this.busy = true;
        this.updateForm();
        this.showError('');
        try {
            await deleteComment(id);
            this.items = this.items.filter(item => item.id !== id);
            this.total--;
            if (this.editing === id || this.replying?.id === id) this.edit();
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
            let createdId: number;
            if (this.editing) {
                const updated = await updateComment(this.editing, body);
                this.items = this.items.map(item => item.id === updated.id ? updated : item);
            } else {
                const created = await createComment(this.pinId, body, this.replying?.id);
                createdId = created.id;
                this.total++;
                this.collapsed.delete(this.replying?.id);
                this.items.unshift(created);
                this.list.scrollTop = 0;
            }
            this.edit();
            this.render();
            if (createdId) this.list.querySelector(`[data-comment-id="${createdId}"]`)?.scrollIntoView({ block: 'nearest' });
        } catch {
            this.showError('Не удалось сохранить комментарий. Попробуйте ещё раз');
        } finally {
            this.busy = false;
            this.updateForm();
        }
    }
}
