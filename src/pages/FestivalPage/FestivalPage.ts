import './FestivalPage.scss';
import {
    closeFestival, createFestival, fetchFestival, fetchFestivalLeaderboard, fetchFestivalPins,
    fetchFestivalProfile, fetchFestivalQuota, fetchFestivals, fetchPinFestivals, setFestivalVote, submitFestivalPin,
} from '../../api/festivals';
import { PAGE_SIZE } from '../../api/pageSize';
import { Header } from '../../components/Header/Header';
import { confirmAction } from '../../components/Modal/confirmAction';
import { PinColumns } from '../../components/PinCard/pinColumns';
import { PinCard } from '../../components/PinCard/PinCard';
import { createLoadingSkeleton } from '../../components/createLoadingSkeleton';
import { animateLike } from '../../utils/animateLike';
import { formatCount } from '../../utils/formatCount';
import { loadMyPins } from '../../data/pins';
import { getUserId, isAuthenticated } from '../../data/session';
import type { Router } from '../../routes';
import type { DomRoot } from '../../types/dom';
import type { FestivalDetails, FestivalPin, FestivalProfile, FestivalSort, Pin } from '../../types/models';
import { getErrorMessage, isApiError } from '../../utils/errors';
import { DEFAULT_AVATAR_URL, resolveAvatarUrl, resolveImageUrl } from '../../utils/images';
import contentTemplate from './FestivalContent.hbs';
import itemsTemplate from './FestivalItems.hbs';
import template from './FestivalPage.hbs';

const WORK_LIMIT = 5;
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' });
type Section = 'works' | 'leaderboard' | 'rules' | 'archive';

function formatFestivalDate(date: Date): string {
    return dateFormat.formatToParts(date)
        .filter(part => part.type !== 'literal')
        .map(part => part.value)
        .join(' ');
}

function festivalDates(festival: FestivalDetails['festival']) {
    const endTime = festival.closed_at || festival.ends_at;
    return {
        startDate: formatFestivalDate(new Date(festival.created_at)),
        endDate: formatFestivalDate(new Date(endTime)),
        endTime,
    };
}

export class FestivalPage {
    private element: DomRoot;
    private content: DomRoot;
    private header: Header;
    private events = new AbortController();
    private pinColumns = new PinColumns();
    private listRequest?: AbortController;
    private pickerRequest?: AbortController;
    private deadlineTimer?: ReturnType<typeof setTimeout>;
    private countdownTimer?: ReturnType<typeof setTimeout>;
    private details: FestivalDetails | null = null;
    private profile: FestivalProfile | null = null;
    private active = false;
    private section: Section = 'works';
    private sort: FestivalSort = 'votes';
    private offset = 0;
    private works = new Map<number, FestivalPin>();
    private pendingVotes = new Set<number>();
    private submitting = false;

    constructor(private router: Router, private festivalId?: number, private archive = false) {}

    render(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = template({});
        this.element = wrapper.firstElementChild as DomRoot;
        this.content = this.element.querySelector('.festival-content') as DomRoot;
        this.header = new Header({ router: this.router });
        this.element.prepend(this.header.render());
        this.bindEvents();
        void this.load();
        return this.element;
    }

    refreshHeader() {
        this.header?.refresh();
    }

    destroy() {
        this.events.abort();
        this.listRequest?.abort();
        this.pickerRequest?.abort();
        this.pinColumns.disconnect();
        clearTimeout(this.deadlineTimer);
        clearTimeout(this.countdownTimer);
        this.header?.destroy();
    }

