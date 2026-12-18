import { apiRequest } from './client';
import type { User } from '../types/models';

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
