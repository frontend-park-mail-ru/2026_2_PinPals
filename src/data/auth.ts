// Обновляем состояние сессии после регистрации, входа и выхода.
import { loginUser, logoutUser, signUpUser } from '../api/auth';
import { clearSession, saveSession } from './session';

// Выполняет вход и сохраняет данные пользователя для интерфейса.
export async function signIn(username: string, password: string): Promise<void> {
    const { user } = await loginUser(username, password);
    saveSession(user);
}

// Регистрирует аккаунт и сохраняет данные новой сессии.
export async function register(username: string, password: string, birthdate: string): Promise<void> {
    await signUpUser(username, username, password, birthdate);
    await signIn(username, password);
}

// Завершает сессию и удаляет её локальные данные.
export async function signOut(): Promise<void> {
    try {
        await logoutUser();
    } catch (error: unknown) {
        console.warn('Не удалось завершить сессию на сервере', error);
    }
    clearSession();
}
