import {
  classifierActive,
  loadPro,
  normalizePro,
  reviewSample,
  savePro,
  serviceBase,
  servicePath,
  type ProState,
} from '../shared/pro';
import { loadSettings } from '../shared/settings';
import { dayKey } from '../shared/stats';

/**
 * Client for the Pro classifier service (docs/CLASSIFIER_API.md).
 *
 * Nothing in this file touches the network unless the user has saved a licence
 * key, a service address is known, the service has confirmed a Pro plan and
 * the classifier switch is on. Requests go out from the worker, so pages never
 * see the key and the page's own rules for network requests do not apply.
 */

export const CLASSIFY_LIMITS = {
  /** Texts per request to the service. */
  batch: 16,
  /** New texts a day from this browser. The service keeps its own quota; this one guards against runaway pages. */
  perDay: 200,
  timeoutMs: 15_000,
  cacheEntries: 4000,
  cacheDays: 30,
  /** Pause after the service fails or asks for a break. */
  pauseMs: 5 * 60_000,
  maxPauseMs: 60 * 60_000,
} as const;

const CACHE_KEY = 'classifier:cache';
const BUDGET_KEY = 'classifier:budget';
const DAY_MS = 86_400_000;

/** Text hash -> [score, day it was scored]. Only hashes and scores are kept, never the text. */
type Cache = Map<string, [number, number]>;

let cache: Cache | null = null;
let cacheTimer: ReturnType<typeof setTimeout> | null = null;
let pausedUntil = 0;

const today = (): number => Math.floor(Date.now() / DAY_MS);

async function loadCache(): Promise<Cache> {
  if (cache) return cache;
  const stored = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY];
  const loaded: Cache = new Map();
  if (stored && typeof stored === 'object') {
    for (const [id, value] of Object.entries(stored as Record<string, unknown>)) {
      if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number') loaded.set(id, [value[0], value[1]]);
    }
  }
  cache = loaded;
  return loaded;
}

function saveCacheSoon(): void {
  if (cacheTimer) return;
  cacheTimer = setTimeout(() => {
    cacheTimer = null;
    if (!cache) return;
    const cutoff = today() - CLASSIFY_LIMITS.cacheDays;
    let rows = [...cache].filter(([, value]) => value[1] >= cutoff);
    if (rows.length > CLASSIFY_LIMITS.cacheEntries) {
      rows = rows.sort((a, b) => b[1][1] - a[1][1]).slice(0, CLASSIFY_LIMITS.cacheEntries);
    }
    cache = new Map(rows);
    void chrome.storage.local.set({ [CACHE_KEY]: Object.fromEntries(rows) });
  }, 1500);
}

function fresh(known: Cache, id: string): number | null {
  const hit = known.get(id);
  return hit && today() - hit[1] <= CLASSIFY_LIMITS.cacheDays ? hit[0] : null;
}

/** Short, stable name for a piece of text: the first 16 bytes of its SHA-256, in hex. */
export async function digest(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let out = '';
  for (let i = 0; i < 16; i++) out += (hash[i] ?? 0).toString(16).padStart(2, '0');
  return out;
}

/** How many of `want` new texts may still be sent today. */
async function takeBudget(want: number): Promise<number> {
  const day = dayKey(new Date());
  const stored = (await chrome.storage.local.get(BUDGET_KEY))[BUDGET_KEY] as { day?: string; used?: number } | undefined;
  const used = stored && stored.day === day ? Number(stored.used) || 0 : 0;
  const granted = Math.max(0, Math.min(want, CLASSIFY_LIMITS.perDay - used));
  if (granted > 0) await chrome.storage.local.set({ [BUDGET_KEY]: { day, used: used + granted } });
  return granted;
}

