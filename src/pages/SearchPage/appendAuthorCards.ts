// Отрисовка карточек авторов с коллажами из их пинов.
import { renderCollageCard } from '../../components/BoardCard/BoardCard';
import { pinPages } from '../../data/pins';
import type { User } from '../../types/models';
import { resolveAvatarUrl } from '../../utils/images';

// Добавляет карточки авторов и догружает изображения для их коллажей.
export async function appendAuthorCards(container: HTMLElement, users: User[], signal: AbortSignal) {
    if (!users.length) return;
    const pending = new Map(users.map(/* Собирает данные автора и создаёт его карточку. */ user => {
        const info = {
            href: `/profile/${user.user_id}`,
            title: user.name || user.user_tag,
            author: { avatar: resolveAvatarUrl(user.avatar_url), tag: user.user_tag },
        };
        const images: string[] = [];
        const card = renderCollageCard(info, images);
        container.append(card);
        return [String(user.user_id), { info, images, card }];
    }));

    // Один проход по ленте для всех авторов на странице подписок.
    try {
        for await (const pins of pinPages(signal)) {
            if (signal.aborted) return;
            const changed = new Set<string>();
            for (const pin of pins) {
                const id = String(pin.creator_id ?? pin.author?.user_id);
                const entry = pending.get(id);
                if (!entry || !pin.image_url || entry.images.length === 3) continue;
                entry.images.push(pin.image_url);
                changed.add(id);
            }
            for (const id of changed) {
                const { card, info, images } = pending.get(id);
                const updated = renderCollageCard(info, images);
                card.firstElementChild.replaceWith(updated.firstElementChild);
                if (images.length === 3) pending.delete(id);
            }
            if (!pending.size) break;
        }
    } catch {
        // Профили остаются доступны, даже если лента не загрузилась.
    }
}
