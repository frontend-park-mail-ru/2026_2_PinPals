// Структуры данных, которыми обмениваются API и интерфейс.

export interface ChatMessage {
    message_id: number;
    chat_id: number;
    author_id: number;
    author_name: string;
    author_tag: string;
    body: string;
    deleted_at?: string | null;
    related_to?: number | null;
    created_at: string;
}

export interface Chat {
    unread_count: number;
    last_read_message_id: number;
    chat_id: number;
    participant: User;
    name: string;
    created_at: string;
    last_message?: ChatMessage | null;
    updated_at: string;
}

export interface User {
    user_id: number;
    name: string;
    user_tag: string;
    birth_date?: string | null;
    description?: string | null;
    avatar_url?: string | null;
    followers_count?: number;
    is_subscribed?: boolean;
    created_at?: string;
}

export interface Pin {
    pin_id: number | string;
    creator_id?: number | string;
    author?: Pick<User, 'user_id' | 'name' | 'user_tag' | 'avatar_url' | 'followers_count' | 'is_subscribed'> | null;
    image_url: string;
    name?: string | null;
    description?: string | null;
    tags?: string[];
    created_at?: string;
}

export interface PinCursor {
    id: number;
    created_at: string;
}

export interface Festival {
    id: number;
    name: string;
    description: string;
    created_at: string;
    ends_at: string;
    closed_at: string | null;
    closed: boolean;
}

export interface FestivalProfile {
    is_admin: boolean;
    coins: number;
    wins: number;
}

export interface FestivalQuota {
    remaining: number;
    eligible_at: string;
    can_submit: boolean;
    status: 'none' | 'participated' | 'won';
    place: number;
    reward: number;
}

export type FestivalSort = 'votes' | 'date' | 'oldest' | 'likes';

export interface FestivalPin {
    pin_id: number;
    author_id: number;
    name: string;
    image_url: string;
    likes: number;
    votes: number;
    voted: boolean;
    author: string;
}

export interface FestivalRank {
    place: number;
    author_id: number;
    author: string;
    avatar_url: string;
    votes: number;
    wins: number;
    reward: number;
    best_pin: FestivalPin | null;
}

export interface FestivalDetails {
    festival: Festival;
    notice: string;
    participation: FestivalQuota | null;
}

export interface PinSearchResponse {
    pins: Pin[];
    next_cursor?: PinCursor | null;
}

export interface Desk {
    desk_id: number | string;
    creator_id?: number | string;
    name: string;
    description?: string | null;
    avatar_img_url?: string | null;
    entry_status: 0 | 1 | 2;
    pins?: Pin[];
    pins_count?: number;
    preview_images?: string[];
    created_at?: string;
}

export interface Comment {
    parent_id?: number;
    author_avatar_url?: string | null;
    id: number;
    pin_id: number;
    author_id: number;
    author_name: string;
    author_tag: string;
    body: string;
    created_at: string;
    updated_at: string;
}

export interface AppNotification {
    id: number;
    actor_avatar_url?: string | null;
    type: 'new_pin' | 'pin_like' | 'pin_comment' | 'follow';
    resource_type?: string;
    resource_id?: number;
    comment_id?: number;
    actor_id?: number;
    actor_name?: string;
    actor_tag?: string;
    created_at: string;
    read_at?: string;
}

export interface Share {
    id: number;
    resource_type: 'pin' | 'desk';
    resource_id: number;
    created_at: string;
    expires_at?: string;
    revoked_at?: string;
}

export interface ShareView {
    share_id: number;
    resource_type: Share['resource_type'];
    resource_id: number;
    title: string;
    description?: string;
    image_url?: string;
    owner_id: number;
    owner_name: string;
    owner_tag: string;
    created_at: string;
}

export interface LikeStatistics {
    likes_count: number;
    liked_by_me?: boolean;
    is_liked?: boolean;
}

/** Ошибка, сформированная Go-бэкендом. message поддерживается dev-моком. */
// Форматы ошибок основного API и прокси.
export interface BackendErrorPayload {
    error: string;
    message?: string;
}

/** Ошибка валидации Go-бэкенда с привязкой ошибок к полям. */
export interface BackendValidationErrorPayload extends BackendErrorPayload {
    fields: Record<string, string>;
}

/** Ошибка, сформированная Node-прокси (production server.js). */
export interface ProxyErrorPayload {
    message: string;
}

export type ApiResponseError = BackendErrorPayload | BackendValidationErrorPayload | ProxyErrorPayload;

export interface ApiError extends Error {
    status?: number;
    fields?: Record<string, string>;
    payload?: ApiResponseError | null;
}
