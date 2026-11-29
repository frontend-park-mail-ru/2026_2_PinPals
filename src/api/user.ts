import { PAGE_SIZE } from './pageSize';
import { isApiError } from '../utils/errors';

import { apiRequest } from './client';
import type { Comment, Desk, LikeStatistics, Pin, PinCursor, PinSearchResponse, User } from '../types/models';

/**
 * Приводит URL изображений backend к same-origin маршруту.
 * используется proxy /images -> pin_service. Пропускаем внешние URL без изменений.
 * @param {string|null|undefined} value
 * @returns {string}
 */
export function resolveImageUrl(value: string | null | undefined): string {
    if (typeof value !== 'string' || !value.trim()) return '';
    const raw = value.trim();

    if (/^(?:data:|blob:)/i.test(raw)) return raw;

    // Если путь уже начинается с нужного прокси-префикса картинок, отдаем как есть
    if (raw.startsWith('/images/')) return raw;

    // Если это относительный путь со старого бэкенда/мока без ведущего слэша
    if (raw.startsWith('images/')) return '/' + raw;

    try {
        // Если прилетел полный URL (например, с Unsplash)
        if (/^https?:\/\//i.test(raw)) {
            const parsed = new URL(raw);
            // Если этот URL ведет на наш же домен и содержит uploads/ или images/
            if (parsed.origin === location.origin) {
                if (parsed.pathname.startsWith('/uploads/')) {
                    return `/images/${parsed.pathname.split('/').pop()}`;
                }
                return parsed.pathname;
            }
            return raw;
        }

        // Если это локальный путь вида /uploads/filename.png
        if (raw.startsWith('/uploads/')) {
            return `/images/${raw.split('/').pop()}`;
        }

        // На случай, если бэкенд прислал просто чистое имя файла (например, "uuid.png")
        if (!raw.includes('/')) {
            return `/images/${raw}`;
        }

        return raw;
    } catch {
        return raw;
    }
}


export const DEFAULT_AVATAR_URL = '/img/default-avatar.svg';

/** Возвращает URL аватара или лапку по умолчанию, если аватара нет. */
export function resolveAvatarUrl(value: string | null | undefined): string {
    return resolveImageUrl(value) || DEFAULT_AVATAR_URL;
}
// ===== Auth =====

export async function signUpUser(username: string, nickname: string, password: string, birthdate: string): Promise<User> {

    const formattedDate = birthdate
        ? (birthdate.includes('T') ? birthdate : `${birthdate}T00:00:00.000Z`)
        : '';
    return apiRequest<User>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
            user_tag: username,
            name: nickname,
            password,
            birth_date: formattedDate,
        }),
    });
}

export async function loginUser(username: string, password: string): Promise<{ user: User }> {
    return apiRequest<{ user: User }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ user_tag: username, password }),
    });
}

export async function logoutUser() {
    return apiRequest('/api/v1/auth/logout', {
        method: 'POST',
    });
}

// ===== Pins =====

export async function fetchPins(limit = PAGE_SIZE, cursor: PinCursor | null = null): Promise<PinSearchResponse> {
    return apiRequest<PinSearchResponse>('/api/v1/pins/search', {
        method: 'POST',
        body: JSON.stringify({ limit, cursor }),
    });
}

export async function fetchPinById(pinId: string | number): Promise<Pin> {
    return apiRequest<Pin>(`/api/v1/pins/${encodeURIComponent(pinId)}`);
}

