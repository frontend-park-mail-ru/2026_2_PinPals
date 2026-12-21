// Диалог создания, копирования и отзыва ссылок на публикации.
import './ShareDialog.scss';
import template from './ShareDialog.hbs';
import { createShare, fetchShares, revokeShare } from '../../api/social';
import { getUserId, isAuthenticated } from '../../data/session';
import { shareDetails, shareKey } from './shareDetails';
import { setupShareToChat } from './shareToChat';
import type { Share } from '../../types/models';
import type { DomRoot } from '../../types/dom';

// Создаёт диалог публикации и подключает его действия.
export function openShareDialog(root: DomRoot, type: Share['resource_type'], id: number, title: string) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({ title, loggedIn: isAuthenticated() });
    const dialog = wrapper.firstElementChild as HTMLDialogElement;
    root.append(dialog);
    // Удаляет разметку после закрытия диалога.
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
    if (!isAuthenticated()) return;

    const form = dialog.querySelector<HTMLFormElement>('.share-create');
    const result = dialog.querySelector<HTMLElement>('.share-result');
    const input = result.querySelector('input');
    const native = result.querySelector<HTMLButtonElement>('[data-share]');
    const status = dialog.querySelector<HTMLElement>('[role="status"]');
    const sharePath = `/${type === 'pin' ? 'pin' : 'board'}/${id}`;
    const setChatSharingVisible = setupShareToChat(dialog, sharePath, status);
    const details = dialog.querySelector<HTMLDetailsElement>(':scope > details');
    const list = details.querySelector<HTMLElement>('.share-list');
    const more = details.querySelector<HTMLButtonElement>('[data-more]');
    const userId = getUserId();
    const info = dialog.querySelector<HTMLElement>('.share-info');
    const back = dialog.querySelector<HTMLButtonElement>('[data-back]');
    const heading = dialog.querySelector('h2');
    const originalTitle = dialog.querySelector('strong');
    const submit = form.querySelector('button');
    const duration = form.querySelector('select');
    let selected: Share | null = null;
    let original: (Share & { url: string }) | null = null;
    let shareTitle = title;
    let savedScroll = 0;
    let beforeId: number;
    let loaded = false;

    // Переключает форму создания и показ готовой ссылки.
    function showAddress(url: string) {
        input.value = url;
        form.hidden = Boolean(url);
        result.hidden = !url;
    }

    // Переключаем диалог со списка ссылок на карточку конкретной публикации.
    async function openDetails(share: Share, newUrl?: string) {
        if (!selected) savedScroll = details.scrollTop;
        selected = share;
        details.hidden = true;
        originalTitle.hidden = true;
        setChatSharingVisible(false);
        back.hidden = false;
        back.focus();
        heading.textContent = 'О ссылке';
        info.hidden = false;
        info.textContent = 'Загружаем публикацию…';
        status.textContent = '';
        form.hidden = true;
        result.hidden = true;
        try {
            const url = newUrl || localStorage.getItem(shareKey(userId, share)) || '';
            const data = await shareDetails(share, url);
            if (selected !== share) return;
            shareTitle = data.title;
            info.innerHTML = data.html;
            const revoke = info.querySelector<HTMLButtonElement>('[data-revoke]');
            // Отзывает ссылку из открытой карточки сведений.
            revoke.addEventListener('click', () => removeShare(share, revoke));
            // После обычного перехода к публикации закрывает диалог и сбрасывает прокрутку.
            info.querySelector('.share-preview').addEventListener('click', (event: MouseEvent) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                dialog.close();
                // Роутер пропускает переход на текущий адрес.
                window.scrollTo(0, 0);
            });
            info.scrollTop = 0;
            submit.textContent = 'Создать новую ссылку';
            showAddress(url);
        } catch {
            if (selected === share) info.textContent = 'Не удалось открыть публикацию. Проверьте доступ к ссылке.';
        }
    }

    back.addEventListener('click', showList);

    // Возвращаем пользователя к прежнему месту списка и восстанавливаем фокус.
    function showList() {
        const row = list.querySelector<HTMLButtonElement>(`[data-id="${selected.id}"] .share-item`);
        selected = null;
        shareTitle = title;
        heading.textContent = 'Поделиться';
        originalTitle.hidden = false;
        setChatSharingVisible(true);
        info.hidden = true;
        back.hidden = true;
        details.hidden = false;
        status.textContent = '';
        submit.textContent = 'Создать ссылку';
        showAddress(original?.url || '');
        details.scrollTop = savedScroll;
        (row || details.querySelector('summary')).focus({ preventScroll: true });
    }

    // Создаёт ссылку на текущую публикацию и показывает её адрес.
    form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        back.disabled = true;
        status.textContent = '';
        try {
            const share = await createShare(selected?.resource_type ?? type, selected?.resource_id ?? id, Number(duration.value));
            const url = new URL(share.url, location.origin).href;
            if (loaded) list.prepend(renderRow(share));
            if (selected) {
                await openDetails(share, url);
                status.textContent = 'Создана новая ссылка. Прежняя не отозвана.';
            } else {
                original = { ...share, url };
            }
            try {
                localStorage.setItem(shareKey(userId, share), url);
            } catch {
                status.textContent = 'Не удалось сохранить адрес в браузере. Скопируйте его сейчас.';
            }
            showAddress(url);
            input.select();
        } catch {
            status.textContent = 'Не удалось создать ссылку. Проверьте доступ к публикации';
        } finally {
            submit.disabled = false;
            back.disabled = false;
        }
    });

    // Копирует адрес или выделяет его для ручного копирования.
    result.querySelector('[data-copy]').addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(input.value);
            status.textContent = 'Ссылка скопирована';
        } catch {
            input.select();
            status.textContent = 'Скопируйте выделенную ссылку вручную';
        }
    });
    // Системное меню отправки зависит от поддержки Web Share API в браузере.
    native.hidden = !navigator.share;
    // Открывает системное меню отправки ссылки.
    native.addEventListener('click', async () => {
        try {
            await navigator.share({ title: shareTitle, url: input.value });
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return;
            status.textContent = 'Не удалось отправить ссылку. Скопируйте её вручную';
        }
    });

    // Отзывает ссылку и убирает её из списка после ответа сервера.
    async function removeShare(share: Share, button: HTMLButtonElement) {
        button.disabled = true;
        const row = list.querySelector<HTMLElement>(`[data-id="${share.id}"]`);
        const item = row.querySelector<HTMLButtonElement>('.share-item');
        item.disabled = true;
        if (selected === share) back.disabled = submit.disabled = true;
        try {
            await revokeShare(share.id);
            row.remove();
            localStorage.removeItem(shareKey(userId, share));
            if (original?.id === share.id) {
                original = null;
                if (!selected) showAddress('');
            }
            if (selected === share) showList();
            status.textContent = 'Ссылка отозвана';
        } catch {
            status.textContent = 'Не удалось отозвать ссылку';
            button.disabled = false;
            item.disabled = false;
        } finally {
            back.disabled = submit.disabled = false;
        }
    }

    // Создаёт строку ссылки с её статусом и доступными действиями.
    function renderRow(share: Share) {
        const row = document.createElement('div');
        row.dataset.id = String(share.id);
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'share-item';
        // Открывает сведения о выбранной ссылке.
        link.addEventListener('click', () => openDetails(share));
        const pin = share.resource_type === 'pin';
        link.textContent = `${pin ? 'Пин' : 'Доска'} №${share.resource_id} · ${new Date(share.created_at).toLocaleString('ru-RU')}`;
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.textContent = 'Отозвать';
        // Отзывает ссылку из её строки списка.
        revoke.addEventListener('click', () => removeShare(share, revoke));
        row.append(link, revoke);
        return row;
    }

    // Подгружает очередную страницу ссылок в диалоге.
    async function loadShares() {
        more.disabled = true;
        try {
            const page = await fetchShares(beforeId);
            loaded = true;
            for (const share of page.items) {
                if (list.querySelector(`[data-id="${share.id}"]`)) continue;
                if (share.revoked_at || (share.expires_at && Date.parse(share.expires_at) <= Date.now())) {
                    localStorage.removeItem(shareKey(userId, share));
                    continue;
                }
                list.append(renderRow(share));
            }
            beforeId = page.next_before_id;
            more.hidden = !beforeId;
        } catch {
            status.textContent = 'Не удалось получить список ссылок';
            more.hidden = false;
        } finally {
            more.disabled = false;
        }
    }

    // Подгружает ссылки при первом раскрытии списка.
    details.addEventListener('toggle', () => {
        if (details.open && !loaded && !more.disabled) void loadShares();
    });
    more.addEventListener('click', loadShares);
}
