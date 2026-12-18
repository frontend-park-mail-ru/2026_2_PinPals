import { createLink } from '../../components/createLink';
import './HomePage.scss';
import { HomeFeed } from '../../data/homeFeed';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { Header } from '../../components/Header/Header';
import template from './HomePage.hbs';
import type { Router } from '../../routes';


export class HomePage {
    private pinColumns = new PinColumns();
    router?: Router;
    header: Header | null;
    observer: IntersectionObserver | null;

    constructor({ router }: { router?: Router } = {}) {
        this.router = router;
        this.header = null;
        this.observer = null;
    }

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

        const feed = new HomeFeed();
        let isLoading = false;
        let sentinel: HTMLElement | null = null;

        const loadPins = async () => {
            if (!grid || isLoading || !feed.hasMore) return;
            isLoading = true;

            try {
                const pins = await feed.next();
                if (grid.isConnected && pins.length) this.pinColumns.append(grid, pins);
                if (!pins.length && !grid.querySelector('.pin-card')) {
                    const empty = homePage.querySelector('#homeEmpty');
                    empty.replaceChildren('Поделитесь первой идеей', createLink('pin'));
                    empty.removeAttribute('hidden');
                }
            } catch {
                if (loadError) {
                    loadError.textContent = 'Не удалось загрузить пины. Проверьте подключение и обновите страницу';
                    loadError.hidden = false;
                }
            } finally {
                isLoading = false;
                // Если sentinel всё ещё на экране, observer сам не сработает,
                // поэтому перезапускаем наблюдение, чтобы подгрузка продолжилась.
                if (feed.hasMore && sentinel && this.observer) {
                    this.observer.unobserve(sentinel);
                    this.observer.observe(sentinel);
                }
            }
        };

        loadPins();

        if (grid && 'IntersectionObserver' in window) {
            sentinel = document.createElement('div');
            sentinel.className = 'pins-load-more-sentinel';
            sentinel.setAttribute('aria-hidden', 'true');
            sentinel.dataset.loadMore = '';
            grid.append(sentinel);

            this.observer = new IntersectionObserver((entries) => {
                if (!sentinel?.isConnected) { this.observer?.disconnect(); return; }
                if (entries.some((entry) => entry.isIntersecting)) loadPins();
            }, { rootMargin: '500px 0px' });

            this.observer.observe(sentinel);
        }

        return wrapper;
    }

    refreshHeader() { this.header?.refresh(); }

    destroy() {
        this.pinColumns.disconnect();
        this.header?.destroy();
        this.header = null;
        this.observer?.disconnect();
        this.observer = null;
    }
}