export async function updatePin(pinId: string | number, patch: { name?: string; description?: string | null }): Promise<Pin> {
    return apiRequest<Pin>(`/api/v1/pins/${encodeURIComponent(pinId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

export async function deletePin(pinId: string | number): Promise<void> {
    await apiRequest(`/api/v1/pins/${encodeURIComponent(pinId)}`, {
        method: 'DELETE',
    });
}

export async function createPin({ name, description, tags = [], fileObject }: { name: string; description?: string; tags?: string[]; fileObject: File }): Promise<Pin & { pin?: Pin }> {
    if (typeof File === 'undefined' || !(fileObject instanceof File)) {
        throw new TypeError('Для создания пина необходимо выбрать файл изображения.');
    }

    const normalizedTags = tags ?? [];
    if (!Array.isArray(normalizedTags) || normalizedTags.some((tag) => typeof tag !== 'string')) {
        throw new TypeError('Теги должны быть массивом строк.');
    }

    const formData = new FormData();
    formData.append('name', name);
    if (description) formData.append('description', description);
    if (normalizedTags.length) formData.append('tags', JSON.stringify(normalizedTags));
    formData.append('image', fileObject);

    return apiRequest<Pin & { pin?: Pin }>('/api/v1/pins', {
        method: 'POST',
        body: formData,
    });
}

// ===== Likes =====

export async function setPinLiked(pinId: string | number, liked: boolean): Promise<LikeStatistics> {
    return apiRequest(`/api/v1/pins/${encodeURIComponent(pinId)}/like`, {
        method: liked ? 'POST' : 'DELETE',
    });
}

export async function fetchPinLikesStatistics(pinId: string | number): Promise<LikeStatistics> {
    return apiRequest<LikeStatistics>(`/api/v1/pins/${encodeURIComponent(pinId)}/likes`);
}

// ===== Profile =====

export async function fetchMyProfile(): Promise<User> {
    return apiRequest<User>('/api/v1/users/me');
}

export async function setUserSubscription(userId: string, subscribed: boolean): Promise<void> {
    try {
        await apiRequest(`/api/v1/users/${encodeURIComponent(userId)}/subscription`, {
            method: subscribed ? 'POST' : 'DELETE',
        });
    } catch (error: unknown) {
        // Подписку могли удалить в другом браузере.
        if (!subscribed && isApiError(error) && error.status === 404 &&
            error.payload && 'error' in error.payload && error.payload.error === 'подписка не найдена') return;
        throw error;
    }
}

export function fetchUserProfile(userId: number): Promise<User> {
    return apiRequest<User>(`/api/v1/users/${userId}`);
}

export async function fetchUserPublicDesks(userId: string): Promise<Desk[]> {
    const result = await apiRequest<{ desks?: Desk[] }>(`/api/v1/users/${encodeURIComponent(userId)}/desks`);
    return result.desks || [];
}

export async function updateMyProfile(
    patch: Partial<Pick<User, 'name' | 'user_tag' | 'description' | 'avatar_url'>>,
    avatarFile?: File | null,
): Promise<User> {

    // Если фотография не меняется — отправляем JSON.
    if (!avatarFile) {
        return apiRequest<User>('/api/v1/users/me', {
            method: 'PATCH',
            body: JSON.stringify(patch),
        });
    }

    // Если выбран файл — отправляем multipart/form-data.
    const formData = new FormData();

    if (patch.name !== undefined) {
        formData.append('name', patch.name);
    }

    if (patch.user_tag !== undefined) {
        formData.append('user_tag', patch.user_tag);
    }

    if (patch.description !== undefined) {
        formData.append('description', patch.description ?? '');
    }

    formData.append('avatar', avatarFile);

    return apiRequest<User>('/api/v1/users/me', {
        method: 'PATCH',
        body: formData,
    });
}

export async function deleteMyProfile() {
    return apiRequest('/api/v1/users/me', {
        method: 'DELETE',
    });
}

// ===== Boards / Desks =====

export async function fetchMyDesks(): Promise<Desk[]> {
    const result = await apiRequest<{ desks?: Desk[] }>('/api/v1/desks/me');
    return result.desks || [];
}

export async function fetchBoardById(deskId: string | number): Promise<Desk> {
    return apiRequest<Desk>(`/api/v1/desks/${encodeURIComponent(deskId)}`);
}

export async function fetchBoardPreview(deskId: string | number): Promise<Pin[]> {
    const result = await apiRequest<{ pins: Pin[] }>(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/preview`);
    return result.pins;
}

