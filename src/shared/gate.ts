import { featureInfo, type FeatureKey } from './features';
import { classifyHost, isAiToolHost, isExcludedHost, isNewsSite, type SiteClass } from './hosts';
import { featureToggled, type Schedule, type Settings } from './settings';

/* ------------------------------- entitlements ------------------------------ */

/** Does the user's plan include this feature at all? */
export function planAllows(settings: Settings, key: FeatureKey): boolean {
  return featureInfo(key).tier === 'free' || settings.plan === 'pro';
}

/** Plan allows it and the toggle is on. */
export function hasFeature(settings: Settings, key: FeatureKey): boolean {
  return planAllows(settings, key) && featureToggled(settings, key);
}

/* --------------------------------- schedule -------------------------------- */

export function inScheduleWindow(schedule: Schedule, now: Date): boolean {
  const day = schedule[now.getDay()];
  if (!day || !day.on) return false;
  const minute = now.getHours() * 60 + now.getMinutes();
  return minute >= day.start && minute < day.end;
}

/**
 * A manual flip of the master switch while a schedule is active. It wins until
 * the schedule itself reaches the same state, at which point it is dropped.
 */
export interface ScheduleOverride {
  state: boolean;
  setAt: number;
}

export function overrideExpired(override: ScheduleOverride, schedule: Schedule, now: Date): boolean {
  return inScheduleWindow(schedule, now) === override.state;
}

/** The master on/off state after the schedule and any manual override are applied. */
export function effectiveEnabled(settings: Settings, override: ScheduleOverride | null, now: Date): boolean {
  if (!hasFeature(settings, 'schedule')) return settings.enabled;
  if (override && !overrideExpired(override, settings.schedule, now)) return override.state;
  return settings.enabled && inScheduleWindow(settings.schedule, now);
}

/* ----------------------------------- gate ---------------------------------- */

export type OffReason =
  | 'disabled'
  | 'schedule'
  | 'site-off'
  | 'page-off'
  | 'excluded-host'
  | 'news-site'
  | 'feature-off'
  | 'plan';

export interface GateInput {
  settings: Settings;
  host: string;
  path: string;
  siteOff: boolean;
  pageOff: boolean;
  override: ScheduleOverride | null;
  now: Date;
}

export interface GateState {
  active: boolean;
  reason: OffReason | null;
  site: SiteClass;
}

/**
 * Decide whether filtering runs on this page. Order matters: the cheap, global
 * reasons come first so the popup can explain why nothing is happening.
 */
export function evaluateGate(input: GateInput): GateState {
  const { settings, host, path } = input;
  const site = classifyHost(host);
  const off = (reason: OffReason): GateState => ({ active: false, reason, site });

  if (!effectiveEnabled(settings, input.override, input.now)) {
    return off(settings.enabled && hasFeature(settings, 'schedule') ? 'schedule' : 'disabled');
  }
  if (input.siteOff) return off('site-off');
  if (input.pageOff) return off('page-off');

  if (isAiToolHost(host)) return off('excluded-host');
  if (!site.exemptFromExclusions && isExcludedHost(host, path)) return off('excluded-host');

  if (site.site === 'generic' && isNewsSite(host) && !hasFeature(settings, 'news')) return off('news-site');

  if (!planAllows(settings, site.feature)) return off('plan');
  if (!featureToggled(settings, site.feature)) return off('feature-off');

  return { active: true, reason: null, site };
}

/* ------------------------------ search intent ------------------------------ */

const QUERY_PARAMS = ['q', 'query', 'search', 'search_query', 's', 'term', 'keyword', 'keywords', 'k', 'p', 'text'];

/** The search terms in a URL, lower-cased, or '' when there are none. */
export function searchQueryOf(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  for (const name of QUERY_PARAMS) {
    const value = parsed.searchParams.get(name);
    if (value && value.trim()) return value.trim().toLowerCase();
  }
  // Path-style searches such as /search/ai%20art or /hashtag/aiart
  const m = /\/(?:search|hashtag|tag|explore\/tags|results)\/([^/?#]+)/i.exec(parsed.pathname);
  if (m && m[1]) {
    try {
      return decodeURIComponent(m[1]).replace(/[+_-]+/g, ' ').trim().toLowerCase();
    } catch {
      return m[1].toLowerCase();
    }
  }
  return '';
}
