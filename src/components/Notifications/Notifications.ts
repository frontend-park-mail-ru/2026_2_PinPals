// Общее состояние панели уведомлений в меню и на отдельной странице.
import './Notifications.scss';
import template from './Notifications.hbs';
import notification from './notification.hbs';
import { fetchNotifications, fetchUnreadCount, markRead } from '../../api/social';
import { watchEvents } from '../../api/eventStream';
import { getUserId, isAuthenticated } from '../../data/session';
import type { AppNotification } from '../../types/models';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl } from '../../utils/images';

const messages = {
    new_pin: 'Новый пин. Нажмите, чтобы посмотреть',
    pin_like: 'Отметка «Нравится» на вашем пине',
    pin_comment: 'Новый комментарий к вашему пину',
    follow: 'У вас новый подписчик',
};

// Определяет, куда ведёт уведомление, по его типу и ресурсу.
function destination(item: AppNotification) {
    if (item.type === 'follow') return `/profile/${item.actor_id || item.resource_id}`;
    if (!item.resource_id) return '/home';
    const comment = item.comment_id ? `?comment=${item.comment_id}` : '';
    return `/pin/${item.resource_id}${comment}`;
}

export class Notifications {
    private panel: HTMLElement;
    private list: HTMLElement;
    private status: HTMLElement;
    private error: HTMLElement;
    private more: HTMLButtonElement;
    private readAll: HTMLButtonElement;
    private closeButton: HTMLButtonElement;
    private onPage = false;
    private beforeId?: number;
    private userId: string | null = null;
    private version = 0;
    private unreadCount = 0;
    private filter: HTMLDetailsElement;
    private filterValue = '';
    private sound: HTMLButtonElement;
    private audio?: AudioContext;
    private toast = document.createElement('a');
    private toastTimer: number;
    private activeTrigger: HTMLButtonElement | null = null;
    private disconnect?: () => void;

    // Выбирает фильтр и применяет его к списку.
    private selectFilter(value: string) {
        this.filterValue = value;
        this.filter.open = false;
        // Отмечает выбранную кнопку фильтра для интерфейса и скринридера.
        this.filter.querySelectorAll<HTMLButtonElement>('button[data-filter]').forEach(option => {
            const selected = option.dataset.filter === value;
            option.setAttribute('aria-pressed', String(selected));
            if (selected) this.filter.querySelector('summary span').textContent = option.textContent;
        });
    }

    // Создаёт панель уведомлений и связывает её с кнопкой в меню.
    constructor() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.panel = wrapper.firstElementChild as HTMLElement;
        this.list = this.panel.querySelector('.notifications-list');
        this.status = this.panel.querySelector('.notifications-status');
        this.error = this.panel.querySelector('.notifications-error');
        this.more = this.panel.querySelector('.notifications-more');
        this.readAll = this.panel.querySelector('.notifications-read');
        this.closeButton = this.panel.querySelector('.notifications-close');
        this.filter = this.panel.querySelector('.notification-filter');
        this.sound = this.panel.querySelector<HTMLButtonElement>('.notification-sound');
        // Применяет фильтр из выбранного пункта меню.
        this.filter.addEventListener('click', event => {
            const option = (event.target as Element).closest<HTMLButtonElement>('button[data-filter]');
            if (!option) return;
            this.selectFilter(option.dataset.filter);
            this.filter.querySelector('summary').focus();
            this.updateStatus(this.unreadCount > 0);
        });
        // Закрывает список фильтров, когда фокус уходит за его пределы.
        this.filter.addEventListener('focusout', event => {
            if (!this.filter.contains(event.relatedTarget as Node)) this.filter.open = false;
        });
        // Переключает звук, обновляет SVG-состояние и сохраняет настройку.
        this.sound.addEventListener('click', () => {
            const enabled = this.sound.getAttribute('aria-pressed') !== 'true';
            this.sound.setAttribute('aria-pressed', String(enabled));
            this.sound.setAttribute('aria-label', enabled ? 'Выключить звук' : 'Включить звук');
            this.sound.title = enabled ? 'Выключить звук уведомлений' : 'Включить звук уведомлений';
            localStorage.setItem(`alerts-sound:${this.userId}`, String(enabled));
            if (enabled) this.playSound();
        });
        // Воспроизводит сигнал о новом сообщении в чате.
        window.addEventListener('chat:incoming', () => this.playSound());
        this.toast.className = 'chat-toast notification-toast';
        this.toast.hidden = true;
        this.toast.setAttribute('aria-live', 'polite');
        // Скрывает всплывающее уведомление и помечает его прочитанным.
        this.toast.addEventListener('click', () => {
            this.toast.hidden = true;
            void this.read(Number(this.toast.dataset.id));
        });
        document.body.append(this.panel, this.toast);

