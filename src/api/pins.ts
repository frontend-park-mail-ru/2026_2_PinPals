import { PAGE_SIZE } from './pageSize';
import { apiRequest } from './client';
import type { LikeStatistics, Pin, PinCursor, PinSearchResponse } from '../types/models';

export async function fetchPins(limit = PAGE_SIZE, cursor: PinCursor | null = null, signal?: AbortSignal): Promise<PinSearchResponse> {
    return apiRequest<PinSearchResponse>('/api/v1/pins/search', {
        signal,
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
        throw new TypeError('Для создания пина необходимо выбрать файл изображения');
    }

    const normalizedTags = tags ?? [];
    if (!Array.isArray(normalizedTags) || normalizedTags.some((tag) => typeof tag !== 'string')) {
        throw new TypeError('Теги должны быть массивом строк');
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

export async function setPinLiked(pinId: string | number, liked: boolean): Promise<LikeStatistics> {
    return apiRequest(`/api/v1/pins/${encodeURIComponent(pinId)}/like`, {
        method: liked ? 'POST' : 'DELETE',
    });
}

export async function fetchPinLikesStatistics(pinId: string | number): Promise<LikeStatistics> {
    return apiRequest<LikeStatistics>(`/api/v1/pins/${encodeURIComponent(pinId)}/likes`);
}
