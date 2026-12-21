// Загружаем данные публикации для просмотра сведений о ссылке.
import { fetchBoardById } from '../../api/boards';
import { fetchPinById } from '../../api/pins';
import { fetchShare } from '../../api/social';
import { fetchUserProfile } from '../../api/user';
import type { Share } from '../../types/models';
import { resolveImageUrl } from '../../utils/images';
import template from './ShareInfo.hbs';

// Сервер возвращает URL только в момент создания ссылки.
export function shareKey(userId: string, share: Share) {
    return `share:${userId}:${share.id}:${share.created_at}`;
}

// Получает сведения о пине или доске для карточки ссылки.
async function loadResource(share: Share, url: string) {
    if (url) {
        const token = new URL(url).pathname.split('/').pop();
        const view = await fetchShare(token);
        if (view.share_id !== share.id || view.resource_type !== share.resource_type ||
            view.resource_id !== share.resource_id) throw new Error('Ссылка не соответствует публикации');
        return {
            title: view.title, description: view.description, image: view.image_url,
            owner: view.owner_name || view.owner_tag,
        };
    }

    // Для старых ссылок известны только тип и ID публикации.
    if (share.resource_type === 'pin') {
        const pin = await fetchPinById(share.resource_id);
        return {
            title: pin.name, description: pin.description, image: pin.image_url,
            owner: pin.author?.name || pin.author?.user_tag,
        };
    }
    const board = await fetchBoardById(share.resource_id);
    if (board.entry_status !== 0) throw new Error('Доска закрыта');
    const owner = board.creator_id ? await fetchUserProfile(Number(board.creator_id)).catch(/* Позволяет показать доску, если профиль автора недоступен. */ (): null => null) : null;
    return {
        title: board.name, description: board.description,
        image: board.avatar_img_url || board.pins?.[0]?.image_url,
        owner: owner?.name || owner?.user_tag,
    };
}

// Готовит заголовок и разметку сведений о выбранной ссылке.
export async function shareDetails(share: Share, url: string) {
    const resource = await loadResource(share, url);
    const pin = share.resource_type === 'pin';
    const html = template({
        ...share, ...resource, url,
        image: resolveImageUrl(resource.image),
        href: `/${pin ? 'pin' : 'board'}/${share.resource_id}`,
        kind: pin ? 'Пин' : 'Доска',
        action: pin ? 'пин' : 'доску',
        created: new Date(share.created_at).toLocaleString('ru-RU'),
        expires: share.expires_at ? new Date(share.expires_at).toLocaleString('ru-RU') : 'Бессрочно',
    });
    return { html, title: resource.title };
}
