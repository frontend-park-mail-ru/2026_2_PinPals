// Запросы для чтения, изменения, загрузки пинов и получения лайков.
import { PAGE_SIZE } from './pageSize';
import { apiRequest } from './client';
import type { LikeStatistics, Pin, PinCursor, PinSearchResponse } from '../types/models';

// Получает очередную порцию пинов по курсору ленты.
export async function fetchPins(limit = PAGE_SIZE, cursor: PinCursor | null = null, signal?: AbortSignal): Promise<PinSearchResponse> {
    return apiRequest<PinSearchResponse>('/api/v1/pins/search', {
        signal,
        method: 'POST',
        body: JSON.stringify({ limit, cursor }),
    });
}

// Загружает данные одного пина.
export async function fetchPinById(pinId: string | number, signal?: AbortSignal): Promise<Pin> {
    return apiRequest<Pin>(`/api/v1/pins/${encodeURIComponent(pinId)}`, { signal });
}

// Отправляет изменения названия или описания пина.
export async function updatePin(pinId: string | number, patch: { name?: string; description?: string | null }): Promise<Pin> {
    return apiRequest<Pin>(`/api/v1/pins/${encodeURIComponent(pinId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

// Удаляет пин по его идентификатору.
export async function deletePin(pinId: string | number): Promise<void> {
    await apiRequest(`/api/v1/pins/${encodeURIComponent(pinId)}`, {
        method: 'DELETE',
    });
}

// Загружает изображение и создаёт публикацию с указанными данными.
export async function createPin({ name, description, tags = [], fileObject }: { name: string; description?: string; tags?: string[]; fileObject: File }): Promise<Pin & { pin?: Pin }> {
    if (typeof File === 'undefined' || !(fileObject instanceof File)) {
        throw new TypeError('Для создания пина необходимо выбрать файл изображения');
    }

    const normalizedTags = tags ?? [];
    if (!Array.isArray(normalizedTags) || normalizedTags.some(/* Находит тег некорректного типа перед отправкой. */ (tag) => typeof tag !== 'string')) {
        throw new TypeError('Теги должны быть массивом строк');
    }

    // Изображение и данные публикации отправляем одним multipart-запросом.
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

// Ставит или снимает лайк и возвращает обновлённую статистику.
export async function setPinLiked(pinId: string | number, liked: boolean): Promise<LikeStatistics> {
    return apiRequest(`/api/v1/pins/${encodeURIComponent(pinId)}/like`, {
        method: liked ? 'POST' : 'DELETE',
    });
}

// Загружает счётчик лайков и состояние лайка текущего пользователя.
export async function fetchPinLikesStatistics(pinId: string | number, signal?: AbortSignal): Promise<LikeStatistics> {
    return apiRequest<LikeStatistics>(`/api/v1/pins/${encodeURIComponent(pinId)}/likes`, { signal });
}
