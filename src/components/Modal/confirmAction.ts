import template from './confirmAction.hbs';

export function confirmAction(title: string, confirmLabel: string, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);

    const wrapper = document.createElement('div');
    wrapper.innerHTML = template({ title, confirmLabel });
    const dialog = wrapper.firstElementChild as HTMLDialogElement;

    return new Promise((resolve) => {
        const finish = (confirmed: boolean) => {
            signal.removeEventListener('abort', cancel);
            dialog.remove();
            resolve(confirmed);
        };
        const cancel = () => {
            dialog.close();
            finish(false);
        };
        dialog.addEventListener('close', () => finish(dialog.returnValue === 'confirm'), { once: true, signal });
        signal.addEventListener('abort', cancel, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}
