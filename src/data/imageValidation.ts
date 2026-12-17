const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const maxImageSize = 10 * 1024 * 1024;

export function validateImageFile(file: File): string {
    if (file.type && !allowedImageTypes.has(file.type.toLowerCase())) {
        return 'Поддерживаются только JPEG, PNG, GIF и WebP.';
    }
    if (file.size > maxImageSize) return 'Размер файла не должен превышать 10 МБ.';
    return '';
}