    private bindEvents() {
        const { signal } = this.events;
        this.content.addEventListener('click', event => {
            const button = (event.target as Element).closest('button');
            if (!button || button.disabled) return;
            if (button.hasAttribute('data-retry')) void this.load();
            if (button.hasAttribute('data-more')) void this.loadPage();
            if (button.hasAttribute('data-participate')) this.openPicker();
            if (button.hasAttribute('data-create')) this.createDialog.showModal();
            if (button.hasAttribute('data-close')) void this.finishFestival(button);
            if (button.dataset.vote) void this.vote(button, Number(button.dataset.vote));
            if (button.dataset.section) {
                const search = new URLSearchParams(window.location.search);
                search.set('tab', button.dataset.section);
                this.router.replaceSearch(search.toString());
                this.showSection(button.dataset.section as Section);
            }
        }, { signal });

        this.content.addEventListener('focusout', event => {
            const menu = (event.target as Element).closest<HTMLDetailsElement>('.feed-sort');
            if (menu && !menu.contains(event.relatedTarget as Node)) menu.open = false;
        }, { signal });

        this.content.addEventListener('click', event => {
            const option = (event.target as Element).closest<HTMLButtonElement>('.feed-sort button[data-sort]');
            if (!option) return;
            const menu = option.closest<HTMLDetailsElement>('.feed-sort');
            menu.querySelector('summary').focus();
            menu.open = false;
            if (option.dataset.sort === this.sort) return;
            this.sort = option.dataset.sort as FestivalSort;
            this.showSection('works');
        }, { signal });

        this.pickerDialog.querySelector('[data-choose-pin]').addEventListener('click', () => void this.loadPicker(), { signal });
        this.pickerDialog.querySelector('[data-picker]').addEventListener('click', event => {
            const button = (event.target as Element).closest<HTMLButtonElement>('[data-submit-pin]');
            if (button) void this.submitPin(button.dataset.submitPin);
        }, { signal });
        this.pickerDialog.addEventListener('close', () => this.pickerRequest?.abort(), { signal });
        this.pickerDialog.addEventListener('cancel', event => {
            if (this.submitting) event.preventDefault();
        }, { signal });
        this.createDialog.querySelector<HTMLFormElement>('[data-create-form]').addEventListener('submit', event => {
            event.preventDefault();
            void this.saveFestival(event.currentTarget as HTMLFormElement);
        }, { signal });
    }

    private get pickerDialog() {
        return this.element.querySelector<HTMLDialogElement>('[data-dialog="participate"]');
    }

    private get createDialog() {
        return this.element.querySelector<HTMLDialogElement>('[data-dialog="create"]');
    }

    private get open() {
        return this.details && !this.details.festival.closed && Date.parse(this.details.festival.ends_at) > Date.now();
    }

    private async load(announcement = '') {
        const { signal } = this.events;
        clearTimeout(this.deadlineTimer);
        clearTimeout(this.countdownTimer);
        this.listRequest?.abort();
        this.pickerRequest?.abort();
        this.pickerDialog.close();
        this.content.setAttribute('aria-busy', 'true');
        this.content.replaceChildren(createLoadingSkeleton('Загрузка фестиваля', 'banner'));

        try {
            const { festivals } = this.festivalId
                ? { festivals: [] }
                : await fetchFestivals('open', 1, 0, signal);
            const id = this.festivalId ?? festivals[0]?.id;
            const details = id ? await fetchFestival(id, signal) : null;
            this.active = Boolean(details && !details.festival.closed && Date.parse(details.festival.ends_at) > Date.now());
            this.details = this.archive || (!this.festivalId && !this.active) ? null : details;
            let profileError = '';
            this.profile = null;
            if (isAuthenticated()) {
                try {
                    this.profile = await fetchFestivalProfile(signal);
                } catch (error: unknown) {
                    if (isAuthenticated()) profileError = getErrorMessage(error);
                }
            }
            if (signal.aborted) return;

            const festival = this.details?.festival;
            const quota = this.details?.participation;
            const source = new URLSearchParams(window.location.search).get('festival');
            let tabsUrl = source && /^[1-9]\d*$/.test(source) ? `/festivals/${source}` : '';
            if (!festival && !tabsUrl) {
                const recent = this.active ? details.festival : (await fetchFestivals('closed', 1, 0, signal)).festivals[0];
                if (recent) tabsUrl = `/festivals/${recent.id}`;
            }
            if (signal.aborted) return;
            this.content.innerHTML = contentTemplate({
                festival,
                tabsUrl,
                ...(festival && festivalDates(festival)),
                endClock: festival && timeFormat.format(new Date(festival.closed_at || festival.ends_at)),
                description: festival?.description,
                notice: this.details?.notice,
                quota,
                rewardText: quota && formatCount(quota.reward, ['монета', 'монеты', 'монет']),
                profile: this.profile,
                profileError,
                showStats: Boolean(quota || this.profile),
                announcement,
                open: this.open,
                active: this.active,
                guest: !isAuthenticated(),
                canClose: this.open && this.profile?.is_admin,
                canCreate: !festival && !this.active && this.profile?.is_admin,
                submitted: WORK_LIMIT - (quota?.remaining ?? WORK_LIMIT),
                participationHint: this.open && this.participationHint(),
            });
            const tab = new URLSearchParams(window.location.search).get('tab');
            const selected = tab === 'leaderboard' || tab === 'rules' || tab === 'works' ? tab : null;
            this.showSection(festival ? selected ?? (festival.closed ? 'leaderboard' : 'works') : 'archive');
            if (this.open) this.startCountdown(Date.parse(festival.ends_at));
            if (festival && !festival.closed) {
                const delay = Date.parse(festival.ends_at) - Date.now() + 250;
                this.deadlineTimer = setTimeout(
                    () => {
                        if (!this.festivalId && Date.parse(festival.ends_at) <= Date.now()) {
                            this.router.navigateTo(`/festivals/${festival.id}`);
                        } else {
                            void this.load();
                        }
                    },
                    Math.min(Math.max(1000, delay), 2_147_483_647),
                );
            }
        } catch (error: unknown) {
            if (signal.aborted) return;
            this.content.innerHTML = '<p role="alert"></p><button type="button" class="festival-button" data-retry>Повторить</button>';
            this.content.querySelector('p').textContent = getErrorMessage(error);
        } finally {
            this.content.setAttribute('aria-busy', 'false');
        }
    }

