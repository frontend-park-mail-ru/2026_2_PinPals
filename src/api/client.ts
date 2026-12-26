// Общий HTTP-клиент для API приложения.
import { clearSession } from '../data/session';

import type { ApiError, ApiResponseError, BackendValidationErrorPayload } from '../types/models';
import { formatFieldError, formatServerErrorCode, isApiResponseError } from '../utils/errors';

const BASE_URL = location.origin;

// Читает CSRF-токен из cookie браузера.
function getCsrfToken() {
    const cookie = document.cookie.split(';').map(/* Убирает внешние пробелы у каждой cookie. */ (part) => part.trim()).find(/* Находит cookie с CSRF-токеном. */ (part) => part.startsWith('csrf_token='));
    return cookie ? decodeURIComponent(cookie.slice('csrf_token='.length)) : '';
}

// Настраивает запрос к API и приводит успешные ответы и ошибки к общему формату.
export async function apiRequest<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    headers.set('Accept', 'application/json');

    // Для FormData браузер выставляет заголовок с границей multipart сам.
    if (options.body && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(options.method?.toUpperCase() || '')) {
        const csrfToken = getCsrfToken();
        if (csrfToken) {
            headers.set('X-CSRF-Token', csrfToken);
        }
    }

    let response: Response;
    try {
        response = await fetch(`${BASE_URL}${path}`, {
            ...options,
            credentials: 'include',
            headers,
        });
    } catch {
        throw new Error('Не удалось связаться с сервером. Проверьте подключение или авторизацию');
    }

    // Единая точка истечения сессии. Ошибки логина/регистрации не должны
    // очищать существующую авторизацию из-за неверно введённых данных.
    if (response.status === 401 && !/^\/api\/v1\/auth\/(?:login|register)/.test(path)) {
        clearSession();
        window.dispatchEvent(new Event('app:auth-expired'));
    }

    // У ответа 204 нет тела для разбора.
    if (response.status === 204) {
        return null as T;
    }

    const rawText = await response.text();
    let parsedPayload: unknown = null;
    if (rawText) {
        try {
            parsedPayload = JSON.parse(rawText) as unknown;
        } catch {
            if (!response.ok) {
                const error = new Error(`HTTP ${response.status}`) as ApiError;
                error.status = response.status;
                throw error;
            }
            const error = new Error(`Сервер вернул невалидный JSON: HTTP ${response.status}`);
            throw error;
        }
    }

    if (!response.ok) {
        const payload: ApiResponseError | null = isApiResponseError(parsedPayload) ? parsedPayload : null;
        const fields = payload && 'fields' in payload
            ? (payload as BackendValidationErrorPayload).fields
            : undefined;
        const fieldErrors = fields
            ? Object.entries(fields).map(/* Переводит код ошибки каждого поля для формы. */ ([field, code]) => formatFieldError(field, code)).join('. ')
            : '';
        const serverMessage = payload && 'message' in payload && payload.message
            ? payload.message
            : payload && 'error' in payload
                ? formatServerErrorCode(payload.error)
                : undefined;
        // В сообщении для формы сначала показываем ошибки конкретных полей.
        const message = fieldErrors || serverMessage || `Ошибка запроса: HTTP ${response.status}`;
        const error = new Error(message.trimEnd().replace(/([^.])\.$/, '$1')) as ApiError;
        error.status = response.status;
        error.fields = fields;
        error.payload = payload;
        throw error;
    }

    return parsedPayload as T;
}
