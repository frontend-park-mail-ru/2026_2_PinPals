import './Sidebar.scss';
import template from './Sidebar.hbs';

/**
 * Боковое меню. Создаётся один раз в app.ts и живёт поверх любых страниц.
 * Ссылки обрабатывает глобальный обработчик кликов роутера.
 */
export class Sidebar {
    private element: HTMLElement | null = null;

    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as HTMLElement;

        return this.element;
    }

    setActivePath(pathname: string): void {
        const path = pathname.replace(/\/$/, '') || '/home';
        for (const link of this.element.querySelectorAll('.sidebar-item')) {
            if (link.getAttribute('href') === path) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        }
    }

}
