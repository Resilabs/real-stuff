/** Statistics model. The background worker is the only writer. */

export interface RecentEntry {
  /** epoch ms */
  at: number;
  host: string;
  platform: string;
  kind: string;
  n: number;
}

export interface StatsData {
  total: number;
  /** YYYY-MM-DD (local) -> count. Trimmed to the last KEEP_DAYS days. */
  days: Record<string, number>;
  byPlatform: Record<string, number>;
  byKind: Record<string, number>;
  recent: RecentEntry[];
  since: number;
}

export interface StatsSnapshot extends StatsData {
  today: number;
  week: number;
  month: number;
  hoursSaved: number;
}

export const KEEP_DAYS = 62;
export const RECENT_LIMIT = 30;

/**
 * Minutes credited per hidden item when estimating "time saved".
 * The reference product uses 10; see docs/OPEN_QUESTIONS.md before trusting it.
 */
export const MINUTES_SAVED_PER_ITEM = 10;

export function emptyStats(now = Date.now()): StatsData {
  return { total: 0, days: {}, byPlatform: {}, byKind: {}, recent: [], since: now };
}

export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeStats(raw: unknown): StatsData {
  const base = emptyStats();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<StatsData>;
  return {
    total: Number.isFinite(r.total) ? Math.max(0, r.total as number) : 0,
    days: r.days && typeof r.days === 'object' ? { ...r.days } : {},
    byPlatform: r.byPlatform && typeof r.byPlatform === 'object' ? { ...r.byPlatform } : {},
    byKind: r.byKind && typeof r.byKind === 'object' ? { ...r.byKind } : {},
    recent: Array.isArray(r.recent) ? r.recent.slice(0, RECENT_LIMIT) : [],
    since: Number.isFinite(r.since) ? (r.since as number) : base.since,
  };
}

export function addToStats(stats: StatsData, entry: Omit<RecentEntry, 'at'>, now: Date): void {
  const n = Math.max(0, Math.floor(entry.n));
  if (n === 0) return;
  stats.total += n;
  const key = dayKey(now);
  stats.days[key] = (stats.days[key] ?? 0) + n;
  stats.byPlatform[entry.platform] = (stats.byPlatform[entry.platform] ?? 0) + n;
  stats.byKind[entry.kind] = (stats.byKind[entry.kind] ?? 0) + n;

  const head = stats.recent[0];
  if (head && head.host === entry.host && head.kind === entry.kind && now.getTime() - head.at < 60_000) {
    head.n += n;
    head.at = now.getTime();
  } else {
    stats.recent.unshift({ ...entry, n, at: now.getTime() });
    if (stats.recent.length > RECENT_LIMIT) stats.recent.length = RECENT_LIMIT;
  }

  const keys = Object.keys(stats.days).sort();
  while (keys.length > KEEP_DAYS) delete stats.days[keys.shift() as string];
}

/** Monday of the ISO week containing `date`, at local midnight. */
function weekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return d;
}

/**
 * Period totals follow the calendar, as in the reference product:
 * "week" is the current ISO week and "month" the current calendar month.
 */
export function snapshot(stats: StatsData, now: Date): StatsSnapshot {
  const todayKey = dayKey(now);
  const weekKey = dayKey(weekStart(now));
  const monthPrefix = todayKey.slice(0, 7);
  let week = 0;
  let month = 0;
  for (const [key, count] of Object.entries(stats.days)) {
    if (key >= weekKey && key <= todayKey) week += count;
    if (key.startsWith(monthPrefix)) month += count;
  }
  return {
    ...stats,
    today: stats.days[todayKey] ?? 0,
    week,
    month,
    hoursSaved: Math.round((stats.total * MINUTES_SAVED_PER_ITEM) / 60),
  };
}