    private startCountdown(endsAt: number): void {
        const clock = this.content.querySelector('[data-festival-countdown]');
        const update = () => {
            const remaining = Math.max(0, endsAt - Date.now());
            const minutes = Math.ceil(remaining / 60_000);
            clock.textContent = [
                formatCount(Math.floor(minutes / 1440), ['день', 'дня', 'дней']),
                formatCount(Math.floor(minutes / 60) % 24, ['час', 'часа', 'часов']),
                formatCount(minutes % 60, ['минута', 'минуты', 'минут']),
            ].join(' · ');
            if (remaining > 0) this.countdownTimer = setTimeout(update, (remaining % 60_000 || 60_000) + 20);
        };
        update();
    }

    private participationHint(): string {
        if (!isAuthenticated()) return 'Войдите, чтобы поделиться работой или поддержать участников';
        const quota = this.details?.participation;
        if (!quota) return 'Пока не получилось проверить, можно ли отправить работу';
        if (quota.can_submit) return '';
        if (quota.remaining === 0) return 'Все 5 ваших работ уже на фестивале';
        const eligibleAt = new Date(quota.eligible_at);
        return `Вы сможете отправить работу ${formatFestivalDate(eligibleAt)} в ${timeFormat.format(eligibleAt)}`;
    }

    private showSection(section: Section) {
        this.listRequest?.abort();
        this.pinColumns.disconnect();
        this.section = section;
        this.offset = 0;
        this.works.clear();

        for (const button of this.content.querySelectorAll<HTMLButtonElement>('[data-section]')) {
            button.setAttribute('aria-pressed', String(button.dataset.section === section));
        }
        const rules = this.content.querySelector('[data-rules]');
        if (rules) rules.hidden = section !== 'rules';
        const sort = this.content.querySelector<HTMLElement>('[data-sort-row]');
        if (sort) {
            sort.hidden = section !== 'works';
            for (const option of sort.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
                option.setAttribute('aria-pressed', String(option.dataset.sort === this.sort));
            }
        }

        this.content.querySelector('[data-results]').hidden = section === 'rules';
        const items = this.content.querySelector('[data-items]');
        items.replaceChildren();
        items.className = {
            works: 'pins-grid festival-grid',
            leaderboard: 'festival-leaderboard',
            rules: '',
            archive: 'festival-archive',
        }[section];
        if (section !== 'rules') void this.loadPage();
    }

