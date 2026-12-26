import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
// Поиск по пинам, доскам и пользователям.
import { isAuthenticated } from '../../data/session';
import { PAGE_SIZE } from '../../api/pageSize';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { appendBoardCards } from '../../components/BoardCard/appendBoardCards';
import { Header } from '../../components/Header/Header';
import { search, type SearchType } from '../../api/search';
import type { Router } from '../../routes';
import template from './SearchPage.hbs';
import { resolveAvatarUrl } from '../../utils/images';
import cards from './cards.hbs';
import './SearchPage.scss';

const labels = { pins: 'Пины', desks: 'Доски', users: 'Люди' };

export class SearchPage {
    private pinColumns = new PinColumns();
    private header: Header;
    private controller = new AbortController();

    constructor(router: Router) {
        this.header = new Header({ router });
    }

    // Читает параметры адреса, создаёт страницу и запускает загрузку результатов.
    render() {
        const params = new URLSearchParams(location.search);
        const query = (params.get('q') || '').trim();
        const requested = params.get('type');
        const type: SearchType =
            requested === 'users' || requested === 'desks'
                ? requested
                : 'pins';
        const tabs = Object.entries(labels).map(/* Готовит ссылку и состояние вкладки категории. */ ([key, label]) => ({
            label, active: type === key, href: '/search?' + new URLSearchParams({ q: query, type: key }),
        }));
        const needsLogin = type === 'users' && !isAuthenticated();
        const page = document.createElement('div');
        page.className = 'search-page';
        page.innerHTML = template({ tabs, needsLogin, query });
        page.prepend(this.header.render());
        const status = page.querySelector<HTMLElement>('[role="status"]');
        const results = page.querySelector<HTMLElement>('.search-results');
        const retry = page.querySelector<HTMLButtonElement>('button.search-retry');
        const gridClass = { pins: 'pins-grid', desks: 'profile-boards-grid', users: 'search-users-grid' };
        results.classList.add(gridClass[type]);
        let offset = 0;

        // Получает страницы результатов и добавляет подходящие карточки.
        const load = async () => {
            retry.hidden = true;
            status.replaceChildren(createLoadingSkeleton('Поиск', 'rows'));
            try {
                do {
                    const data = await search(type, query, offset, PAGE_SIZE, this.controller.signal);
                    if (this.controller.signal.aborted) return;
                    let count: number;
                    if ('pins' in data) {
                        this.pinColumns.append(results, data.pins);
                        count = data.pins.length;
                    } else if ('desks' in data) {
                        appendBoardCards(results, data.desks);
                        count = data.desks.length;
                    } else {
                        const users = data.users ?? [];
                        results.insertAdjacentHTML('beforeend', cards({ items: users.map(/* Готовит краткую карточку найденного пользователя. */ (user) => ({
                            href: `/profile/${user.user_id}`,
                            title: user.name || '@' + user.user_tag,
                            detail: user.name && user.user_tag ? '@' + user.user_tag : '',
                            image: resolveAvatarUrl(user.avatar_url),
                        })) }));
                        count = users.length;
                    }
                    offset += count;
                    if (count < PAGE_SIZE) break;
                } while (!this.controller.signal.aborted);
                status.textContent = offset ? '' : 'Попробуйте поискать по другим словам';
            } catch {
                if (this.controller.signal.aborted) return;
                status.textContent = 'Не удалось загрузить результаты';
                retry.textContent = 'Повторить';
                retry.hidden = false;
            }
        };
        retry.addEventListener('click', load);
        if (!query) {
            status.textContent = 'Что хотите найти?';
        } else if (Array.from(query).length > 100) {
            status.textContent = 'Введите запрос длиной от 1 до 100 символов';
        } else if (!needsLogin) {
            load();
        }
        return page;
    }

    // Обновляет верхнюю панель при смене состояния входа.
    refreshHeader() {
        this.header.refresh();
    }

    // Отменяет загрузку результатов и отключает обработчики страницы.
    destroy() {
        this.pinColumns.disconnect();
        this.controller.abort();
        this.header.destroy();
    }
}
