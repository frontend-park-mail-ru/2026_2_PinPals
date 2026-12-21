// Строка поиска с задержкой ввода и отправкой формы.

import './SearchBar.scss';
import template from './SearchBar.hbs';
import type { DomRoot } from '../../types/dom';

export interface SearchBarOptions {
    placeholder?: string;
    initialQuery?: string;
    debounceMs?: number;
    onSearch?: (query: string) => void;
}

/**
 * Поле поиска. Не знает ничего о страницах и о том, что делать с запросом —
 * просто дебаунсит ввод и зовёт переданный onSearch.
 */
export class SearchBar {
    placeholder: string;
    initialQuery: string;
    debounceMs: number;
    onSearch?: (query: string) => void;
    timer: ReturnType<typeof setTimeout> | null;
    element: DomRoot | null;
    /**
     * @param {Object} [options]
     * @param {string} [options.placeholder='Поиск']
     * @param {string} [options.initialQuery='']
     * @param {number} [options.debounceMs=300]
     * @param {(query: string) => void} [options.onSearch]
     */
    // Сохраняет начальное значение, задержку и обработчик поиска.
    constructor({ placeholder = 'Поиск', initialQuery = '', debounceMs = 300, onSearch }: SearchBarOptions = {}) {
        this.placeholder = placeholder;
        this.initialQuery = initialQuery;
        this.debounceMs = debounceMs;
        this.onSearch = onSearch;
        this.timer = null;
        /** @type {HTMLElement|null} */
        this.element = null;
    }

    // Отрисовывает поле и ждёт паузы во вводе перед вызовом обработчика.
    render() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({
            placeholder: this.placeholder,
            value: this.initialQuery,
        });
        this.element = wrapper.firstElementChild as DomRoot;

        const input = this.element.querySelector<HTMLInputElement>('.search-input');
        // Перезапускает задержку поиска при каждом изменении строки.
        input.addEventListener('input', () => {
            clearTimeout(this.timer);
            this.timer = setTimeout(/* Передаёт поисковый запрос после паузы во вводе. */ () => {
                // Если страницу уже размонтировали — не дёргаем колбэк
                if (!this.element?.isConnected) {
                    return;
                }
                this.onSearch?.(input.value.trim());
            }, this.debounceMs);
        });

        return this.element;
    }

    // При удалении строки поиска отменяем отложенный вызов обработчика.
    destroy(): void {
        clearTimeout(this.timer);
    }
}
