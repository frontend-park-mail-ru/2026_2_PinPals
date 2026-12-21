// Запросы регистрации, входа и завершения сессии.
import { apiRequest } from './client';
import type { User } from '../types/models';

// Отправляет данные регистрации и возвращает созданный профиль.
export async function signUpUser(username: string, nickname: string, password: string, birthdate: string): Promise<User> {

    // Преобразуем введённую дату рождения в формат, принятый API.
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

// Передаёт логин и пароль серверу и получает данные пользователя.
export async function loginUser(username: string, password: string): Promise<{ user: User }> {
    return apiRequest<{ user: User }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ user_tag: username, password }),
    });
}

// Завершает текущую сессию на сервере.
export async function logoutUser() {
    return apiRequest('/api/v1/auth/logout', {
        method: 'POST',
    });
}
