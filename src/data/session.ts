// Состояние входа и данные пользователя, сохранённые в браузере.
import type { User } from '../types/models';

const sessionKeys = ['isAuth', 'userId', 'userName', 'userTag', 'userAvatarUrl', 'followersCount', 'userFollowersCount'];

// Проверяет локальную отметку об авторизации.
export function isAuthenticated(): boolean {
    return localStorage.getItem('isAuth') === 'true';
}

// Возвращает сохранённый идентификатор текущего пользователя.
export function getUserId(): string | null {
    return localStorage.getItem('userId');
}

// Читает имя, логин и аватар из локального состояния сессии.
export function getSessionProfile() {
    return {
        name: localStorage.getItem('userName'),
        tag: localStorage.getItem('userTag'),
        avatarUrl: localStorage.getItem('userAvatarUrl'),
    };
}

// Записывает признаки входа и данные пользователя.
export function saveSession(user: User): void {
    localStorage.setItem('isAuth', 'true');
    localStorage.setItem('userId', String(user.user_id));
    updateSessionProfile(user);
    window.dispatchEvent(new Event('app:session-changed'));
}

// Обновляет локальные сведения для отображения профиля.
export function updateSessionProfile(user: User): void {
    localStorage.setItem('userName', user.name || '');
    localStorage.setItem('userTag', user.user_tag || '');
    localStorage.setItem('userAvatarUrl', user.avatar_url || '');
}

// Удаляет сохранённые данные сессии.
export function clearSession(): void {
    sessionKeys.forEach(/* Удаляет каждый ключ, относящийся к сессии. */ (key) => localStorage.removeItem(key));
    window.dispatchEvent(new Event('app:session-changed'));
}
