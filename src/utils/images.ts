// Общие правила для адресов изображений и аватаров.
/**
 * Приводит URL изображений backend к same-origin маршруту.
 * используется proxy /images -> pin_service. Пропускаем внешние URL без изменений.
 * @param {string|null|undefined} value
 * @returns {string}
 */
export function resolveImageUrl(value: string | null | undefined): string {
    if (typeof value !== 'string' || !value.trim()) return '';
    const raw = value.trim();

    if (/^(?:data:|blob:)/i.test(raw)) return raw;

    // Если путь уже начинается с нужного прокси-префикса картинок, отдаем как есть
    if (raw.startsWith('/images/')) return raw;

    // Если это относительный путь со старого бэкенда/мока без ведущего слэша
    if (raw.startsWith('images/')) return '/' + raw;

    try {
        // Если прилетел полный URL (например, с Unsplash)
        if (/^https?:\/\//i.test(raw)) {
            const parsed = new URL(raw);
            // Если этот URL ведет на наш же домен и содержит uploads/ или images/
            if (parsed.origin === location.origin) {
                if (parsed.pathname.startsWith('/uploads/')) {
                    return `/images/${parsed.pathname.split('/').pop()}`;
                }
                return parsed.pathname;
            }
            return raw;
        }

        // Если это локальный путь вида /uploads/filename.png
        if (raw.startsWith('/uploads/')) {
            return `/images/${raw.split('/').pop()}`;
        }

        // На случай, если бэкенд прислал просто чистое имя файла (например, "uuid.png")
        if (!raw.includes('/')) {
            return `/images/${raw}`;
        }

        return raw;
    } catch {
        return raw;
    }
}


export const DEFAULT_AVATAR_URL = '/img/default-avatar.svg';

/** Возвращает URL аватара или лапку по умолчанию, если аватара нет. */
export function resolveAvatarUrl(value: string | null | undefined): string {
    return resolveImageUrl(value) || DEFAULT_AVATAR_URL;
}
