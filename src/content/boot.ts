import { extensionAlive, post } from '../engine/bus';
import { PageContext } from '../engine/context';
import { CosmeticLayer } from '../engine/cosmetic';
import { removeAllUi } from '../engine/overlay';
import { effectiveEnabled, evaluateGate, hasFeature, type GateState, type ScheduleOverride } from '../shared/gate';
import { normalizeHost, type SiteId } from '../shared/hosts';
import { addToIndex, emptyIndex, parseLine, rulesForHost, type CompiledRule } from '../shared/cosmetic-syntax';
import type { PageInfo, PageReport, PageRequest } from '../shared/messages';
import { PRO_STORAGE_KEY, classifierActive, normalizePro } from '../shared/pro';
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
  /** Pro: the classifier check is switched on and paid for. */
  classifier: boolean;
}

export interface BootOptions {
  /** Restrict this bundle to certain site modules (used by the all-frames bundle). */
  only?: readonly SiteId[];
}

const SEARCH_SITES: readonly SiteId[] = ['google', 'bing', 'altsearch'];

/** The user's own rules that apply on this host. Rules without a domain apply everywhere. */
function userRulesFor(text: string, host: string): CompiledRule[] {
  if (!text.trim()) return [];
  const index = emptyIndex();
  for (const line of text.split(/\r?\n/)) {
    const parsed = parseLine(line);
    if (parsed.ok) addToIndex(index, parsed.line, 9);
  }
  return rulesForHost(index, host, true);
}

/** Pages whose own history changes should not reset the count (they navigate constantly). */
function keepsCountAcrossNavigation(site: SiteId): boolean {
  return site === 'gmail' || (site === 'google' && location.pathname.startsWith('/maps'));
}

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
    chrome.storage.local.get([STORAGE_KEYS.lists, STORAGE_KEYS.scheduleOverride, PRO_STORAGE_KEY, siteKey, pageKey]),
  ]);
  const override = local[STORAGE_KEYS.scheduleOverride] as ScheduleOverride | undefined;
  const settings = normalizeSettings(sync[STORAGE_KEYS.settings]);
  return {
    settings,
    classifier: classifierActive(settings, normalizePro(local[PRO_STORAGE_KEY])),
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

  const start = async (state: PageState, current: GateState, cosmeticOnly: boolean, userRules: CompiledRule[]) => {
    const mine = ++generation;
    const context = new PageContext(current.site, state.settings, state.lists, normalizeHost(location.hostname), {
      classifier: state.classifier && window.top === window,
    });
    ctx = context;
    context.start();

    const coreSite = current.site.site !== 'generic';
    if ((coreSite && !cosmeticOnly) || userRules.length > 0) {
      const layer = new CosmeticLayer(
        context.hider,
        context.scanner,
        SEARCH_SITES.includes(current.site.site) ? 'ai-answer' : 'ai-feature',
      );
      cosmetic = layer;
      layer.addLocal(userRules);
      if (coreSite && !cosmeticOnly) await layer.load(location.hostname);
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

    // The user's own rules still apply on hosts where content filtering stands down.
    const masterOn =
      effectiveEnabled(state.settings, state.override, new Date()) &&
      !state.siteOff &&
      !state.pageOff;
    // The all-frames bundle only serves the sites it was built for.
    const inScope = !options.only || options.only.includes(next.site.site);
    const userRules = masterOn ? userRulesFor(state.lists.myRules, location.hostname) : [];
    const cosmeticOnly = inScope && !next.active && userRules.length > 0;
    const shouldRun = inScope && (next.active || cosmeticOnly);

    const nextSignature = JSON.stringify([shouldRun, cosmeticOnly, next.reason, state.settings, state.lists, where.host, state.classifier]);
    if (nextSignature === signature) return;
    signature = nextSignature;

    stop();
    generation++;
    // A new page, or a restart after a settings change, counts afresh: zero the badge.
    if (window.top === window) post({ t: 'page-reset' });
    if (shouldRun) {
      await start(state, next, cosmeticOnly, userRules);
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

  // Live updates: switches in the popup or settings take effect without a reload.
  // Only changes that concern this page count; the worker also writes
  // statistics to storage every time anything is hidden in any tab.
  let pending: ReturnType<typeof setTimeout> | null = null;
  chrome.storage.onChanged.addListener((changes) => {
    const where = controllingLocation();
    const host = normalizeHost(where.host);
    const relevant = new Set<string>([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.lists,
      STORAGE_KEYS.scheduleOverride,
      PRO_STORAGE_KEY,
      STORAGE_KEYS.siteOff(host),
      STORAGE_KEYS.pageOff(host, where.path),
    ]);
    if (!Object.keys(changes).some((key) => relevant.has(key))) return;
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      void evaluate();
    }, 80);
  });

  // Schedules flip on the minute; re-check while the page stays open.
  setInterval(() => void evaluate(), 60_000);

  // Single-page apps change the URL without loading a new document. The page
  // switch and the path-based exclusions depend on the path, so look again,
  // and let the badge show what is hidden on the new page only.
  let lastHref = location.href;
  let recount: ReturnType<typeof setTimeout> | null = null;
  setInterval(() => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    void evaluate();
    if (window.top !== window) return;
    if (recount) clearTimeout(recount);
    recount = setTimeout(() => {
      recount = null;
      const context = ctx;
      if (!context || keepsCountAcrossNavigation(context.site.site)) return;
      const n = context.hider.connectedCount() + (cosmetic?.cssMatchCount() ?? 0);
      context.setCount(n);
      post({ t: 'page-set', n });
    }, 1500);
  }, 1000);

  if (window.top === window) {
    chrome.runtime.onMessage.addListener((message: PageRequest, _sender, respond) => {
      if (!message) return undefined;
      if (message.t === 'page-info') {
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
      } else if (message.t === 'page-report') {
        const report: PageReport = {
          version: chrome.runtime.getManifest().version,
          url: location.origin + location.pathname,
          site: gate?.site.site ?? 'unknown',
          active: gate?.active ?? false,
          reason: gate?.reason ?? null,
          keywordMode: ctx?.settings.keywordMode ?? '',
          hidden: ctx?.hidden ?? 0,
          ...(ctx?.report() ?? {
            hides: {},
            scans: 0,
            scanMsTotal: 0,
            scanMsMax: 0,
            classifier: { on: false, asked: 0, flagged: 0, late: 0 },
          }),
          rules: cosmetic?.report() ?? [],
        };
        respond(report);
      }
      return undefined;
    });
  }
}
