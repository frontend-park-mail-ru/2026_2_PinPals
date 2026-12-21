// Показываем диалог подтверждения и возвращаем выбор пользователя.
import template from './confirmAction.hbs';

// Открывает диалог и возвращает обещание с выбором пользователя.
export function confirmAction(title: string, confirmLabel: string, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);

    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({ title, confirmLabel });
    const dialog = wrapper.firstElementChild as HTMLDialogElement;

    return new Promise(/* Связывает результат диалога с обещанием, которое ждёт вызывающая страница. */ (resolve) => {
        // Завершает диалог выбранным результатом и удаляет его из DOM.
        const finish = (confirmed: boolean) => {
            signal.removeEventListener('abort', cancel);
            dialog.remove();
            resolve(confirmed);
        };
        // Отменяет подтверждение при уходе со страницы.
        const cancel = () => {
            dialog.close();
            finish(false);
        };
        // Считывает результат закрытого диалога.
        dialog.addEventListener('close', () => finish(dialog.returnValue === 'confirm'), { once: true, signal });
        signal.addEventListener('abort', cancel, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}
