import { fetchPinById } from '../api/pins';
import { fetchUserProfile } from '../api/user';
import type { User } from '../types/models';
import { isApiError } from '../utils/errors';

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

type ProfileDraft = Pick<User, 'name' | 'user_tag' | 'description'>;
type ProfilePatch = Partial<ProfileDraft & Pick<User, 'avatar_url'>>;

export function getProfilePatch(previous: User | null, draft: ProfileDraft, avatarCleared: boolean): ProfilePatch {
    const patch: ProfilePatch = {};
    if (draft.name !== (previous?.name || '')) patch.name = draft.name;
    if (draft.user_tag !== (previous?.user_tag || '')) patch.user_tag = draft.user_tag;
    if (draft.description !== (previous?.description || '')) patch.description = draft.description || null;
    if (avatarCleared && previous?.avatar_url) patch.avatar_url = null;
    return patch;
}
