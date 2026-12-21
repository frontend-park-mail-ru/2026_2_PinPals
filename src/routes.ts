import { SharePage } from './pages/SharePage/SharePage';
import { SearchPage } from './pages/SearchPage/SearchPage';
import { SignUpPage } from './pages/SignUpPage/SignUpPage';
import { LoginPage } from './pages/LoginPage/LoginPage';
import { HomePage } from './pages/HomePage/HomePage';
import { PinPage } from './pages/PinPage/PinPage';
import { ProfilePage } from './pages/ProfilePage/ProfilePage';
import { ProfileEditPage } from './pages/ProfileEditPage/ProfileEditPage';
import { BoardPage } from './pages/BoardPage/BoardPage';
import { CreatePinPage } from './pages/CreatePinPage/CreatePinPage';
import { EditPinPage } from './pages/EditPinPage/EditPinPage';
import { CreateBoardPage } from './pages/CreateBoardPage/CreateBoardPage';
import { ChatPage } from './pages/ChatPage/ChatPage';
import { NotificationsPage } from './pages/NotificationsPage/NotificationsPage';
import type { Notifications } from './components/Notifications/Notifications';


/** Объект роутера, который страницы используют для переходов. */
export type Router = {
    navigateTo: (url: string) => void;
    replaceSearch: (search: string) => void;
    getBackUrl?: (fallback?: string) => string;
    navigateBack?: (fallback?: string) => void;
    refreshHeader?: () => void;
};

/** Описание одного маршрута приложения. */
export type AppRoute = {
    pattern: RegExp;
    requiresAuth?: boolean;
    pages: (match: RegExpExecArray, context: { router: Router; notifications: Notifications }) => Array<{
        key: string;
        instance: {
            render: () => HTMLElement;
            destroy?: () => void;
            refreshHeader?: () => void;
        };
    }>;
};

export const routes: AppRoute[] = [
    {
        pattern: /^\/share\/([a-zA-Z0-9_-]+)\/?$/,
        pages: (match, { router }) => [
            { key: `share:${match[1]}`, instance: new SharePage(match[1], router) },
        ],
    },
    {
        pattern: /^\/search\/?$/,
        pages: (_, { router }) => [{ key: 'search', instance: new SearchPage(router) }],
    },
    {
        pattern: /^\/chats\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [{ key: 'chats', instance: new ChatPage({ router }) }],
    },
    {
        pattern: /^\/notifications\/?$/,
        requiresAuth: true,
        pages: (_, { router, notifications }) => [
            { key: 'notifications', instance: new NotificationsPage(router, notifications) },
        ],
    },
    {
        pattern: /^\/profile\/subscriptions\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [{ key: 'subscriptions', instance: new SearchPage(router, 'subscriptions') }],
    },
    {
        pattern: /^\/profile\/edit\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'profile-edit', instance: new ProfileEditPage({ router }) },
        ],
    },
    {
        pattern: /^\/create-board\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'create-board', instance: new CreateBoardPage({ router, pinId: new URLSearchParams(window.location.search).get('pinId') }) },
        ],
    },
    {
        pattern: /^\/create-pin\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'create-pin', instance: new CreatePinPage({ router }) },
        ],
    },
    {
        pattern: /^\/board\/([^/]+)\/?$/,
        pages: (match, { router }) => [
            { key: `board:${match[1]}`, instance: new BoardPage(decodeURIComponent(match[1]), { router }) },
        ],
    },
    {
        pattern: /^\/profile\/pins\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'profile-pins', instance: new ProfilePage({ router, activeTab: 'pins' }) },
        ],
    },
    {
        pattern: /^\/profile\/boards\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'profile-boards', instance: new ProfilePage({ router, activeTab: 'boards' }) },
        ],
    },
    {
        pattern: /^\/profile\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [
            { key: 'profile-root', instance: new ProfilePage({ router, activeTab: 'pins' }) },
        ],
    },
    {
        pattern: /^\/profile\/(\d+)(?:\/(pins|boards))?\/?$/,
        requiresAuth: true,
        pages: (match, { router }) => [
            { key: `profile:${match[1]}:${match[2] || 'pins'}`, instance: new ProfilePage({
                router,
                userId: Number(match[1]),
                pinId: new URLSearchParams(window.location.search).get('pinId'),
                activeTab: match[2] === 'boards' ? 'boards' : 'pins',
            }) },
        ],
    },
    {
        pattern: /^\/pin\/(\d+)\/edit\/?$/,
        requiresAuth: true,
        pages: (match, { router }) => [
            { key: `pin-edit:${match[1]}`, instance: new EditPinPage(match[1], router) },
        ],
    },
    {
        pattern: /^\/pin\/(\d+)\/?$/,
        pages: (match, { router }) => [
            { key: `pin:${match[1]}`, instance: new PinPage(match[1], { router }) },
        ],
    },
    {
        pattern: /^\/signup\/?$/,
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
            { key: 'signup', instance: new SignUpPage({ router }) },
        ],
    },
    {
        pattern: /^\/login\/?$/,
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
            { key: 'login', instance: new LoginPage({ router }) },
        ],
    },
    {
        pattern: /.*/,
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
        ],
    },
];
