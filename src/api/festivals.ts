import { apiRequest } from './client';
import type { Festival, FestivalDetails, FestivalPin, FestivalProfile, FestivalQuota, FestivalRank, FestivalSort } from '../types/models';

const festivalsUrl = '/api/v1/festivals';
const adminUrl = '/api/v1/admin/festivals';

export function fetchFestivals(status: 'open' | 'closed', limit: number, offset: number, signal?: AbortSignal) {
    return apiRequest<{ festivals: Festival[] }>(`${festivalsUrl}?status=${status}&limit=${limit}&offset=${offset}`, { signal });
}

export function fetchFestival(id: number, signal: AbortSignal) {
    return apiRequest<FestivalDetails>(`${festivalsUrl}/${id}`, { signal });
}

export function fetchFestivalProfile(signal?: AbortSignal) {
    return apiRequest<FestivalProfile>(`${festivalsUrl}/me`, { signal });
}

export function fetchFestivalPins(id: number, sort: FestivalSort, limit: number, offset: number, signal: AbortSignal) {
    return apiRequest<{ pins: FestivalPin[] }>(`${festivalsUrl}/${id}/pins?sort=${sort}&limit=${limit}&offset=${offset}`, { signal });
}

export function fetchFestivalLeaderboard(id: number, limit: number, offset: number, signal: AbortSignal) {
    return apiRequest<{ leaderboard: FestivalRank[] }>(`${festivalsUrl}/${id}/leaderboard?limit=${limit}&offset=${offset}`, { signal });
}

export function fetchFestivalQuota(id: number, signal: AbortSignal) {
    return apiRequest<FestivalQuota>(`${festivalsUrl}/${id}/remaining`, { signal });
}

export function submitFestivalPin(id: number, pinId: number | string) {
    return apiRequest<FestivalQuota>(`${festivalsUrl}/${id}/pins`, {
        method: 'POST',
        body: JSON.stringify({ pin_id: Number(pinId) }),
    });
}

export function setFestivalVote(id: number, pinId: number, voted: boolean) {
    return apiRequest<void>(`${festivalsUrl}/${id}/pins/${pinId}/vote`, {
        method: voted ? 'PUT' : 'DELETE',
    });
}

export function createFestival(draft: { name: string; description: string; ends_at: string }) {
    return apiRequest<Festival>(adminUrl, { method: 'POST', body: JSON.stringify(draft) });
}

export function closeFestival(id: number) {
    return apiRequest<Festival>(`${adminUrl}/${id}/close`, { method: 'POST' });
}

export function fetchPinFestivals(pinId: number | string, signal: AbortSignal, festivalId?: number) {
    const query = festivalId === undefined ? '' : `?festival_id=${festivalId}`;
    return apiRequest<{ participating: boolean; active_ids: number[] | null; closed_ids: number[] | null; withdrawable_ids?: number[] }>(
        `/api/v1/pins/${encodeURIComponent(pinId)}/festivals${query}`, { signal },
    );
}

export function withdrawFestivalPin(festivalId: number, pinId: string, signal: AbortSignal) {
    return apiRequest<void>(`${festivalsUrl}/${festivalId}/pins/${encodeURIComponent(pinId)}`, { method: 'DELETE', signal });
}
