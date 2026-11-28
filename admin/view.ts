import Handlebars from 'handlebars';
import { apiRequest } from '../src/api/client';
import type { Session } from './types';

export const main = document.querySelector('main');
let pendingReads = new AbortController();
export function beginNavigation() {
    pendingReads.abort();
    pendingReads = new AbortController();
}
export const api = <T>(path: string, method = 'GET', data?: unknown) =>
    apiRequest<T>('/api/v1/onlineconf/admin/' + path, {
        method, signal: method === 'GET' ? pendingReads.signal : undefined,
        cache: 'no-store', body: data === undefined ? undefined : JSON.stringify(data),
    });
export const html = (source: string, data: object = {}) => Handlebars.compile(source)(data);
export function allowed(me: Session, permission: string, scopes: string[]) {
    return scopes.every(scope => me.roles.some(role =>
        role.scopes.includes(scope) && role.permissions.includes(permission)));
}
export function problem(error: unknown) {
    let message = main.querySelector<HTMLElement>('[role="alert"]');
    if (!message) {
        message = document.createElement('p');
        message.setAttribute('role', 'alert');
        main.prepend(message);
    }
    const status = (error as { status?: number })?.status;
    const messages: Record<number, string> = {
        401: 'Войдите в PinPals, чтобы открыть панель.', 403: 'Для этого действия недостаточно прав.',
        404: 'Запись не найдена.', 409: 'Состояние изменилось. Откройте запись заново и проверьте версию.',
        422: 'Проверьте значения полей, существование пользователей и назначаемых ролей.',
    };
    message.textContent = messages[status] || (error instanceof Error ? error.message : 'Ошибка запроса.');
    if (status === 401) {
        const link = document.createElement('a');
        link.href = '/login'; link.textContent = ' Войти'; message.append(link);
    }
}
export function submit(id: string, handler: (data: FormData, action: string) => Promise<void>) {
    main.querySelector<HTMLFormElement>('#' + id)?.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget as HTMLFormElement;
        const button = event.submitter as HTMLButtonElement;
        try {
            if (button) button.disabled = true;
            await handler(new FormData(form), button?.value || '');
        } catch (error) { problem(error); }
        finally { if (button) button.disabled = false; }
    });
}
export const field = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
export const words = (value: string) => value.split(/[,\s]+/).filter(Boolean);
export function numbers(value: string) {
    return words(value).map(word => {
        const n = Number(word);
        if (!Number.isSafeInteger(n)) throw new Error('Введите целые числа через запятую.');
        return n;
    });
}
export function choices(values: string[], selected: string[] = []) {
    return values.map(value => ({ value, selected: selected.includes(value) }));
}
