// Ограничение длины текста сообщений и способ её подсчёта.
export const CHAT_MESSAGE_LIMIT = 4000;

/** Считаем кодовые точки Unicode по правилам сервера. */
export function getMessageLength(text: string): number {
    return Array.from(text.trim()).length;
}
