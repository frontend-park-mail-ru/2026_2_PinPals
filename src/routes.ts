// Связываем адреса с основными страницами и окнами поверх них.
import { SharePage } from './pages/SharePage/SharePage';
import { SearchPage } from './pages/SearchPage/SearchPage';
import { SignUpPage } from './pages/SignUpPage/SignUpPage';
import { LoginPage } from './pages/LoginPage/LoginPage';
import { HomePage } from './pages/HomePage/HomePage';
import { PinPage } from './pages/PinPage/PinPage';
import { ProfilePage } from './pages/ProfilePage/ProfilePage';
import type { ProfileTab } from './pages/ProfilePage/ProfileView';
import { ProfileEditPage } from './pages/ProfileEditPage/ProfileEditPage';
import { BoardPage } from './pages/BoardPage/BoardPage';
import { CreatePinPage } from './pages/CreatePinPage/CreatePinPage';
import { EditPinPage } from './pages/EditPinPage/EditPinPage';
import { CreateBoardPage } from './pages/CreateBoardPage/CreateBoardPage';
import { ChatPage } from './pages/ChatPage/ChatPage';
import { NotificationsPage } from './pages/NotificationsPage/NotificationsPage';
import { FestivalPage } from './pages/FestivalPage/FestivalPage';
import { AdminPage } from './pages/AdminPage/AdminPage';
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

// Роутер перебирает правила сверху вниз и использует первое совпадение.
export const routes: AppRoute[] = [
    {
        pattern: /^\/admin\/moderation\/?$/,
        requiresAuth: true,
        pages: (_, { router }) => [{ key: 'admin-moderation', instance: new AdminPage(router) }],
    },
    {
        pattern: /^\/festival\/?$/,
        pages: (_, { router }) => [{ key: 'festival', instance: new FestivalPage(router) }],
    },
    {
        pattern: /^\/festivals\/archive\/?$/,
        pages: (_, { router }) => [{ key: 'festival-archive', instance: new FestivalPage(router, undefined, true) }],
    },
    {
        pattern: /^\/festivals\/(\d+)\/?$/,
        pages: (match, { router }) => [
            { key: `festival:${match[1]}`, instance: new FestivalPage(router, Number(match[1])) },
        ],
    },
    {
        pattern: /^\/share\/([a-zA-Z0-9_-]+)\/?$/,
        // Открывает страницу общей ссылки по токену из адреса.
        pages: (match, { router }) => [
            { key: `share:${match[1]}`, instance: new SharePage(match[1], router) },
        ],
    },
    {
        pattern: /^\/search\/?$/,
        // Создаёт страницу поиска.
        pages: (_, { router }) => [{ key: 'search', instance: new SearchPage(router) }],
    },
    {
        pattern: /^\/chats\/?$/,
        requiresAuth: true,
        // Создаёт страницу личных чатов.
        pages: (_, { router }) => [{ key: 'chats', instance: new ChatPage({ router }) }],
    },
    {
        pattern: /^\/notifications\/?$/,
        requiresAuth: true,
        // Передаёт общий компонент уведомлений странице уведомлений.
        pages: (_, { router, notifications }) => [
            { key: 'notifications', instance: new NotificationsPage(router, notifications) },
        ],
    },
    {
        pattern: /^\/profile\/(subscriptions|liked|history)\/?$/,
        requiresAuth: true,
        pages: (match, { router }) => [
            { key: `profile-${match[1]}`, instance: new ProfilePage({ router, activeTab: match[1] as ProfileTab }) },
        ],
    },
    {
        pattern: /^\/profile\/edit\/?$/,
        requiresAuth: true,
        // Создаёт страницу настроек профиля.
        pages: (_, { router }) => [
            { key: 'profile-edit', instance: new ProfileEditPage({ router }) },
        ],
    },
    {
        pattern: /^\/create-board\/?$/,
        requiresAuth: true,
        // Открывает создание доски с пином из параметра адреса.
        pages: (_, { router }) => [
            { key: 'create-board', instance: new CreateBoardPage({ router, pinId: new URLSearchParams(window.location.search).get('pinId') }) },
        ],
    },
    {
        pattern: /^\/create-pin\/?$/,
        requiresAuth: true,
        // Создаёт страницу публикации пина.
        pages: (_, { router }) => [
            { key: 'create-pin', instance: new CreatePinPage({ router }) },
        ],
    },
    {
        pattern: /^\/board\/([^/]+)\/?$/,
        // Передаёт идентификатор доски из адреса её странице.
        pages: (match, { router }) => [
            { key: `board:${match[1]}`, instance: new BoardPage(decodeURIComponent(match[1]), { router }) },
        ],
    },
    {
        pattern: /^\/profile\/pins\/?$/,
        requiresAuth: true,
        // Открывает вкладку своих пинов.
        pages: (_, { router }) => [
            { key: 'profile-pins', instance: new ProfilePage({ router, activeTab: 'pins' }) },
        ],
    },
    {
        pattern: /^\/profile\/boards\/?$/,
        requiresAuth: true,
        // Открывает вкладку своих досок.
        pages: (_, { router }) => [
            { key: 'profile-boards', instance: new ProfilePage({ router, activeTab: 'boards' }) },
        ],
    },
    {
        pattern: /^\/profile\/?$/,
        requiresAuth: true,
        // Открывает собственный профиль на вкладке пинов.
        pages: (_, { router }) => [
            { key: 'profile-root', instance: new ProfilePage({ router, activeTab: 'pins' }) },
        ],
    },
    {
        pattern: /^\/profile\/(\d+)(?:\/(pins|boards))?\/?$/,
        requiresAuth: true,
        // Открывает профиль указанного пользователя на нужной вкладке.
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
        // Создаёт форму редактирования пина из адреса.
        pages: (match, { router }) => [
            { key: `pin-edit:${match[1]}`, instance: new EditPinPage(match[1], router) },
        ],
    },
    {
        pattern: /^\/pin\/(\d+)\/?$/,
        // Открывает страницу просмотра выбранного пина.
        pages: (match, { router }) => [
            { key: `pin:${match[1]}`, instance: new PinPage(match[1], { router }) },
        ],
    },
    {
        pattern: /^\/signup\/?$/,
        // Размещает окно регистрации поверх главной ленты.
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
            { key: 'signup', instance: new SignUpPage({ router }) },
        ],
    },
    {
        pattern: /^\/login\/?$/,
        // Размещает окно входа поверх главной ленты.
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
            { key: 'login', instance: new LoginPage({ router }) },
        ],
    },
    {
        pattern: /.*/,
        // Открывает главную ленту.
        pages: (_, { router }) => [
            { key: 'home', instance: new HomePage({ router }) },
        ],
    },
];