    private async loadPage() {
        this.listRequest?.abort();
        this.listRequest = new AbortController();
        const { signal } = this.listRequest;
        const items = this.content.querySelector('[data-items]');
        const status = this.content.querySelector('[data-list-status]');
        const more = this.content.querySelector<HTMLButtonElement>('[data-more]');
        const id = this.details?.festival.id;
        const section = this.section;
        more.hidden = true;
        status.textContent = '';
        const skeleton = createLoadingSkeleton('Загрузка фестиваля', section === 'works' ? 'gallery' : 'rows');
        items.after(skeleton);

        try {
            let markup = '';
            let count: number;
            if (section === 'archive') {
                const { festivals } = await fetchFestivals('closed', PAGE_SIZE, this.offset, signal);
                count = festivals.length;
                markup = itemsTemplate({ archive: festivals.map(festival => ({ ...festival, ...festivalDates(festival) })) });
            } else if (section === 'leaderboard') {
                const { leaderboard } = await fetchFestivalLeaderboard(id, PAGE_SIZE, this.offset, signal);
                count = leaderboard.length;
                const closed = this.details.festival.closed;
                const ranks = leaderboard.map(rank => ({
                    ...rank,
                    wins: Math.max(0, rank.wins - Number(closed && rank.place === 1)),
                    avatar_url: resolveAvatarUrl(rank.avatar_url),
                    best_pin: rank.best_pin && {
                        ...rank.best_pin,
                        image_url: resolveImageUrl(rank.best_pin.image_url),
                        voteLabel: formatCount(rank.best_pin.votes, ['голос', 'голоса', 'голосов']),
                    },
                }));
                markup = itemsTemplate({
                    podium: closed && ranks.filter(rank => rank.place <= 3).map(rank => ({
                        ...rank,
                        winner: rank.place === 1,
                    })),
                    ranks: closed ? ranks.filter(rank => rank.place > 3) : ranks,
                });
            } else {
                const { pins } = await fetchFestivalPins(id, this.sort, PAGE_SIZE, this.offset, signal);
                if (signal.aborted) return;
                count = pins.length;
                const works = pins.filter(pin => !this.works.has(pin.pin_id));
                works.forEach(pin => this.works.set(pin.pin_id, pin));
                this.pinColumns.append(items, works, pin => this.renderWork(pin));
            }
            if (signal.aborted) return;
            const empty = {
                archive: 'Здесь будут итоги прошедших фестивалей',
                leaderboard: 'Рейтинг появится, когда участники добавят работы',
                works: 'Здесь пока нет работ — поделитесь первой',
                rules: '',
            };
            status.textContent = this.offset === 0 && count === 0 ? empty[section] : '';
            items.insertAdjacentHTML('beforeend', markup);
            for (const avatar of items.querySelectorAll<HTMLImageElement>('.festival-avatar:not([data-fallback])')) {
                avatar.dataset.fallback = '';
                avatar.addEventListener('error', () => { avatar.src = DEFAULT_AVATAR_URL; }, { once: true });
            }
            this.offset += count;
            more.textContent = 'Показать ещё';
            more.hidden = count < PAGE_SIZE;
        } catch (error: unknown) {
            if (signal.aborted) return;
            status.textContent = getErrorMessage(error);
            more.textContent = 'Повторить';
            more.hidden = false;
        } finally {
            skeleton.remove();
        }
    }

