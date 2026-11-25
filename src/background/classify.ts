import type { ClassifierVerdict } from '../shared/messages';
import { loadSettings } from '../shared/settings';
import { dayKey } from '../shared/stats';

/**
 * Client for the optional remote classifiers.
 *
 * Nothing is sent anywhere unless the user has entered an endpoint. Requests
 * go out from the worker so they do not depend on the page's CORS or CSP.
 *
 * Wire format (kept deliberately small so any service can implement it):
 *   text   POST <endpoint>  application/json   {"text": "..."}
 *   audio  POST <endpoint>  multipart/form-data, one file field named "audio"
 *   reply  {"prediction": "ai" | "human", "confidence": 0..1}
 *          ("label" and "score" are accepted as aliases)
 */

export const CLASSIFIER_LIMITS = {
  perDay: 40,
  minGapMs: 30_000,
  audioMaxBytes: 2 * 1024 * 1024,
  textMaxChars: 10_000,
  timeoutMs: 20_000,
} as const;

type Kind = 'audio' | 'text';

interface Budget {
  day: string;
  used: number;
  last: number;
}

async function takeBudget(kind: Kind): Promise<string | null> {
  const key = `classifier:${kind}`;
  const now = new Date();
  const stored = (await chrome.storage.local.get(key))[key] as Budget | undefined;
  const budget: Budget =
    stored && stored.day === dayKey(now) ? stored : { day: dayKey(now), used: 0, last: 0 };
  if (budget.used >= CLASSIFIER_LIMITS.perDay) return 'daily limit reached';
  if (now.getTime() - budget.last < CLASSIFIER_LIMITS.minGapMs) return 'too soon after the previous request';
  budget.used += 1;
  budget.last = now.getTime();
  await chrome.storage.local.set({ [key]: budget });
  return null;
}

function validEndpoint(raw: string): URL | null {
  try {
    const url = new URL(raw);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url;
  } catch {
    /* not a URL */
  }
  return null;
}

async function request(endpoint: URL, init: RequestInit): Promise<ClassifierVerdict> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLASSIFIER_LIMITS.timeoutMs);
  try {
    const response = await fetch(endpoint, { ...init, signal: controller.signal, credentials: 'omit' });
    if (!response.ok) return { ok: false, error: `service answered ${response.status}` };
    const body = (await response.json()) as Record<string, unknown>;
    const prediction = String(body.prediction ?? body.label ?? '').toLowerCase();
    const confidence = Number(body.confidence ?? body.score);
    if (!prediction || !Number.isFinite(confidence)) return { ok: false, error: 'unexpected reply shape' };
    return { ok: true, prediction, confidence: Math.min(1, Math.max(0, confidence)) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'request failed' };
  } finally {
    clearTimeout(timer);
  }
}

/** Scripts the reference service rejects up front; mirrored so behaviour matches. */
const NON_LATIN = /[\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

export async function classifyText(text: string): Promise<ClassifierVerdict> {
  const settings = await loadSettings();
  const endpoint = validEndpoint(settings.textEndpoint);
  if (!endpoint) return { ok: false, error: 'no text endpoint configured' };
  const clean = text.trim();
  if (clean.length < 50) return { ok: false, error: 'text too short' };
  if (clean.length > CLASSIFIER_LIMITS.textMaxChars) return { ok: false, error: 'text too long' };
  if (NON_LATIN.test(clean)) return { ok: false, error: 'unsupported script' };
  const refused = await takeBudget('text');
  if (refused) return { ok: false, error: refused };
  return request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: clean }),
  });
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function classifyAudio(base64: string, mime: string): Promise<ClassifierVerdict> {
  const settings = await loadSettings();
  const endpoint = validEndpoint(settings.audioEndpoint);
  if (!endpoint) return { ok: false, error: 'no audio endpoint configured' };
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(base64);
  } catch {
    return { ok: false, error: 'bad audio payload' };
  }
  if (bytes.byteLength === 0) return { ok: false, error: 'empty audio' };
  if (bytes.byteLength > CLASSIFIER_LIMITS.audioMaxBytes) return { ok: false, error: 'audio too large' };
  const refused = await takeBudget('audio');
  if (refused) return { ok: false, error: refused };
  const type = mime || 'audio/webm';
  const extension = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
  const form = new FormData();
  form.append('audio', new Blob([bytes as BlobPart], { type }), `clip.${extension}`);
  return request(endpoint, { method: 'POST', body: form });
}

export async function classifierConfigured(): Promise<{ audio: boolean; text: boolean }> {
  const settings = await loadSettings();
  return { audio: validEndpoint(settings.audioEndpoint) !== null, text: validEndpoint(settings.textEndpoint) !== null };
}
