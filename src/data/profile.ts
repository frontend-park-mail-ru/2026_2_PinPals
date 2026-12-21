// Подбираем данные об авторе и формируем изменения профиля для API.
import { fetchPinById } from '../api/pins';
import { fetchUserProfile } from '../api/user';
import type { User } from '../types/models';
import { isApiError } from '../utils/errors';

// Берёт сведения об авторе из пина или загружает его профиль напрямую.
export async function loadAuthorSummary(userId: string, pinId: string | null): Promise<User | null> {
    if (pinId) {
        const { author } = await fetchPinById(pinId);
        return author && String(author.user_id) === userId ? author : null;
    }

    try {
        return await fetchUserProfile(Number(userId));
    } catch (error: unknown) {
        if (isApiError(error) && (error.status === 404 || error.status === 405)) return null;
        throw error;
    }
}

type ProfileDraft = Pick<User, 'name' | 'user_tag' | 'description' | 'birth_date'>;
type ProfilePatch = Partial<ProfileDraft & Pick<User, 'avatar_url'>>;

// Собирает значения изменённых полей профиля для отправки.
export function getProfilePatch(previous: User | null, draft: ProfileDraft, avatarCleared: boolean): ProfilePatch {
    const patch: ProfilePatch = {};
    if (draft.name !== (previous?.name || '')) patch.name = draft.name;
    if (draft.user_tag !== (previous?.user_tag || '')) patch.user_tag = draft.user_tag;
    if (draft.birth_date && draft.birth_date !== previous?.birth_date?.slice(0, 10)) {
        patch.birth_date = `${draft.birth_date}T00:00:00.000Z`;
    }
    if (draft.description !== (previous?.description || '')) patch.description = draft.description || null;
    if (avatarCleared && previous?.avatar_url) patch.avatar_url = null;
    return patch;
}
