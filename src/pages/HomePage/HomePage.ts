// Главная лента с подгрузкой пинов по мере прокрутки.
import { createLink } from '../../components/createLink';
import './HomePage.scss';
import { HomeFeed, type HomeSort } from '../../data/homeFeed';
import { fetchFestivals } from '../../api/festivals';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { Header } from '../../components/Header/Header';
import template from './HomePage.hbs';
import type { Router } from '../../routes';


export class HomePage {
    private pinColumns = new PinColumns();
    private request = new AbortController();
    private pageEvents = new AbortController();
    router?: Router;
    header: Header | null;
    observer: IntersectionObserver | null;

    // Задаёт исходное состояние верхней панели и наблюдателя ленты.
    constructor({ router }: { router?: Router } = {}) {
        this.router = router;
        this.header = null;
        this.observer = null;
    }

    // Создаёт галерею и подключает подгрузку при прокрутке.
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});

        const homePage = wrapper.querySelector('.home-page');
        if (homePage) {
            this.header = new Header({ router: this.router });
            homePage.prepend(this.header.render());
        }

        const grid = wrapper.querySelector<HTMLElement>('.pins-grid');
        const loadError = wrapper.querySelector<HTMLElement>('#pinsLoadError');

        let feed = new HomeFeed('popular', this.request.signal);
        let isLoading = false;
        let sentinel: HTMLElement | null = null;
        const empty = homePage.querySelector<HTMLElement>('#homeEmpty');
        const loading = wrapper.querySelector('[data-feed-loading]');
        const banner = wrapper.querySelector<HTMLAnchorElement>('.home-festival-banner');
        void this.loadFestivalBanner(banner);

        // Запрашивает очередную порцию пинов и обновляет видимое состояние ленты.
        const loadPins = async () => {
            if (!grid || isLoading || !feed.hasMore) return;
            isLoading = true;
            const { signal } = this.request;
            const skeleton = grid.childElementCount === 0 ? this.createFeedSkeleton() : null;
            if (skeleton) loading.append(skeleton);

            try {
                const pins = await feed.next();
                if (signal.aborted) return;
                if (grid.isConnected && pins.length) this.pinColumns.append(grid, pins);
                if (!pins.length && !grid.querySelector('.pin-card')) {
                    empty.replaceChildren('Поделитесь первой идеей', createLink('pin'));
                    empty.removeAttribute('hidden');
                }
            } catch {
                if (!signal.aborted && loadError) {
                    loadError.textContent = 'Не удалось загрузить пины. Проверьте подключение и обновите страницу';
                    loadError.hidden = false;
                }
            } finally {
                skeleton?.remove();
                if (!signal.aborted) {
                    isLoading = false;
                    // Переподключаем наблюдение, если маркер всё ещё виден.
                    if (sentinel && this.observer) {
                        this.observer.unobserve(sentinel);
                        if (feed.hasMore) this.observer.observe(sentinel);
                    }
                }
            }
        };

        loadPins();

        if (grid && 'IntersectionObserver' in window) {
            sentinel = document.createElement('div');
            sentinel.className = 'pins-load-more-sentinel';
            sentinel.setAttribute('aria-hidden', 'true');
            grid.after(sentinel);

            this.observer = new IntersectionObserver(/* Подгружает ленту при прокрутке к её маркеру. */ (entries) => {
                if (!sentinel?.isConnected) { this.observer?.disconnect(); return; }
                if (entries.some(/* Проверяет появление маркера ленты в области наблюдения. */ (entry) => entry.isIntersecting)) loadPins();
            }, { rootMargin: '500px 0px' });

            this.observer.observe(sentinel);
        }

        const sort = wrapper.querySelector<HTMLDetailsElement>('.home-feed-sort');
        sort.addEventListener('focusout', event => {
            if (!sort.contains(event.relatedTarget as Node)) sort.open = false;
        });
        sort.addEventListener('click', event => {
            const option = (event.target as Element).closest<HTMLButtonElement>('button[data-sort]');
            if (!option) return;
            sort.querySelector('summary').focus();
            sort.open = false;
            if (option.getAttribute('aria-pressed') === 'true') return;
            sort.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
            option.setAttribute('aria-pressed', 'true');
            this.request.abort();
            this.request = new AbortController();
            feed = new HomeFeed(option.dataset.sort as HomeSort, this.request.signal);
            isLoading = false;
            this.pinColumns.disconnect();
            grid.replaceChildren();
            loading.replaceChildren();
            loadError.hidden = true;
            empty.hidden = true;
            void loadPins();
        });

        return wrapper;
    }

    private async loadFestivalBanner(banner: HTMLAnchorElement) {
        const { signal } = this.pageEvents;
        try {
            const { festivals } = await fetchFestivals('open', 1, 0, signal);
            const festival = festivals[0];
            if (signal.aborted || !festival || festival.closed || Date.parse(festival.ends_at) <= Date.now()) return;
            banner.querySelector('[data-festival-name]').textContent = festival.name;
            banner.hidden = false;
        } catch {
            // При недоступном API фестивалей главная лента остаётся доступной.
        }
    }

    private createFeedSkeleton(): HTMLElement {
        const skeleton = document.createElement('div');
        skeleton.className = 'pins-grid home-feed-skeleton';
        skeleton.setAttribute('role', 'status');
        skeleton.setAttribute('aria-label', 'Загрузка ленты');
        for (let index = 0; index < 6; index += 1) {
            const column = document.createElement('div');
            column.append(document.createElement('span'), document.createElement('span'));
            skeleton.append(column);
        }
        return skeleton;
    }

    // Обновляет верхнюю панель при смене состояния входа.
    refreshHeader() { this.header?.refresh(); }

    // Отключает наблюдение за лентой, карточками и верхней панелью.
    destroy() {
        this.request.abort();
        this.pageEvents.abort();
        this.pinColumns.disconnect();
        this.header?.destroy();
        this.header = null;
        this.observer?.disconnect();
        this.observer = null;
    }
}
