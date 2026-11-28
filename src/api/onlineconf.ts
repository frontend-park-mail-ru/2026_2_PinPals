import { apiRequest } from './client';

type ClientState = { revision: number; configs: Record<string, unknown>; flags: Record<string, boolean> };

let pageSize = 30;
let likesEnabled = false;
const changes = new EventTarget();
let initialRefresh: Promise<void> = Promise.resolve();
export async function getPageSize() {
    await initialRefresh;
    return pageSize;
}
export const canLike = () => likesEnabled;

export function onLikesChange(listener: () => void) {
    changes.addEventListener('likes', listener);
    return () => changes.removeEventListener('likes', listener);
}

let generation = 0;
let etag = '';

export async function refreshOnlineConf() {
    const request = ++generation;
    try {
        let newTag = '';
        const state = await apiRequest<ClientState | null>('/api/v1/onlineconf/client-state', {
            cache: 'no-store', signal: AbortSignal.timeout(5000),
            headers: etag ? { 'If-None-Match': etag } : {},
        }, response => { newTag = response.headers.get('ETag') || ''; });
        if (request !== generation || !state?.configs || !state.flags) return;
        etag = newTag;
        const size = state.configs['pins.pagination.default_page_size'];
        pageSize = typeof size === 'number' && Number.isInteger(size) && size >= 1 && size <= 100 ? size : 30;
        const enabled = state.flags['pins.likes.enabled'] === true;
        if (enabled !== likesEnabled) {
            likesEnabled = enabled;
            changes.dispatchEvent(new Event('likes'));
        }
    } catch {
        // A failed refresh keeps the last complete response in memory.
    }
}

export function startOnlineConf() {
    initialRefresh = refreshOnlineConf();
    window.setInterval(refreshOnlineConf, 15000);
    const resetSession = () => {
        etag = '';
        likesEnabled = false;
        changes.dispatchEvent(new Event('likes'));
        void refreshOnlineConf();
    };
    window.addEventListener('app:auth-expired', resetSession);
    window.addEventListener('app:session-changed', resetSession);
    window.addEventListener('storage', event => {
        if (event.key === 'userId' || event.key === null) resetSession();
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) void refreshOnlineConf();
    });
}
