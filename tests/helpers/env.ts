/**
 * Test doubles for the extension environment: a minimal `chrome` object whose
 * runtime.sendMessage is answered by a stand-in for the background worker,
 * and a helper that builds a PageContext for a host.
 */
import { vi } from 'vitest';
import { PageContext } from '../../src/engine/context';
import { classifyHost } from '../../src/shared/hosts';
import type { Request } from '../../src/shared/messages';
import { DEFAULT_LISTS, DEFAULT_SETTINGS, type Settings, type UserLists } from '../../src/shared/settings';

export interface FakeWorker {
  /** Values that list lookups should report as listed, as "kind:value". */
  listed: Set<string>;
  counts: { n: number; kind: string; platform: string }[];
  classify: { prediction: string; confidence: number } | null;
  requests: Request[];
}

export function installChrome(): FakeWorker {
  const worker: FakeWorker = { listed: new Set(), counts: [], classify: null, requests: [] };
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
            return { hits: request.values.map((value) => worker.listed.has(`${request.kind}:${value}`)) };
          case 'count':
            worker.counts.push({ n: request.n, kind: request.kind, platform: request.platform });
            return { ok: true };
          case 'cosmetic':
            return { rules: [] };
          case 'classify-text':
          case 'classify-audio':
            return worker.classify ? { ok: true, ...worker.classify } : { ok: false, error: 'not configured' };
          default:
            return { ok: true };
        }
      }),
      onMessage: { addListener: vi.fn() },
      getURL: (path: string) => `chrome-extension://test/${path}`,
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
): PageContext {
  return new PageContext(classifyHost(host), { ...DEFAULT_SETTINGS, ...settings }, { ...DEFAULT_LISTS, ...lists }, host);
}

/** Let pending lookups, debounced scans and promise chains finish. */
export function settle(ms = 220): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const HIDDEN = 'data-aif-hidden';

export function hiddenIds(): string[] {
  return [...document.querySelectorAll(`[${HIDDEN}]`)].map((node) => node.id).sort();
}

/** jsdom has no layout. Give elements a rectangle so "below the viewport" checks can be exercised. */
export function placeAt(element: Element, top: number, height = 100): void {
  element.getBoundingClientRect = () =>
    ({ top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  element.getClientRects = () => [element.getBoundingClientRect()] as unknown as DOMRectList;
}
