// Общие ограничения на тип и размер загружаемых изображений.
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const maxImageSize = 10 * 1024 * 1024;

// Проверяет формат и размер файла и возвращает текст ошибки при нарушении.
export function validateImageFile(file: File): string {
    if (file.type && !allowedImageTypes.has(file.type.toLowerCase())) {
        return 'Поддерживаются только JPEG, PNG, GIF и WebP';
    }
    if (file.size > maxImageSize) return 'Размер файла не должен превышать 10 МБ';
    return '';
}
