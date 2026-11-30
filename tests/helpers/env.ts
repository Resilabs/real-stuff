/**
 * Test doubles for the extension environment: a minimal `chrome` object whose
 * runtime.sendMessage is answered by a stand-in for the background worker,
 * and a helper that builds a PageContext for a host.
 */
import { vi } from 'vitest';
import { PageContext, resetPageMemory, type ContextOptions } from '../../src/engine/context';
import { classifyHost } from '../../src/shared/hosts';
import type { Request } from '../../src/shared/messages';
import { DEFAULT_LISTS, DEFAULT_SETTINGS, type Settings, type UserLists } from '../../src/shared/settings';

export interface FakeWorker {
  /** Values that list lookups should report as listed, as "kind:value". */
  listed: Set<string>;
  /** Values that are listed only on the stricter lists (answered for "wide" lookups). */
  wideListed: Set<string>;
  counts: { n: number; kind: string; platform: string; again?: boolean }[];
  requests: Request[];
  /** Stand-in for the Pro classifier: a score for a text, or null for no verdict. */
  classifier: ((text: string) => number | null) | null;
}

export function installChrome(): FakeWorker {
  resetPageMemory(); // each test starts on a fresh page
  const worker: FakeWorker = { listed: new Set(), wideListed: new Set(), counts: [], requests: [], classifier: null };
  const store: Record<string, unknown> = {};
  const area = {
    get: vi.fn(async (keys?: string | string[] | null) => {
      if (keys == null) return { ...store };
      const out: Record<string, unknown> = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) if (key in store) out[key] = store[key];
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
    }),
  };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: 'test-extension',
      sendMessage: vi.fn(async (request: Request) => {
        worker.requests.push(request);
        switch (request.t) {
          case 'lookup':
            return {
              hits: request.values.map((value) => {
                const key = `${request.kind}:${value}`;
                return worker.listed.has(key) || (request.wide && worker.wideListed.has(key));
              }),
            };
          case 'count':
            worker.counts.push({ n: request.n, kind: request.kind, platform: request.platform, ...(request.again ? { again: true } : {}) });
            return { ok: true };
          case 'cosmetic':
            return { rules: [] };
          case 'classify':
            return { scores: request.texts.map((text) => (worker.classifier ? worker.classifier(text) : null)) };
          default:
            return { ok: true };
        }
      }),
      onMessage: { addListener: vi.fn() },
      getURL: (path: string) => `chrome-extension://test/${path}`,
      getManifest: () => ({ version: '0.0.0-test' }),
    },
    storage: { local: area, sync: area, session: area, onChanged: { addListener: vi.fn() } },
  };
  return worker;
}

export function setUrl(url: string): void {
  // jsdom allows same-origin history changes only, so tests reconfigure the window instead.
  (globalThis as unknown as { jsdom?: { reconfigure(o: { url: string }): void } }).jsdom?.reconfigure({ url });
}

export function makeContext(
  host: string,
  settings: Partial<Settings> = {},
  lists: Partial<UserLists> = {},
  options: ContextOptions = {},
): PageContext {
  // Tests default to strict keyword matching so that each term is exercised;
  // the balanced mode has its own tests.
  return new PageContext(
    classifyHost(host),
    { ...DEFAULT_SETTINGS, keywordMode: 'strict', ...settings },
    { ...DEFAULT_LISTS, ...lists },
    host,
    options,
  );
}

/** Let pending lookups, debounced scans and promise chains finish. */
export function settle(ms = 220): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const HIDDEN = 'data-rs-hidden';

export function hiddenIds(): string[] {
  return [...document.querySelectorAll(`[${HIDDEN}]`)].map((node) => node.id).sort();
}

/** jsdom has no layout. Give elements a rectangle so "below the viewport" checks can be exercised. */
export function placeAt(element: Element, top: number, height = 100): void {
  element.getBoundingClientRect = () =>
    ({ top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  element.getClientRects = () => [element.getBoundingClientRect()] as unknown as DOMRectList;
}