function pause(retryAfter: string | null): void {
  const seconds = Number(retryAfter);
  const ms = retryAfter && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : CLASSIFY_LIMITS.pauseMs;
  pausedUntil = Date.now() + Math.min(ms, CLASSIFY_LIMITS.maxPauseMs);
}

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLASSIFY_LIMITS.timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** One request to the service. Returns the scores it gave, or null when it gave none. */
async function ask(base: string, key: string, items: { id: string; text: string }[]): Promise<Map<string, number> | null> {
  try {
    return await withTimeout(async (signal) => {
      const response = await fetch(servicePath(base, 'classify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ v: 1, items: items.map((item) => ({ id: item.id, kind: 'text', text: item.text })) }),
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
      if (response.status === 401 || response.status === 402 || response.status === 403) {
        // The plan lapsed or the key was withdrawn: stop asking until the user checks the key again.
        const pro = await loadPro();
        await savePro({
          ...pro,
          plan: 'free',
          checkedAt: Date.now(),
          note: response.status === 402 ? 'This key has no active Pro plan.' : 'The service did not accept this key.',
        });
        return null;
      }
      if (!response.ok) {
        pause(response.headers.get('Retry-After'));
        return null;
      }
      const body = (await response.json()) as { results?: unknown };
      const scores = new Map<string, number>();
      if (Array.isArray(body.results)) {
        for (const row of body.results as { id?: unknown; ai?: unknown }[]) {
          if (row && typeof row.id === 'string' && typeof row.ai === 'number' && Number.isFinite(row.ai)) {
            scores.set(row.id, Math.min(1, Math.max(0, row.ai)));
          }
        }
      }
      return scores;
    });
  } catch {
    pause(null);
    return null;
  }
}

/**
 * Scores for `texts`, in the same order: 0 means written by a person, 1 means
 * AI. null means no verdict: the text is too short, a limit was reached, or
 * the service did not answer. A missing verdict never hides anything.
 */
export async function classifyTexts(texts: string[]): Promise<(number | null)[]> {
  const out: (number | null)[] = texts.map(() => null);
  const [settings, pro] = await Promise.all([loadSettings(), loadPro()]);
  const base = serviceBase(pro);
  if (!base || !classifierActive(settings, pro)) return out;

  const known = await loadCache();
  const ids: (string | null)[] = [];
  const missing = new Map<string, string>();
  for (let i = 0; i < texts.length; i++) {
    const sample = reviewSample(String(texts[i] ?? ''));
    if (!sample) {
      ids.push(null);
      continue;
    }
    const id = await digest(sample);
    ids.push(id);
    const score = fresh(known, id);
    if (score !== null) out[i] = score;
    else missing.set(id, sample);
  }
  if (missing.size === 0 || Date.now() < pausedUntil) return out;

  const granted = await takeBudget(missing.size);
  const queue = [...missing].slice(0, granted).map(([id, text]) => ({ id, text }));
  for (let at = 0; at < queue.length; at += CLASSIFY_LIMITS.batch) {
    const scores = await ask(base, pro.key, queue.slice(at, at + CLASSIFY_LIMITS.batch));
    if (!scores) break;
    for (const [id, score] of scores) if (missing.has(id)) known.set(id, [score, today()]);
    saveCacheSoon();
  }
  ids.forEach((id, i) => {
    if (id && out[i] === null) out[i] = fresh(known, id);
  });
  return out;
}

/** Ask the service whether the saved key is good, and store the answer. */
export async function checkLicence(): Promise<ProState> {
  const pro = await loadPro();
  const done = async (patch: Partial<ProState>): Promise<ProState> => {
    const next = normalizePro({ ...pro, ...patch, checkedAt: Date.now() });
    await savePro(next);
    return next;
  };
  if (!pro.key) return done({ plan: 'free', note: '' });
  const base = serviceBase(pro);
  if (!base) {
    return done({
      plan: 'free',
      note: pro.service ? 'That service address cannot be used. It has to start with https://' : 'This release has no classifier service yet.',
    });
  }
  try {
    return await withTimeout(async (signal) => {
      const response = await fetch(servicePath(base, 'licence'), {
        headers: { Authorization: `Bearer ${pro.key}` },
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
      if (response.status === 401 || response.status === 403) return done({ plan: 'free', note: 'The service did not accept this key.' });
      // An outage must not take Pro away from someone who has it: leave the plan as it was.
      if (!response.ok) return done({ note: `The service answered with an error (${response.status}). Nothing was changed.` });
      const body = (await response.json()) as { plan?: unknown; until?: unknown };
      if (body.plan !== 'pro') return done({ plan: 'free', note: 'This key has no active Pro plan.' });
      const until = typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.until) ? ` Paid until ${body.until.slice(0, 10)}.` : '';
      pausedUntil = 0;
      return done({ plan: 'pro', note: `Pro is active.${until}` });
    });
  } catch {
    return done({ note: 'The service could not be reached. Nothing was changed.' });
  }
}

/** Forget everything held in memory. For tests. */
export function resetClassifier(): void {
  cache = null;
  pausedUntil = 0;
  if (cacheTimer) clearTimeout(cacheTimer);
  cacheTimer = null;
}
