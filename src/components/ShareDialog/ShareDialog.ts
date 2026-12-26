// Создание ссылки и отправка публикации.
import './ShareDialog.scss';
import template from './ShareDialog.hbs';
import { createShare } from '../../api/social';
import { getUserId, isAuthenticated } from '../../data/session';
import { storeShareAddress } from './shareDetails';
import { setupShareToChat } from './shareToChat';
import type { Share } from '../../types/models';
import type { DomRoot } from '../../types/dom';

export function openShareDialog(
    root: DomRoot,
    type: Share['resource_type'],
    id: number,
    title: string,
) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({
        title,
        loggedIn: isAuthenticated(),
    });

    const dialog = wrapper.firstElementChild as HTMLDialogElement;

    root.append(dialog);

    dialog.addEventListener(
        'close',
        () => dialog.remove(),
        { once: true },
    );

    dialog.showModal();

    if (!isAuthenticated()) return;

    const form = dialog.querySelector<HTMLFormElement>('.share-create');
    const result = dialog.querySelector<HTMLElement>('.share-result');
    const input = result.querySelector<HTMLInputElement>('input');
    const native = result.querySelector<HTMLButtonElement>('[data-share]');
    const status = dialog.querySelector<HTMLElement>('.share-status');

    const submit = form.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
    );

    const sharePath = `/${type === 'pin' ? 'pin' : 'board'}/${id}`;

    setupShareToChat(dialog, sharePath, status);

    // Показывает созданную ссылку.
    function showAddress(url: string) {
        input.value = url;
        form.hidden = Boolean(url);
        result.hidden = !url;
    }

    // Создаёт ссылку и открывает встроенное окно отправки.
    form.addEventListener('submit', async event => {
        event.preventDefault();

        submit.disabled = true;
        status.textContent = '';

        try {
            const userId = getUserId();
            const share = await createShare(type, id, 0);
            const url = new URL(share.url, location.origin).href;
            storeShareAddress(userId, share, url);

            showAddress(url);

            if (typeof navigator.share === 'function') {
                try {
                    await navigator.share({
                        title,
                        text: title,
                        url,
                    });
                } catch (error) {
                    if (
                        error instanceof DOMException &&
                        error.name === 'AbortError'
                    ) {
                        return;
                    }

                    status.textContent =
                        'Не удалось открыть окно отправки. Скопируйте ссылку ниже';
                }
            } else {
                status.textContent =
                    'Браузер не поддерживает встроенную отправку. Скопируйте ссылку ниже';
            }
        } catch {
            status.textContent =
                'Не удалось создать ссылку. Проверьте доступ к публикации';
        } finally {
            submit.disabled = false;
        }
    });

    // Копирует полный адрес.
    result.querySelector('[data-copy]').addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(input.value);
            status.textContent = 'Ссылка скопирована';
        } catch {
            input.select();
            status.textContent = 'Скопируйте выделенную ссылку вручную';
        }
    });

    // Показывает дополнительную кнопку отправки, если API поддерживается.
    native.hidden = typeof navigator.share !== 'function';

    native.addEventListener('click', async () => {
        if (typeof navigator.share !== 'function') return;

        try {
            await navigator.share({
                title,
                text: title,
                url: input.value,
            });
        } catch (error) {
            if (
                error instanceof DOMException &&
                error.name === 'AbortError'
            ) {
                return;
            }

            status.textContent =
                'Не удалось отправить ссылку. Скопируйте её вручную';
        }
    });
}