export async function createBoard(board: { title: string; description?: string; visibility: string; avatar_img_url?: string }): Promise<Desk & { board_id?: number | string; id?: number | string }> {
    if (['subscribers', 'friends'].includes(board.visibility)) {
        throw new Error('Доступ для подписчиков пока не поддерживается текущим backend. Выберите публичную или приватную доску.');
    }

    return apiRequest<Desk & { board_id?: number | string; id?: number | string }>('/api/v1/desks', {
        method: 'POST',
        body: JSON.stringify({
            name: board.title,
            description: board.description || '',
            entry_status: board.visibility === 'private' ? 2 : 0,
            ...(board.avatar_img_url !== undefined ? { avatar_img_url: board.avatar_img_url } : {}),
        }),
    });
}

export async function updateBoard(deskId: string | number, patch: Partial<Pick<Desk, 'name' | 'description' | 'entry_status' | 'avatar_img_url'>>) {
    return apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

export async function deleteBoard(deskId: string | number): Promise<void> {
    await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}`, {
        method: 'DELETE',
    });
}

export async function addPinsToBoard(deskId: string | number, pinIds: Array<string | number>, concurrency = 4): Promise<void> {
    const safeConcurrency = Math.max(1, Math.min(8, Math.floor(concurrency) || 1));
    let nextIndex = 0;

    let hasFailed = false;
    let firstError: unknown;
    const workers = Array.from({ length: Math.min(safeConcurrency, pinIds.length) }, async () => {
        while (nextIndex < pinIds.length && !hasFailed) {
            const pinId = pinIds[nextIndex++];
            try {
                await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/${encodeURIComponent(pinId)}`, {
                    method: 'POST',
                });
            } catch (error: unknown) {
                if (!hasFailed) firstError = error;
                hasFailed = true;
            }
        }
    });

    await Promise.all(workers);
    if (hasFailed) throw firstError;
}

export async function removePinFromBoard(deskId: string | number, pinId: string | number): Promise<void> {
    await apiRequest(`/api/v1/desks/${encodeURIComponent(deskId)}/pins/${encodeURIComponent(pinId)}`, {
        method: 'DELETE',
    });
}

function featureUnavailableError(feature: string, endpoint: string, cause: unknown): Error & { status?: number; cause?: unknown } {
    const error = new Error(`${feature} пока не поддерживаются текущим backend (HTTP 404: ${endpoint}).`) as Error & { status?: number; cause?: unknown };
    error.status = 404;
    error.cause = cause;
    return error;
}

export async function fetchUserSavedPins(userId: string | number): Promise<Pin[]> {
    // Общий для mock и Go backend контракт: получаем пины через поиск и оставляем созданные пользователем
    const result: Pin[] = [];
    const seenCursors = new Set<string>();
    let cursor: PinCursor | null = null;

    for (let page = 0; page < Math.ceil(2000 / PAGE_SIZE); page += 1) {
        const data = await fetchPins(PAGE_SIZE, cursor);
        const pagePins = data.pins || [];
        result.push(...pagePins.filter((pin) => String(pin.creator_id) === String(userId)));

        const nextCursor = data.next_cursor ?? null;
        if (!nextCursor) break;
        const cursorKey = JSON.stringify(nextCursor);
        if (seenCursors.has(cursorKey)) break;
        seenCursors.add(cursorKey);
        cursor = nextCursor;
        if (pagePins.length === 0) break;
    }

    return result;
}

// ===== Comments (маршруты пока отсутствуют в Go backend) =====

export async function fetchPinComments(pinId: string | number): Promise<Comment[]> {
    const endpoint = `/api/v1/pins/${encodeURIComponent(pinId)}/comments`;
    try {
        const result = await apiRequest<{ comments?: Comment[] }>(endpoint);
        return result.comments || [];
    } catch (error: unknown) {
        if (isApiError(error) && error.status === 404) {
            throw featureUnavailableError('Комментарии', endpoint, error);
        }
        throw error;
    }
}

export async function createPinComment(pinId: string | number, text: string): Promise<Comment> {
    const endpoint = `/api/v1/pins/${encodeURIComponent(pinId)}/comments`;
    try {
        const result = await apiRequest<{ comment: Comment }>(endpoint, {
            method: 'POST',
            body: JSON.stringify({ text }),
        });
        return result.comment;
    } catch (error: unknown) {
        if (isApiError(error) && error.status === 404) {
            throw featureUnavailableError('Комментарии', endpoint, error);
        }
        throw error;
    }
}
