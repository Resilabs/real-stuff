import { extensionAlive, post } from '../engine/bus';
import { PageContext } from '../engine/context';
import { CosmeticLayer } from '../engine/cosmetic';
import { removeAllUi } from '../engine/overlay';
import { effectiveEnabled, evaluateGate, hasFeature, type GateState, type ScheduleOverride } from '../shared/gate';
import { normalizeHost, type SiteId } from '../shared/hosts';
import type { PageInfo, PageRequest } from '../shared/messages';
import {
  STORAGE_KEYS,
  normalizeLists,
  normalizeSettings,
  type Settings,
  type UserLists,
} from '../shared/settings';
import { SITE_MODULES } from '../sites';
import { googleStandby } from '../sites/search';

interface PageState {
  settings: Settings;
  lists: UserLists;
  siteOff: boolean;
  pageOff: boolean;
  override: ScheduleOverride | null;
}

export interface BootOptions {
  /** Restrict this bundle to certain site modules (used by the all-frames bundle). */
  only?: readonly SiteId[];
}

const SEARCH_SITES: readonly SiteId[] = ['google', 'bing', 'altsearch'];

/** Host and path that the per-site and per-page switches apply to. Frames follow their top page. */
function controllingLocation(): { host: string; path: string } {
  if (window.top === window) return { host: location.hostname, path: location.pathname };
  try {
    const origins = location.ancestorOrigins;
    const top = origins && origins.length ? origins[origins.length - 1] : undefined;
    if (top) return { host: new URL(top).hostname, path: '' };
  } catch {
    /* cross-origin restrictions: fall through */
  }
  return { host: location.hostname, path: '' };
}

async function readState(): Promise<PageState> {
  const { host, path } = controllingLocation();
  const siteKey = STORAGE_KEYS.siteOff(normalizeHost(host));
  const pageKey = STORAGE_KEYS.pageOff(normalizeHost(host), path);
  const [sync, local] = await Promise.all([
    chrome.storage.sync.get(STORAGE_KEYS.settings),
    chrome.storage.local.get([STORAGE_KEYS.lists, STORAGE_KEYS.scheduleOverride, siteKey, pageKey]),
  ]);
  const override = local[STORAGE_KEYS.scheduleOverride] as ScheduleOverride | undefined;
  return {
    settings: normalizeSettings(sync[STORAGE_KEYS.settings]),
    lists: normalizeLists(local[STORAGE_KEYS.lists]),
    siteOff: local[siteKey] === true,
    pageOff: path !== '' && local[pageKey] === true,
    override: override && typeof override.state === 'boolean' ? override : null,
  };
}

export function boot(options: BootOptions = {}): void {
  if (!extensionAlive()) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

  let ctx: PageContext | null = null;
  let cosmetic: CosmeticLayer | null = null;
  let gate: GateState | null = null;
  let signature = '';
  let generation = 0;
  let standby: (() => void) | null = null;

  const stop = () => {
    standby?.();
    standby = null;
    cosmetic?.stop();
    cosmetic = null;
    ctx?.dispose();
    ctx = null;
    removeAllUi();
  };

  const start = async (state: PageState, current: GateState, cosmeticOnly: boolean) => {
    const mine = ++generation;
    const context = new PageContext(current.site, state.settings, state.lists, normalizeHost(location.hostname));
    ctx = context;
    context.start();

    const extended = hasFeature(state.settings, 'extendedRules');
    const coreSite = current.site.site !== 'generic';
    if ((coreSite && !cosmeticOnly) || extended) {
      const sources = new Set<number>(extended ? [0, 1, 2] : [0, 1]);
      const layer = new CosmeticLayer(
        context.hider,
        context.scanner,
        SEARCH_SITES.includes(current.site.site) ? 'ai-answer' : 'ai-feature',
        sources,
      );
      cosmetic = layer;
      await layer.load(location.hostname, extended);
      if (mine !== generation) return; // superseded while waiting for the worker
      layer.start();
    }

    if (!cosmeticOnly) {
      const module = SITE_MODULES[current.site.site];
      if (module) module(context);
    }
    context.scanner.request();
  };

  const evaluate = async () => {
    if (!extensionAlive()) {
      stop();
      return;
    }
    const state = await readState();
    const where = controllingLocation();
    const next = evaluateGate({
      settings: state.settings,
      host: location.hostname,
      path: location.pathname,
      siteOff: state.siteOff,
      pageOff: state.pageOff,
      override: state.override,
      now: new Date(),
    });
    gate = next;

    // A supplied rule list can still apply on hosts where content filtering stands down.
    const masterOn =
      effectiveEnabled(state.settings, state.override, new Date()) &&
      !state.siteOff &&
      !state.pageOff;
    // The all-frames bundle only serves the sites it was built for.
    const inScope = !options.only || options.only.includes(next.site.site);
    const cosmeticOnly = inScope && !next.active && masterOn && hasFeature(state.settings, 'extendedRules');
    const shouldRun = inScope && (next.active || cosmeticOnly);

    const nextSignature = JSON.stringify([shouldRun, cosmeticOnly, next.reason, state.settings, state.lists, where.host]);
    if (nextSignature === signature) return;
    signature = nextSignature;

    stop();
    generation++;
    // A new page, or a restart after a settings change, counts afresh: zero the badge.
    if (window.top === window) post({ t: 'page-reset' });
    if (shouldRun) {
      await start(state, next, cosmeticOnly);
    } else if (
      next.reason === 'page-off' &&
      next.site.site === 'google' &&
      window.top === window &&
      hasFeature(state.settings, next.site.feature)
    ) {
      // Keep the in-page switch available so filtering can be turned back on from the page.
      standby = googleStandby();
    }
  };

  void evaluate();

  // Live updates: toggles in the popup or settings take effect without a reload.
  let pending: ReturnType<typeof setTimeout> | null = null;
  chrome.storage.onChanged.addListener(() => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      void evaluate();
    }, 80);
  });

  // Schedules flip on the minute; re-check while the page stays open.
  setInterval(() => void evaluate(), 60_000);

  // Single-page apps change the URL without loading a new document. The page
  // switch and the path-based exclusions depend on the path, so look again.
  let lastHref = location.href;
  setInterval(() => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    void evaluate();
  }, 1000);

  if (window.top === window) {
    chrome.runtime.onMessage.addListener((message: PageRequest, _sender, respond) => {
      if (!message || message.t !== 'page-info') return undefined;
      const info: PageInfo = {
        host: normalizeHost(location.hostname),
        path: location.pathname,
        active: gate?.active ?? false,
        reason: gate?.reason ?? null,
        platform: gate?.site.platform ?? 'Other sites',
        feature: gate?.site.feature ?? 'otherSites',
        hidden: ctx?.hidden ?? 0,
      };
      respond(info);
      return undefined;
    });
  }
}
