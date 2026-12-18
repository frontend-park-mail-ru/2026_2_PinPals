import { isAuthenticated } from '../../data/session';
import { fetchMySubscriptions } from '../../api/user';
import { PAGE_SIZE } from '../../api/pageSize';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { appendBoardCards } from '../../components/BoardCard/appendBoardCards';
import { Header } from '../../components/Header/Header';
import { search, type SearchType } from '../../api/search';
import type { Router } from '../../routes';
import template from './SearchPage.hbs';
import { resolveAvatarUrl } from '../../utils/images';
import cards from './cards.hbs';
import { appendAuthorCards } from './appendAuthorCards';
import './SearchPage.scss';

const labels = { pins: 'Пины', desks: 'Доски', users: 'Люди' };

export class SearchPage {
    private pinColumns = new PinColumns();
    private header: Header;
    private controller = new AbortController();

    constructor(router: Router, private mode: 'search' | 'subscriptions' = 'search') {
        this.header = new Header({ router });
    }

    render() {
        const subscriptions = this.mode === 'subscriptions';
        const params = new URLSearchParams(subscriptions ? '' : location.search);
        const query = (params.get('q') || '').trim();
        const requested = subscriptions ? 'users' : params.get('type');
        const type: SearchType =
            requested === 'users' || requested === 'desks'
                ? requested
                : 'pins';
        const tabs = Object.entries(labels).map(([key, label]) => ({
            label, active: type === key, href: '/search?' + new URLSearchParams({ q: query, type: key }),
        }));
        const needsLogin = type === 'users' && !isAuthenticated();
        const page = document.createElement('div');
        page.className = 'search-page';
        page.innerHTML = template({ tabs, needsLogin, query, subscriptions });
        page.prepend(this.header.render());
        const status = page.querySelector<HTMLElement>('[role="status"]');
        const results = page.querySelector<HTMLElement>('.search-results');
        const retry = page.querySelector<HTMLButtonElement>('button.search-retry');
        const gridClass = { pins: 'pins-grid', desks: 'profile-boards-grid', users: 'search-users-grid' };
        results.classList.add(subscriptions ? gridClass.desks : gridClass[type]);
        let offset = 0;

        const load = async () => {
            retry.hidden = true;
            status.textContent = subscriptions ? 'Загружаем подписки…' : 'Ищем…';
            try {
                do {
                    const data = subscriptions
                        ? await fetchMySubscriptions(offset, PAGE_SIZE, this.controller.signal)
                        : await search(type, query, offset, PAGE_SIZE, this.controller.signal);
                    if (this.controller.signal.aborted) return;
                    let count: number;
                    if ('pins' in data) {
                        this.pinColumns.append(results, data.pins);
                        count = data.pins.length;
                    } else if ('desks' in data) {
                        appendBoardCards(results, data.desks);
                        count = data.desks.length;
                    } else if (subscriptions) {
                        const users = data.users ?? [];
                        void appendAuthorCards(results, users, this.controller.signal);
                        count = users.length;
                    } else {
                        const users = data.users ?? [];
                        results.insertAdjacentHTML('beforeend', cards({ items: users.map((user) => ({
                            href: `/profile/${user.user_id}`,
                            title: user.name || '@' + user.user_tag,
                            detail: user.name && user.user_tag ? '@' + user.user_tag : '',
                            image: resolveAvatarUrl(user.avatar_url),
                        })) }));
                        count = users.length;
                    }
                    offset += count;
                    if (count < PAGE_SIZE) break;
                    if (subscriptions) {
                        retry.textContent = 'Показать ещё';
                        retry.hidden = false;
                        break;
                    }
                } while (!this.controller.signal.aborted);
                status.textContent = offset ? '' : subscriptions ? 'Подпишитесь на любимых авторов, и они появятся здесь' : 'Попробуйте поискать по другим словам';
            } catch {
                if (this.controller.signal.aborted) return;
                status.textContent = subscriptions ? 'Не удалось загрузить подписки' : 'Не удалось загрузить результаты';
                retry.textContent = 'Повторить';
                retry.hidden = false;
            }
        };
        retry.addEventListener('click', load);
        if (!subscriptions && !query) {
            status.textContent = 'Что хотите найти?';
        } else if (Array.from(query).length > 100) {
            status.textContent = 'Введите запрос длиной от 1 до 100 символов';
        } else if (!needsLogin) {
            load();
        }
        return page;
    }

    refreshHeader() {
        this.header.refresh();
    }

    destroy() {
        this.pinColumns.disconnect();
        this.controller.abort();
        this.header.destroy();
    }
}
