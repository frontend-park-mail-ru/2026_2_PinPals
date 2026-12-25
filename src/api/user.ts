// Профили, подписки и настройки текущего пользователя.
import { apiRequest } from './client';
import { fetchFestivalProfile } from './festivals';
import { isApiError } from '../utils/errors';
import type { User } from '../types/models';

// Загружает профиль текущего пользователя.
export async function fetchMyProfile(): Promise<User> {
    return apiRequest<User>('/api/v1/users/me');
}

// Получает очередную страницу подписок на авторов.
export function fetchMySubscriptions(offset: number, limit: number, signal: AbortSignal) {
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    return apiRequest<{ users: User[] }>(`/api/v1/users/me/subscriptions?${params}`, { signal });
}

// Создаёт или удаляет подписку на выбранного автора.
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

// Запрашивает профиль пользователя по идентификатору.
export function fetchUserProfile(userId: number): Promise<User> {
    return apiRequest<User>(`/api/v1/users/${userId}`);
}

// Обновляет поля профиля и при необходимости меняет аватар.
export async function updateMyProfile(
    patch: Partial<Pick<User, 'name' | 'user_tag' | 'description' | 'avatar_url' | 'birth_date'>>,
    avatarFile?: File | null,
): Promise<User> {
    const { avatar_url: avatarUrl, ...textPatch } = patch;

    if (!avatarFile && avatarUrl !== null) {
        return apiRequest<User>('/api/v1/users/me', {
            method: 'PATCH',
            body: JSON.stringify(textPatch),
        });
    }

    // Multipart позволяет вместе с полями профиля загрузить или удалить аватар.
    const formData = new FormData();

    if (textPatch.name !== undefined) {
        formData.append('name', textPatch.name);
    }

    if (textPatch.user_tag !== undefined) {
        formData.append('user_tag', textPatch.user_tag);
    }

    if (textPatch.birth_date) {
        formData.append('birth_date', textPatch.birth_date);
    }

    if (textPatch.description !== undefined) {
        formData.append('description', textPatch.description ?? '');
    }

    if (avatarFile) {
        formData.append('avatar', avatarFile);
    } else {
        formData.append('remove_avatar', 'true');
    }

    return apiRequest<User>('/api/v1/users/me', {
        method: 'PATCH',
        body: formData,
    });
}

// Удаляет аккаунт текущего пользователя.
export async function deleteMyProfile() {
    return apiRequest('/api/v1/users/me', {
        method: 'DELETE',
    });
}

// Единственный ответ gateway, в котором передаётся роль текущего пользователя.
export async function canModerateComments() {
    const profile = await fetchFestivalProfile();
    return profile.is_admin;
}