    private renderWork(pin: FestivalPin): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = itemsTemplate({
            work: {
                ...pin,
                voteLabel: this.voteLabel(pin),
                voteDisabled: !this.open || String(pin.author_id) === getUserId(),
            },
        });
        const work = wrapper.firstElementChild as HTMLElement;
        const link = new PinCard({ pin_id: pin.pin_id, image_url: pin.image_url, name: pin.name }).render();
        link.classList.remove('pin-card');
        work.prepend(link);
        this.bindVoteCount(work.querySelector<HTMLButtonElement>('.festival-vote'));
        return work;
    }

    private bindVoteCount(button: HTMLButtonElement) {
        let timer: ReturnType<typeof setTimeout>;
        let hovered = false;
        let focused = false;
        const reveal = () => {
            clearTimeout(timer);
            button.classList.add('festival-vote--show-count');
        };
        const scheduleHide = () => {
            clearTimeout(timer);
            if (hovered || focused) return;
            timer = setTimeout(() => button.classList.remove('festival-vote--show-count'), 2000);
        };

        button.addEventListener('pointerenter', event => {
            if (event.pointerType === 'touch') return;
            hovered = true;
            reveal();
        });
        button.addEventListener('pointerleave', event => {
            if (event.pointerType === 'touch') return;
            hovered = false;
            scheduleHide();
        });
        button.addEventListener('focus', () => {
            focused = button.matches(':focus-visible');
            if (focused) reveal();
        });
        button.addEventListener('blur', () => {
            if (!focused) return;
            focused = false;
            scheduleHide();
        });
        button.addEventListener('click', event => {
            const touch = event.pointerType === 'touch'
                || (!event.pointerType && event.detail > 0 && window.matchMedia('(hover: none)').matches);
            if (!touch) return;
            hovered = false;
            focused = false;
            reveal();
            scheduleHide();
        });
    }

    private voteLabel(pin: FestivalPin) {
        const count = `Голоса фестиваля — ${pin.votes}`;
        if (!this.open) return count;
        if (String(pin.author_id) === getUserId()) return `${count} — это ваша работа`;
        return `${pin.voted ? 'Снять голос' : 'Поддержать работу'} · ${count}`;
    }

    private async vote(button: HTMLButtonElement, pinId: number) {
        const pin = this.works.get(pinId);
        if (!pin || this.pendingVotes.has(pinId) || !this.open || String(pin.author_id) === getUserId()) return;
        if (!isAuthenticated()) {
            this.router.navigateTo('/login');
            return;
        }

        const voted = !pin.voted;
        this.pendingVotes.add(pinId);
        button.setAttribute('aria-busy', 'true');
        this.showError('[data-festival-error]', '');
        try {
            await setFestivalVote(this.details.festival.id, pinId, voted);
            pin.voted = voted;
            pin.votes = Math.max(0, pin.votes + (voted ? 1 : -1));
            const current = this.works.get(pinId);
            if (current && current !== pin) {
                // Если сортировка успела запросить пин во время голосования, перечитаем выдачу.
                if (this.section === 'works') this.showSection('works');
            } else {
                const label = this.voteLabel(pin);
                button.setAttribute('aria-pressed', String(voted));
                button.setAttribute('aria-label', label);
                button.querySelector('[data-votes]').textContent = String(pin.votes);
                if (voted) animateLike(button, true);
            }
        } catch (error: unknown) {
            this.showError('[data-festival-error]', getErrorMessage(error));
        } finally {
            this.pendingVotes.delete(pinId);
            button.removeAttribute('aria-busy');
            if (!this.open) button.setAttribute('aria-disabled', 'true');
        }
    }

    private openPicker() {
        if (!this.open || !this.details.participation?.can_submit || this.submitting) return;
        this.pickerDialog.querySelector('[data-picker]').replaceChildren();
        this.pickerDialog.querySelector<HTMLElement>('[data-picker-status]').hidden = true;
        this.pickerDialog.querySelector<HTMLAnchorElement>('[data-new-pin]').href =
            `/create-pin?festival=${this.details.festival.id}`;
        this.pickerDialog.showModal();
    }

    private async loadPicker() {
        this.pickerRequest?.abort();
        this.pickerRequest = new AbortController();
        const { signal } = this.pickerRequest;
        const id = this.details.festival.id;
        const status = this.pickerDialog.querySelector<HTMLElement>('[data-picker-status]');
        const picker = this.pickerDialog.querySelector('[data-picker]');
        picker.replaceChildren();
        status.hidden = true;
        const skeleton = createLoadingSkeleton('Загрузка ваших пинов', 'rows');
        picker.after(skeleton);

        try {
            const quota = await fetchFestivalQuota(id, signal);
            if (signal.aborted) return;
            this.details.participation = quota;
            if (!quota.can_submit) {
                status.hidden = false;
                status.textContent = this.participationHint();
                return;
            }

            const pins = await loadMyPins(signal, Infinity);
            const available: Pin[] = [];
            for (let index = 0; index < pins.length && !signal.aborted; index += 8) {
                const batch = await Promise.all(pins.slice(index, index + 8).map(async pin => {
                    try {
                        const membership = await fetchPinFestivals(pin.pin_id, signal, id);
                        return membership.participating ? null : pin;
                    } catch (error: unknown) {
                        if (isApiError(error) && error.status === 404) return null;
                        throw error;
                    }
                }));
                available.push(...batch.filter(Boolean));
            }
            if (signal.aborted) return;
            picker.innerHTML = itemsTemplate({
                picker: available.map(pin => ({ ...pin, image_url: resolveImageUrl(pin.image_url) })),
            });
            status.hidden = available.length > 0;
            status.textContent = available.length ? '' : 'Пока нет подходящих пинов — можно создать новый';
        } catch (error: unknown) {
            if (!signal.aborted) {
                status.hidden = false;
                status.textContent = getErrorMessage(error);
            }
        } finally {
            skeleton.remove();
        }
    }

    private async submitPin(pinId: string) {
        if (this.submitting || !this.open) return;
        this.submitting = true;
        const buttons = this.pickerDialog.querySelectorAll<HTMLButtonElement>('button');
        const createLink = this.pickerDialog.querySelector<HTMLAnchorElement>('[data-new-pin]');
        const status = this.pickerDialog.querySelector<HTMLElement>('[data-picker-status]');
        buttons.forEach(button => { button.disabled = true; });
        createLink.hidden = true;
        status.hidden = false;
        status.textContent = 'Отправляем работу…';
        try {
            await submitFestivalPin(this.details.festival.id, pinId);
            if (this.events.signal.aborted) return;
            this.pickerDialog.close();
            await this.load('Работа отправлена на фестиваль');
        } catch (error: unknown) {
            status.textContent = getErrorMessage(error);
        } finally {
            this.submitting = false;
            buttons.forEach(button => { button.disabled = false; });
            createLink.hidden = false;
        }
    }

    private async saveFestival(form: HTMLFormElement) {
        const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
        if (submit.disabled) return;
        const fields = new FormData(form);
        const name = String(fields.get('name') ?? '').trim();
        const end = new Date(String(fields.get('ends_at') ?? ''));
        const { signal } = this.events;
        if (!name || !(end.getTime() > Date.now())) {
            this.showError('[data-create-error]', 'Введите название и выберите дату окончания в будущем.');
            return;
        }

        submit.disabled = true;
        this.showError('[data-create-error]', '');
        try {
            const { festivals } = await fetchFestivals('open', 1, 0, signal);
            const active = festivals[0] && await fetchFestival(festivals[0].id, signal);
            if (signal.aborted) return;
            if (active && !active.festival.closed) {
                this.createDialog.close();
                this.router.navigateTo(`/festivals/${active.festival.id}`);
                return;
            }
            const festival = await createFestival({
                name,
                description: String(fields.get('description') ?? '').trim(),
                ends_at: end.toISOString(),
            });
            if (!signal.aborted) this.router.navigateTo(`/festivals/${festival.id}`);
        } catch (error: unknown) {
            this.showError('[data-create-error]', getErrorMessage(error));
        } finally {
            submit.disabled = false;
        }
    }

    private async finishFestival(button: HTMLButtonElement) {
        button.disabled = true;
        const { signal } = this.events;
        try {
            const confirmed = await confirmAction('Завершить фестиваль и подвести итоги?', 'Завершить фестиваль', signal);
            if (!confirmed || signal.aborted || !this.open) return;
            const id = this.details.festival.id;
            await closeFestival(id);
            if (signal.aborted) return;
            if (this.festivalId === id) await this.load();
            else this.router.navigateTo(`/festivals/${id}`);
        } catch (error: unknown) {
            this.showError('[data-festival-error]', getErrorMessage(error));
        } finally {
            button.disabled = false;
        }
    }

    private showError(selector: string, message: string) {
        const element = this.element.querySelector(selector);
        if (!element) return;
        element.textContent = message;
        element.hidden = !message;
    }
}