        // Переключает панель обычным нажатием на колокольчик.
        document.addEventListener('click', event => {
            const trigger = (event.target as Element).closest<HTMLButtonElement>(
                '.header-notifications'
            );

            if (!trigger || !isAuthenticated() || event.button !== 0 ||
                event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                return;
            }

            event.preventDefault();

            if (this.panel.hidden) {
                this.open(trigger);
                this.closeButton.focus();
            } else {
                this.close();
            }
        });
        // Закрывает всплывающую панель кнопкой.
        this.closeButton.addEventListener('click', () => this.close());
        // Запрашивает следующую страницу уведомлений.
        this.more.addEventListener('click', () => this.load(this.beforeId));
        // Отмечает все уведомления прочитанными.
        this.readAll.addEventListener('click', () => this.read());
        // Обрабатывает переход по уведомлению и обновляет отметку прочтения.
        this.list.addEventListener('click', event => {
            const link = (event.target as Element).closest<HTMLAnchorElement>('a');
            if (!link) return;
            if (link.hasAttribute('data-unread')) void this.read(Number(link.dataset.id));
            this.close();
        });
        // Закрывает панель по Escape.
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !this.panel.hidden) this.close();
        });
        // Закрывает панель при нажатии вне неё и кнопки меню.
        document.addEventListener('click', event => {
            const target = event.target as Node;
            const trigger = (event.target as Element).closest('.header-notifications');
            if (!this.panel.hidden && !trigger && !this.panel.contains(target)) this.close();
        });
        // Перенастраивает уведомления после смены сессии.
        window.addEventListener('app:session-changed', () => this.syncSession());
        // Проверяет смену пользователя в другой вкладке.
        window.addEventListener('storage', () => this.syncSession());
        // Обновляет счётчик при изменении видимости вкладки.
        document.addEventListener('visibilitychange', () => this.refreshCount());
        // Скрывает всплывающую панель при смене раскладки.
        window.matchMedia('(max-width: 1024px)').addEventListener('change', () => this.close());

    }

    // На отдельной странице используем тот же DOM-элемент панели.
    mountPage(element: HTMLElement): void {
        this.close();
        this.onPage = true;
        this.panel.classList.add('notifications--page');
        element.append(this.panel);
        this.open();
    }

    // Возвращает панель из полноэкранного режима обратно в боковое меню.
    unmountPage(): void {
        this.hide();
        this.onPage = false;
        this.panel.classList.remove('notifications--page');
        document.body.append(this.panel);
    }

    // При смене пользователя сбрасываем статус и заново подписываемся на события.
    syncSession() {
        const userId = isAuthenticated() ? getUserId() : null;
        if (this.userId === userId) return;
        if (this.onPage) this.hide();
        else this.close();
        this.version++;
        this.disconnect?.();
        this.userId = userId;
        this.toast.hidden = true;
        const soundEnabled = localStorage.getItem(`alerts-sound:${userId}`) === 'true';
        this.sound.setAttribute('aria-pressed', String(soundEnabled));
        this.sound.setAttribute('aria-label', soundEnabled ? 'Выключить звук' : 'Включить звук');
        this.sound.title = soundEnabled ? 'Выключить звук уведомлений' : 'Включить звук уведомлений';
        if (userId) {
            this.disconnect = watchEvents('/api/v1/notifications/ws', /* Сверяет счётчик после восстановления канала уведомлений. */ () => this.refreshCount(), /* Разбирает событие уведомления и обновляет локальную панель. */ event => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'notification' && data.notification?.id) this.receive(data.notification);
                } catch {
                    void this.refreshCount();
                }
            });
        }
        this.unreadCount = 0;
        this.setUnread(false);
        if (this.onPage && userId) this.open();
        else void this.refreshCount();
    }

    // Обновляет визуальный индикатор и подпись кнопки уведомлений.
    private setUnread(unread: boolean) {
        document.querySelectorAll<HTMLButtonElement>('.header-notifications').forEach(button => {
            button.toggleAttribute('data-unread', unread);
            button.setAttribute(
                'aria-label',
                unread ? 'Уведомления, есть непрочитанные' : 'Уведомления'
            );
        });
    }

    // Проверяет на сервере количество непрочитанных уведомлений.
    private async refreshCount() {
        if (!this.userId || document.hidden) return;
        const version = this.version;
        try {
            const { count } = await fetchUnreadCount();
            if (version !== this.version) return;
            const changed = this.unreadCount !== count;
            this.unreadCount = count;
            this.setUnread(count > 0);
            if (this.panel.hidden || this.more.disabled) return;
            const scrolled = this.onPage ? window.scrollY : this.panel.scrollTop;
            if (changed && !scrolled) void this.load();
            else this.updateStatus(count > 0);
        } catch {
            // При временной потере сети оставляем последний известный статус.
        }
    }

    // Открывает панель и начинает загрузку её списка.
    private open(trigger?: HTMLButtonElement) {
        this.version++;
        this.activeTrigger = trigger || null;

        if (!this.onPage) {
            document.querySelectorAll<HTMLButtonElement>('.header-notifications')
                .forEach(button => button.setAttribute('aria-expanded', 'true'));
        }

        this.panel.hidden = false;
        this.selectFilter('');
        this.toast.hidden = true;
        this.panel.scrollTop = 0;
        this.status.textContent = 'Загружаем уведомления…';
        this.readAll.hidden = true;
        this.readAll.disabled = false;
        this.more.hidden = true;
        this.beforeId = undefined;

        void this.load();
        void this.refreshCount();
    }

    // Закрывает всплывающую панель уведомлений.
    close() {
        if (this.onPage || this.panel.hidden) return;
        this.hide();
        if (this.activeTrigger?.isConnected) {
            this.activeTrigger.focus({ preventScroll: true });
        }
        this.activeTrigger = null;
    }

    // Скрывает панель и сбрасывает её текущее состояние.
    private hide() {
        if (this.panel.hidden) return;
        this.version++;
        document.querySelectorAll<HTMLButtonElement>('.header-notifications')
            .forEach(button => button.setAttribute('aria-expanded', 'false'));
        this.panel.hidden = true;
        this.list.replaceChildren();

    }

    // Обновляет сообщение о состоянии списка и видимость кнопки прочтения.
    private updateStatus(unread: boolean) {
        if (this.more.disabled) return;
        this.readAll.hidden = !unread;
        this.list.querySelectorAll('.notification-day').forEach(/* Убирает временные элементы из списка уведомлений. */ element => element.remove());
        let day = '';
        for (const row of this.list.querySelectorAll<HTMLElement>('.notification')) {
            row.hidden = Boolean(this.filterValue && row.dataset.type !== this.filterValue);
            if (row.hidden || day === row.dataset.day) continue;
            day = row.dataset.day;
            const heading = document.createElement('h3');
            heading.className = 'notification-day';
            heading.textContent = day;
            row.before(heading);
        }
        if (!this.list.childElementCount) {
            this.status.textContent = 'У вас пока нет уведомлений';
        } else if (!day) {
            this.status.textContent = this.beforeId
                ? 'На загруженных страницах совпадений нет'
                : 'Таких уведомлений пока нет';
        } else {
            this.status.textContent = '';
        }
    }

    // Загружает порцию уведомлений и обновляет элементы панели.
    private async load(beforeId?: number) {
        const version = this.version;
        this.more.disabled = true;
        this.error.hidden = true;
        try {
            const page = await fetchNotifications(beforeId);
            if (version !== this.version) return;
            if (!beforeId) this.list.replaceChildren();
            for (const item of page.items) this.append(item);
            this.beforeId = page.next_before_id;
            this.more.hidden = !this.beforeId;
            this.more.textContent = 'Показать ещё';
            this.more.disabled = false;
            const unread = this.list.querySelectorAll('[data-unread]').length;
            this.unreadCount = this.beforeId ? Math.max(unread, this.unreadCount) : unread;
            this.setUnread(this.unreadCount > 0);
            this.updateStatus(this.unreadCount > 0);
        } catch {
            if (version !== this.version) return;
            this.status.textContent = '';
            this.error.textContent = 'Не удалось загрузить уведомления';
            this.error.hidden = false;
            this.more.hidden = false;
            this.more.disabled = false;
            this.more.textContent = 'Повторить';
        }
    }

    // Воспроизводит сигнал, если звук включён и браузер поддерживает его.
    private playSound() {
        if (this.sound.getAttribute('aria-pressed') !== 'true' || !window.AudioContext) return;
        this.audio ??= new AudioContext();
        const tone = this.audio.createOscillator();
        const volume = this.audio.createGain();
        tone.frequency.value = 660;
        volume.gain.value = 0.06;
        volume.gain.exponentialRampToValueAtTime(0.001, this.audio.currentTime + 0.22);
        tone.connect(volume).connect(this.audio.destination);
        tone.start();
        tone.stop(this.audio.currentTime + 0.23);
    }

    // Добавляет входящее уведомление, обновляет отметку и показывает подсказку.
    private receive(item: AppNotification) {
        if (this.list.querySelector(`[data-id="${item.id}"]`)) return;
        if (!item.read_at) {
            this.unreadCount++;
            this.setUnread(true);
            this.playSound();
            if (this.panel.hidden && !document.hidden) {
                const image = new Image(36, 36);
                image.alt = '';
                image.src = resolveAvatarUrl(item.actor_avatar_url);
                this.toast.replaceChildren(image, `${item.actor_name || item.actor_tag || 'Пользователь'} · ${messages[item.type]}`);
                this.toast.href = destination(item);
                this.toast.dataset.id = String(item.id);
                this.toast.hidden = false;
                clearTimeout(this.toastTimer);
                this.toastTimer = window.setTimeout(/* Автоматически скрывает всплывающее уведомление. */ () => { this.toast.hidden = true; }, 5000);
            }
        }
        if (!this.panel.hidden) {
            this.append(item, true);
            this.updateStatus(this.unreadCount > 0);
        }
    }

    // Вставляет уведомление в начало или конец списка.
    private append(item: AppNotification, first = false) {
        this.list.insertAdjacentHTML(first ? 'afterbegin' : 'beforeend', notification({
            day: new Date(item.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }),
            ...item, url: destination(item), name: item.actor_name || item.actor_tag || 'Пользователь',
            message: messages[item.type], avatar: resolveAvatarUrl(item.actor_avatar_url),
            time: new Date(item.created_at).toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit'
            }),
        }));

        const row = first ? this.list.firstElementChild : this.list.lastElementChild;
        const image = row.querySelector('img');
        // Подставляет стандартный аватар в строке уведомления.
        image.addEventListener('error', () => { image.src = DEFAULT_AVATAR_URL; }, { once: true });
    }

    // Сохраняет отметку о прочтении и обновляет панель.
    private async read(id?: number) {
        const version = this.version;
        this.readAll.disabled = true;
        try {
            await markRead(id);
            if (!id && version === this.version) {
                // Очищает отметки непрочитанного у отдельных строк.
                this.list.querySelectorAll('[data-unread]').forEach(link => {
                    link.removeAttribute('data-unread');
                    link.querySelector('.visually-hidden')?.remove();
                });
                this.error.hidden = true;
                this.unreadCount = 0;
                this.setUnread(false);
                this.updateStatus(false);
            }
            void this.refreshCount();
        } catch {
            if (version !== this.version) return;
            this.error.textContent = 'Не удалось отметить уведомления прочитанными';
            this.error.hidden = false;
        } finally {
            if (version === this.version) this.readAll.disabled = false;
        }
    }
}
