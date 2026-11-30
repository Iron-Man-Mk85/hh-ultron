import { $, currentPage } from '../../game';
import { HHModule } from '../../HHModule';
import { settingHelp } from '../../settingsHelp';
import css from './pachinkoCash.css';

interface GameMachine {
    id: number;
    type: string;
    content?: { games?: { games_number: number; currency_type: string; price_total: number; orbs_name: string }[] };
}

interface RollRewards {
    data?: unknown;
    heroChangesUpdate?: unknown;
}

interface RollResponse {
    success?: boolean;
    rewards?: RollRewards;
    message?: unknown;
    error?: unknown;
}

interface GameGlobals {
    pachinkoDef?: GameMachine[];
    shared?: GameGlobals;
    Hero?: { updates?(changes: unknown, show: boolean): void; currencies?: { soft_currency?: number } };
    reward_popup?: { Reward?: { handlePopup(rewards: RollRewards): void } };
}

declare global {
    const pachinkoDef: GameMachine[] | undefined;
}

const options = [
    { machine: 'great', name: 'Great', size: 1, orb: 'o_g1', what: 'pachinko1', legacyId: 'one-game-cash' },
    { machine: 'great', name: 'Great', size: 10, orb: 'o_g10', what: 'pachinko10', legacyId: 'ten-games-cash' },
    { machine: 'equipment', name: 'Equipment', size: 1, orb: 'o_eq1', what: 'pachinko6', legacyId: '' }
] as const;

type CashOption = typeof options[number];
const cashBusyAttribute = 'data-ultron-pachinko-playing';
const overviewBusyAttribute = 'data-jarvis-pachinko-playing';
const overviewSelector = '#jarvis-pachinko-overview:not([hidden]):not([data-open="false"])';
const compactNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 });

function getPrice(option: CashOption) {
    const def = (window as GameGlobals).pachinkoDef ?? (typeof pachinkoDef === 'undefined' ? undefined : pachinkoDef);
    if (!Array.isArray(def)) return null;
    const game = def.find(machine => machine.type === option.machine)?.content?.games?.find(game =>
        game.orbs_name === option.orb && Number(game.games_number) === option.size && game.currency_type === 'soft_currency');
    const price = Number(game?.price_total);
    return Number.isSafeInteger(price) && price > 0 ? price : null;
}

function showRewards(rewards?: RollRewards) {
    const game = window as GameGlobals;
    const popup = game.shared?.reward_popup ?? game.reward_popup;
    const hero = game.shared?.Hero ?? game.Hero;
    if (rewards?.data && typeof popup?.Reward?.handlePopup === 'function') {
        popup.Reward.handlePopup(rewards);
    } else if (rewards?.heroChangesUpdate && typeof hero?.updates === 'function') {
        hero.updates(rewards.heroChangesUpdate, false);
        alert('The roll completed. Open the game inventory to see the rewards.');
    } else {
        alert('The roll completed. Reload the page to refresh your balance and rewards.');
    }
}

export class PachinkoCash extends HHModule {
    private observer: MutationObserver | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private measuredElements: Element[] = [];
    private style: HTMLStyleElement | null = null;
    private frame = 0;
    private playingRoot: HTMLElement | null = null;
    private classicRow: HTMLElement | null = null;
    private readonly nativeRequests = new Set<JQuery.jqXHR>();
    private buttons: { option: CashOption; button: HTMLButtonElement; price: HTMLElement }[] = [];

    constructor() {
        const baseKey = 'pachinkoCash';
        super({ name: baseKey, configSchema: {
            baseKey,
            default: false,
            label: settingHelp('Pachinko cash buttons', 'Use Ymen for Great ×1, Great ×10, and Equipment ×1 even when matching orbs are available.')
        } });
    }

    shouldRun() {
        return currentPage === '/pachinko.html';
    }

    run() {
        if (this.hasRun || !this.shouldRun()) return;
        this.hasRun = true;
        this.style = document.createElement('style');
        this.style.textContent = css;
        document.head.append(this.style);
        this.classicRow = document.createElement('div');
        this.classicRow.className = 'ultron-pachinko-cash-row';
        this.resizeObserver = new ResizeObserver(() => this.queueSync());

        this.buttons = options.map(option => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'blue_button_L ultron-pachinko-cash';
            button.dataset.pachinkoCash = `${option.machine}-${option.size}`;
            const price = document.createElement('span');
            button.append(`×${option.size} Ymen`, price);
            button.addEventListener('click', e => {
                e.stopPropagation();
                const root = document.querySelector<HTMLElement>('#pachinko_whole');
                const amount = getPrice(option);
                if (root && amount !== null && !this.isBusy(root) && this.canAfford(amount)) void this.play(root, option);
            });
            return { option, button, price };
        });

