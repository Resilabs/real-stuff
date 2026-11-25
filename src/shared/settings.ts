import { FEATURES, featureInfo, type FeatureKey } from './features';

/** How the built-in terms are matched. Balanced avoids names that are also ordinary words. */
export type KeywordMode = 'balanced' | 'strict';

/** One day of the blocking schedule. Times are minutes after local midnight. */
export interface DaySchedule {
  on: boolean;
  /** 0..1439 */
  start: number;
  /** 1..1440, always after `start` (windows do not wrap past midnight) */
  end: number;
}

/** Seven entries, index 0 = Sunday. Blocking is active only inside a day's window. */
export type Schedule = DaySchedule[];

/** Small, synced across the user's browsers (chrome.storage.sync, key "settings"). */
export interface Settings {
  enabled: boolean;
  features: Partial<Record<FeatureKey, boolean>>;
  schedule: Schedule;
  keywordMode: KeywordMode;
  /** On sites without a dedicated module, leave a "Show" bar where an entry was hidden. */
  placeholders: boolean;
}

/** Larger, per-device (chrome.storage.local, key "lists"). */
export interface UserLists {
  keywords: string[];
  ytBlocked: string[];
  ytAllowed: string[];
  /** Phrases that never count as an AI mention ("Claude Monet"). */
  allowPhrases: string[];
  /** Cosmetic rules written or pasted by the user, one per line. */
  myRules: string;
}

export const LIMITS = {
  keywords: 20,
  keywordLength: 20,
  channels: 200,
  channelLength: 50,
  allowPhrases: 50,
  allowPhraseLength: 40,
  myRulesLength: 20_000,
} as const;

export function allDaySchedule(): Schedule {
  return Array.from({ length: 7 }, () => ({ on: true, start: 0, end: 1440 }));
}

export const DEFAULT_SCHEDULE: Schedule = allDaySchedule();

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  features: {},
  schedule: DEFAULT_SCHEDULE,
  keywordMode: 'balanced',
  placeholders: true,
};

export const DEFAULT_LISTS: UserLists = { keywords: [], ytBlocked: [], ytAllowed: [], allowPhrases: [], myRules: '' };

export const STORAGE_KEYS = {
  settings: 'settings',
  lists: 'lists',
  stats: 'stats',
  scheduleOverride: 'scheduleOverride',
  siteOff: (host: string) => `off:site:${host}`,
  pageOff: (host: string, path: string) => `off:page:${host}${path}`,
} as const;

export function normalizeSettings(raw: unknown): Settings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const features: Partial<Record<FeatureKey, boolean>> = {};
  if (input.features && typeof input.features === 'object') {
    for (const f of FEATURES) {
      const v = (input.features as Record<string, unknown>)[f.key];
      if (typeof v === 'boolean') features[f.key] = v;
    }
  }
  const schedule = normalizeSchedule(input.schedule);
  return {
    enabled: input.enabled !== false,
    features,
    schedule,
    keywordMode: input.keywordMode === 'strict' ? 'strict' : 'balanced',
    placeholders: input.placeholders !== false,
  };
}

export function normalizeLists(raw: unknown): UserLists {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<UserLists>;
  return {
    keywords: cleanList(input.keywords, LIMITS.keywords, LIMITS.keywordLength),
    ytBlocked: cleanList(input.ytBlocked, LIMITS.channels, LIMITS.channelLength),
    ytAllowed: cleanList(input.ytAllowed, LIMITS.channels, LIMITS.channelLength),
    allowPhrases: cleanList(input.allowPhrases, LIMITS.allowPhrases, LIMITS.allowPhraseLength),
    myRules: typeof input.myRules === 'string' ? input.myRules.slice(0, LIMITS.myRulesLength) : '',
  };
}

export function normalizeSchedule(raw: unknown): Schedule {
  const out = allDaySchedule();
  if (!Array.isArray(raw)) return out;
  for (let day = 0; day < 7; day++) {
    const d = raw[day] as Partial<DaySchedule> | undefined;
    if (!d || typeof d !== 'object') continue;
    const start = Number.isFinite(d.start) ? clamp(Math.round(d.start as number), 0, 1439) : 0;
    let end = Number.isFinite(d.end) ? clamp(Math.round(d.end as number), 1, 1440) : 1440;
    if (end <= start) end = Math.min(1440, start + 60);
    out[day] = { on: d.on !== false, start, end };
  }
  return out;
}

function cleanList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = item.trim().slice(0, maxLength);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Whether a switch is on, falling back to its default. */
export function featureToggled(settings: Settings, key: FeatureKey): boolean {
  const explicit = settings.features[key];
  return typeof explicit === 'boolean' ? explicit : featureInfo(key).defaultOn;
}

export async function loadSettings(): Promise<Settings> {
  const got = await chrome.storage.sync.get(STORAGE_KEYS.settings);
  return normalizeSettings(got[STORAGE_KEYS.settings]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: settings });
}

export async function updateSettings(patch: (current: Settings) => Settings): Promise<Settings> {
  const next = normalizeSettings(patch(await loadSettings()));
  await saveSettings(next);
  return next;
}

export async function loadLists(): Promise<UserLists> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.lists);
  return normalizeLists(got[STORAGE_KEYS.lists]);
}

export async function saveLists(lists: UserLists): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.lists]: normalizeLists(lists) });
}
