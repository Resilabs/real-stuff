import { overrideExpired, type ScheduleOverride } from '../shared/gate';
import type { Request, ResponseMap } from '../shared/messages';
import { PRO_BUILD } from '../shared/edition';
import { loadPro } from '../shared/pro';
import { STORAGE_KEYS, loadSettings } from '../shared/settings';
import { addToStats, emptyStats, normalizeStats, snapshot, type StatsData } from '../shared/stats';
import { checkLicence, classifyTexts } from './classify';
import { cosmeticRulesFor, dataInfo, lookup } from './data';

/* ---------------------------------- stats ---------------------------------- */

/**
 * The worker is the single writer for statistics, which removes the lost
 * updates that happen when many tabs read-modify-write the same storage key.
 * Counts are buffered in memory and flushed shortly after they arrive.
 */
let statsCache: StatsData | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function getStats(): Promise<StatsData> {
  if (!statsCache) {
    const stored = await chrome.storage.local.get(STORAGE_KEYS.stats);
    statsCache = normalizeStats(stored[STORAGE_KEYS.stats]);
  }
  return statsCache;
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (statsCache) void chrome.storage.local.set({ [STORAGE_KEYS.stats]: statsCache });
  }, 400);
}

/* ---------------------------------- badge ---------------------------------- */

const BADGE_COLOR = '#3f3f46';

/**
 * Per-tab page counts. The worker keeps them in memory, so concurrent updates
 * cannot overwrite each other, and mirrors them to session storage so that a
 * worker restart does not zero the badges.
 */
const tabCounts = new Map<number, number>();
let tabCountsLoaded: Promise<void> | null = null;

function loadTabCounts(): Promise<void> {
  tabCountsLoaded ??= chrome.storage.session.get(null).then((all) => {
    for (const [key, value] of Object.entries(all)) {
      if (key.startsWith('tab:')) tabCounts.set(Number(key.slice(4)), Number(value) || 0);
    }
  });
  return tabCountsLoaded;
}

async function tabCount(tabId: number): Promise<number> {
  await loadTabCounts();
  return tabCounts.get(tabId) ?? 0;
}

async function setTabCount(tabId: number, count: number): Promise<void> {
  await loadTabCounts();
  tabCounts.set(tabId, count);
  void chrome.storage.session.set({ [`tab:${tabId}`]: count });
  const text = count <= 0 ? '' : count > 999 ? '999+' : String(count);
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    await chrome.action.setBadgeText({ tabId, text });
  } catch {
    /* tab already closed */
  }
}

async function addToTabCount(tabId: number, n: number): Promise<void> {
  await loadTabCounts();
  // No await between read and write: additions from several frames cannot be lost.
  await setTabCount(tabId, (tabCounts.get(tabId) ?? 0) + n);
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabCounts.delete(tabId);
  void chrome.storage.session.remove(`tab:${tabId}`);
});

/* --------------------------------- messages -------------------------------- */

async function handle(request: Request, sender: chrome.runtime.MessageSender): Promise<ResponseMap[Request['t']]> {
  switch (request.t) {
    case 'cosmetic':
      return { rules: await cosmeticRulesFor(request.host) };

    case 'lookup':
      return { hits: await lookup(request.kind, request.values.slice(0, 500), request.wide === true) };

    case 'count': {
      // "again" marks items that were already counted before filtering was switched off and on:
      // they belong on the badge, and must not be added to the statistics a second time.
      if (!request.again) {
        const stats = await getStats();
        addToStats(stats, { platform: request.platform, kind: request.kind, n: request.n }, new Date());
        scheduleFlush();
      }
      const tabId = sender.tab?.id;
      if (tabId !== undefined) await addToTabCount(tabId, request.n);
      return { ok: true };
    }

    case 'page-reset': {
      const tabId = sender.tab?.id;
      // Only the top frame starts a new page; subframes share its badge.
      if (tabId !== undefined && sender.frameId === 0) await setTabCount(tabId, 0);
      return { ok: true };
    }

    case 'page-set': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined && sender.frameId === 0) await setTabCount(tabId, Math.max(0, Math.floor(request.n)));
      return { ok: true };
    }

    case 'stats':
      return snapshot(await getStats(), new Date());

    case 'stats-reset':
      statsCache = emptyStats();
      await chrome.storage.local.set({ [STORAGE_KEYS.stats]: statsCache });
      return { ok: true };

    case 'tab-count':
      return { count: await tabCount(request.tabId) };

    case 'data-info':
      return dataInfo();

    case 'classify':
      // Only content scripts ask for this, and only in the top frame of a tab.
      if (sender.tab === undefined || sender.frameId !== 0) return { scores: request.texts.map(() => null) };
      return { scores: await classifyTexts(request.texts.slice(0, 32)) };

    case 'pro-check':
      // Only the extension's own pages may start a licence check.
      if (!(sender.url ?? '').startsWith(chrome.runtime.getURL(''))) return loadPro();
      return checkLicence();
  }
}

chrome.runtime.onMessage.addListener((request: Request, sender, respond) => {
  if (!request || typeof request.t !== 'string') return undefined;
  handle(request, sender)
    .then(respond)
    .catch((error) => {
      console.debug('[rs] request failed', request.t, error);
      respond(null);
    });
  return true; // keep the channel open for the async reply
});

/* --------------------------------- schedule -------------------------------- */

const SCHEDULE_ALARM = 'schedule-tick';

/**
 * Pages work out the schedule themselves; the worker only retires a manual
 * override once the schedule has caught up with it. An alarm is used because
 * timers do not survive the worker being suspended.
 */
async function tidyOverride(): Promise<void> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.scheduleOverride);
  const override = stored[STORAGE_KEYS.scheduleOverride] as ScheduleOverride | undefined;
  if (!override) return;
  const settings = await loadSettings();
  if (overrideExpired(override, settings.schedule, new Date())) {
    await chrome.storage.local.remove(STORAGE_KEYS.scheduleOverride);
  }
}

/* ---------------------------------- licence -------------------------------- */

const LICENCE_ALARM = 'licence-check';

/** Twice a day, confirm that a saved Pro key is still good. Without a key nothing is sent. */
async function recheckLicence(): Promise<void> {
  const pro = await loadPro();
  if (pro.key) await checkLicence();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SCHEDULE_ALARM) void tidyOverride();
  if (alarm.name === LICENCE_ALARM) void recheckLicence();
});

function ensureAlarm(): void {
  void chrome.alarms.get(SCHEDULE_ALARM).then((existing) => {
    if (!existing) void chrome.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  });
  if (!PRO_BUILD) return;
  void chrome.alarms.get(LICENCE_ALARM).then((existing) => {
    if (!existing) void chrome.alarms.create(LICENCE_ALARM, { delayInMinutes: 5, periodInMinutes: 720 });
  });
}

/* --------------------------------- lifecycle ------------------------------- */

chrome.runtime.onInstalled.addListener((details) => {
  ensureAlarm();
  if (details.reason === 'install') void chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(ensureAlarm);
ensureAlarm();
