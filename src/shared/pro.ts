import { PRO_BUILD } from './edition';
import type { SiteId } from './hosts';
import { featureToggled, type Settings } from './settings';

/**
 * Real Stuff Pro.
 *
 * The free product works from labels, lists, rules and keywords, all on the
 * device. Pro adds a second opinion from a classifier: a model that scores how
 * likely a piece of content is to be AI-made. The model sits behind a small
 * service contract (docs/CLASSIFIER_API.md), so it can be a trained detector,
 * a language model or a mix of both, and can change without a new release of
 * the extension.
 */

export type Plan = 'free' | 'pro';

/** Kept per device (chrome.storage.local, key "pro"). The key is a secret, so it is not synced. */
export interface ProState {
  /** Licence key. Sent to the classifier service as a bearer token and nowhere else. */
  key: string;
  /** Service address typed by the user. Empty means the one built into this release. */
  service: string;
  /** What the service said the last time it was asked. */
  plan: Plan;
  /** When that was, in milliseconds since 1970. */
  checkedAt: number;
  /** Plain-language result of the last check, shown in settings. */
  note: string;
}

export const PRO_STORAGE_KEY = 'pro';

/** Address of the official service. Empty until there is one (docs/OPEN_QUESTIONS.md). */
export const BUILT_IN_SERVICE = '';

export const DEFAULT_PRO: ProState = { key: '', service: '', plan: 'free', checkedAt: 0, note: '' };

export const PRO_LIMITS = { keyLength: 200, serviceLength: 300, noteLength: 200 } as const;

export function normalizePro(raw: unknown): ProState {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<ProState>;
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const checkedAt = Number(input.checkedAt);
  return {
    key: text(input.key, PRO_LIMITS.keyLength),
    service: text(input.service, PRO_LIMITS.serviceLength),
    plan: input.plan === 'pro' ? 'pro' : 'free',
    checkedAt: Number.isFinite(checkedAt) && checkedAt > 0 ? checkedAt : 0,
    note: text(input.note, PRO_LIMITS.noteLength),
  };
}

/**
 * Where the classifier lives, without a trailing slash, or null when there is
 * nowhere acceptable to send anything. Only https is accepted, plus plain http
 * on this computer for development. Addresses that carry a user name or a
 * password are refused.
 */
export function serviceBase(pro: ProState): string | null {
  const raw = pro.service || BUILT_IN_SERVICE;
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password) return null;
  return url.origin + url.pathname.replace(/\/+$/, '');
}

export const servicePath = (base: string, name: 'classify' | 'licence'): string => `${base}/v1/${name}`;

/**
 * The paid check runs only in a build that has Pro, with its switch on, a Pro
 * plan, a key and a service to ask.
 */
export function classifierActive(settings: Settings, pro: ProState): boolean {
  return PRO_BUILD && featureToggled(settings, 'classifier') && pro.plan === 'pro' && pro.key !== '' && serviceBase(pro) !== null;
}

/**
 * Sites where posts are sent for a second opinion. Limited on purpose to feeds
 * of public posts where the words of a post can be picked out cleanly. Mail,
 * documents, feeds that are mostly friends-only and arbitrary websites are
 * never sent. See docs/OPEN_QUESTIONS.md before adding to this list.
 */
export const CLASSIFIER_SITES: readonly SiteId[] = ['x', 'reddit', 'linkedin'];

/**
 * What is sent, and when a score is acted on. These are starting values of our
 * own: they have to be set again, with measurements, once an engine is chosen
 * (docs/OPEN_QUESTIONS.md).
 */
export const REVIEW = {
  /** Shorter text carries too little signal for a classifier to judge. */
  minChars: 400,
  /** Longer text is cut: the start of a post is enough, and it bounds the cost. */
  maxChars: 1200,
  /** Hide at or above this score (0 = written by a person, 1 = AI). To be tuned once an engine is chosen. */
  hideAt: 0.9,
  /** Posts asked about per page load. */
  perPage: 20,
  /** Posts per request from a page. */
  batch: 8,
} as const;

/** The text that is sent for one post: whitespace collapsed and cut at a word, or '' when it is too short to judge. */
export function reviewSample(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < REVIEW.minChars) return '';
  if (clean.length <= REVIEW.maxChars) return clean;
  const cut = clean.slice(0, REVIEW.maxChars);
  const space = cut.lastIndexOf(' ');
  return space > REVIEW.maxChars * 0.8 ? cut.slice(0, space) : cut;
}

export async function loadPro(): Promise<ProState> {
  const got = await chrome.storage.local.get(PRO_STORAGE_KEY);
  return normalizePro(got[PRO_STORAGE_KEY]);
}

export async function savePro(pro: ProState): Promise<void> {
  await chrome.storage.local.set({ [PRO_STORAGE_KEY]: normalizePro(pro) });
}
