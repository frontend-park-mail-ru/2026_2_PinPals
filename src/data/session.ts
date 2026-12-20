import type { User } from '../types/models';

const sessionKeys = ['isAuth', 'userId', 'userName', 'userTag', 'userAvatarUrl', 'followersCount', 'userFollowersCount'];

export function isAuthenticated(): boolean {
    return localStorage.getItem('isAuth') === 'true';
}

export function getUserId(): string | null {
    return localStorage.getItem('userId');
}

export function getSessionProfile() {
    return {
        name: localStorage.getItem('userName'),
        tag: localStorage.getItem('userTag'),
        avatarUrl: localStorage.getItem('userAvatarUrl'),
    };
}

export function saveSession(user: User): void {
    localStorage.setItem('isAuth', 'true');
    localStorage.setItem('userId', String(user.user_id));
    updateSessionProfile(user);
    window.dispatchEvent(new Event('app:session-changed'));
}

export function updateSessionProfile(user: User): void {
    localStorage.setItem('userName', user.name || '');
    localStorage.setItem('userTag', user.user_tag || '');
    localStorage.setItem('userAvatarUrl', user.avatar_url || '');
}

export function clearSession(): void {
    sessionKeys.forEach((key) => localStorage.removeItem(key));
    window.dispatchEvent(new Event('app:session-changed'));
}