        this.observer = new MutationObserver(mutations => {
            if (mutations.some(({ target, addedNodes, removedNodes }) => {
                const el = target instanceof Element ? target : target.parentElement;
                return el?.closest('#pachinko_whole, #jarvis-pachinko-overview, [hero="soft_currency"]') ||
                    [...addedNodes, ...removedNodes].some(node => node instanceof Element &&
                        (node.matches('#pachinko_whole, #jarvis-pachinko-overview') || node.querySelector('#pachinko_whole, #jarvis-pachinko-overview')));
            })) this.queueSync();
        });
        this.observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
            attributeFilter: ['type-panel', 'hidden', 'data-open', overviewBusyAttribute] });
        $(document).on('ajaxSend.ultronPachinko', (_event, xhr, settings: JQuery.AjaxSettings) => {
            if (typeof settings.data !== 'string') return;
            const params = new URLSearchParams(settings.data);
            if (params.get('class') !== 'Pachinko' || params.get('action') !== 'play') return;
            this.nativeRequests.add(xhr);
            this.queueSync();
        }).on('ajaxComplete.ultronPachinko', (_event, xhr) => {
            if (this.nativeRequests.delete(xhr)) this.queueSync();
        });
        document.addEventListener('click', this.blockNativePlay, true);
        this.sync();
    }

    tearDown() {
        this.observer?.disconnect();
        this.observer = null;
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.measuredElements = [];
        $(document).off('.ultronPachinko');
        this.nativeRequests.clear();
        if (!this.playingRoot) document.removeEventListener('click', this.blockNativePlay, true);
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.buttons.forEach(({ button }) => button.remove());
        this.buttons = [];
        this.classicRow?.remove();
        this.classicRow = null;
        this.style?.remove();
        this.style = null;
        this.hasRun = false;
    }

    private readonly blockNativePlay = (event: MouseEvent) => {
        if (!this.playingRoot || !(event.target instanceof Element)) return;
        const button = event.target.closest('.btns-section button[orb_name]');
        if (!button || !this.playingRoot.contains(button)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };

    private queueSync() {
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            this.sync();
        });
    }

    private isBusy(root: HTMLElement) {
        return Boolean(this.playingRoot || this.nativeRequests.size || root.hasAttribute(overviewBusyAttribute));
    }

    private canAfford(price: number) {
        const game = window as GameGlobals;
        const balance = Number((game.shared?.Hero ?? game.Hero)?.currencies?.soft_currency);
        return !Number.isFinite(balance) || balance >= price;
    }

    private watchLayout(elements: Element[]) {
        if (elements.length === this.measuredElements.length && elements.every((element, index) => element === this.measuredElements[index])) return;
        this.measuredElements = elements;
        this.resizeObserver?.disconnect();
        for (const element of elements) this.resizeObserver?.observe(element, { box: 'border-box' });
    }

    private sync() {
        const root = document.querySelector<HTMLElement>('#pachinko_whole');
        const overview = document.querySelector(overviewSelector);
        const zone = root?.querySelector('.playing-zone');
        const active = zone?.getAttribute('type-panel');
        const native = zone?.querySelector('#playzone-replace-info > .btns-section');
        const cashRow = this.classicRow;
        const classic = !overview && !!cashRow && !!native && (active === 'great' || active === 'equipment');
        const alignment = new Map<string, { left: number; width: number }>();
        if (classic) {
            if (native.nextElementSibling !== cashRow) native.after(cashRow);
            const originals = Array.from(native.querySelectorAll<HTMLButtonElement>('button[orb_name]'));
            this.watchLayout([native, ...originals]);
            const row = native.getBoundingClientRect();
            if (row.width) for (const original of originals) {
                const rect = original.getBoundingClientRect();
                if (rect.width) alignment.set(original.getAttribute('orb_name')!, {
                    left: 100 * (rect.left - row.left) / row.width,
                    width: 100 * rect.width / row.width
                });
            }
        } else {
            cashRow?.remove();
            this.watchLayout([]);
        }

        for (const { option, button, price } of this.buttons) {
            const amount = getPrice(option);
            const placement = alignment.get(option.orb);
            const classicHost = option.machine === active && native && placement &&
                !(option.legacyId && native.querySelector(`#${option.legacyId}`)) ? cashRow : null;
            const host = overview ? overview.querySelector(`[data-jarvis-pachinko-cash="${option.machine}"]`) : classicHost;
            if (!root || !host || amount === null) {
                button.remove();
                continue;
            }

            const display = compactNumber.format(amount);
            if (price.textContent !== display) price.textContent = display;
            button.title = `${option.name} ×${option.size} · ${amount.toLocaleString()} Ymen`;
            button.setAttribute('aria-label', button.title);
            button.disabled = this.isBusy(root) || !this.canAfford(amount);
            if (placement) {
                button.style.setProperty('--ultron-pachinko-left', `${placement.left}%`);
                button.style.setProperty('--ultron-pachinko-width', `${placement.width}%`);
            }
            if (button.parentElement !== host) host.append(button);
        }
    }

    private async play(root: HTMLElement, option: CashOption) {
        this.playingRoot = root;
        root.setAttribute(cashBusyAttribute, '');
        this.sync();
        try {
            const response = await fetch('/ajax.php', {
                method: 'POST',
                mode: 'same-origin',
                credentials: 'same-origin',
                headers: {
                    accept: 'application/json, text/javascript, */*; q=0.01',
                    'x-requested-with': 'XMLHttpRequest'
                },
                // The standalone script uses the legacy one-play alias for Great ×10.
                body: new URLSearchParams({ class: 'Pachinko', action: 'play', what: option.what, how_many: '1', orbs: '0' })
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data: RollResponse | null = await response.json();
            if (data?.success !== true) {
                const message = [data?.message, data?.error].find(value => typeof value === 'string' && value.trim());
                alert(typeof message === 'string' ? message : 'The game did not confirm the roll. Check your balance before trying again.');
                return;
            }
            try {
                showRewards(data.rewards);
            } catch (error) {
                console.warn('Could not display Pachinko rewards:', error);
                alert('The roll completed. Reload the page to refresh your balance and rewards.');
            }
        } catch (error) {
            const detail = error instanceof Error ? ` (${error.message})` : '';
            alert(`Could not confirm the Pachinko roll${detail}. Check your balance before trying again.`);
        } finally {
            this.playingRoot = null;
            root.removeAttribute(cashBusyAttribute);
            if (this.hasRun) this.sync();
            else document.removeEventListener('click', this.blockNativePlay, true);
        }
    }
}
