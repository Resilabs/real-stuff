// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { boot } from '../../src/content/boot';
import type { PageReport } from '../../src/shared/messages';
import { hiddenIds, installChrome, settle, setUrl } from '../helpers/env';

type StorageListener = (changes: Record<string, unknown>) => void;
type MessageListener = (message: { t: string }, sender: unknown, respond: (value: unknown) => void) => void;

const FEED = `
  <article id="t1" data-testid="tweet"><div data-testid="tweetText">Just shipped my new AI agent</div></article>
  <article id="t2" data-testid="tweet"><div data-testid="tweetText">Lovely weather in Lisbon</div></article>`;

/**
 * One page, one boot, a sequence of changes: the boot sequence keeps timers
 * and listeners for the life of the page, so this is a single scenario.
 */
describe('boot sequence', () => {
  it('starts, follows the changes that concern this page, and stands down', async () => {
    setUrl('https://x.com/home');
    document.head.innerHTML = '';
    document.body.innerHTML = FEED;
    const worker = installChrome();
    boot();
    await settle(300);
    expect(hiddenIds()).toEqual(['t1']);
    expect(worker.requests.some((request) => request.t === 'page-reset')).toBe(true);

    const changed = vi.mocked(chrome.storage.onChanged.addListener).mock.calls[0]?.[0] as unknown as StorageListener;
    const asked = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0] as unknown as MessageListener;
    const report = (): PageReport => {
      let out: unknown;
      asked({ t: 'page-report' }, {}, (value) => {
        out = value;
      });
      return out as PageReport;
    };
    expect(report()).toMatchObject({
      site: 'x',
      url: 'https://x.com/home',
      active: true,
      reason: null,
      hidden: 1,
      hides: { 'keyword/post': 1 },
      classifier: { on: false, asked: 0 },
    });

    // Statistics and other pages' switches do not make this page read its state again.
    const reads = vi.mocked(chrome.storage.sync.get).mock.calls.length;
    changed({ stats: { newValue: {} }, 'classifier:cache': { newValue: {} }, 'off:site:example.org': { newValue: true } });
    await settle(200);
    expect(vi.mocked(chrome.storage.sync.get).mock.calls.length).toBe(reads);

    // The switch for this site: off, then on again, without a reload.
    await chrome.storage.local.set({ 'off:site:x.com': true });
    changed({ 'off:site:x.com': { newValue: true } });
    await settle(250);
    expect(hiddenIds()).toEqual([]);
    expect(report()).toMatchObject({ active: false, reason: 'site-off', hidden: 0 });

    await chrome.storage.local.remove('off:site:x.com');
    changed({ 'off:site:x.com': { oldValue: true } });
    await settle(300);
    expect(hiddenIds()).toEqual(['t1']);

    // Your own rules apply where the site's switch is on.
    await chrome.storage.local.set({ lists: { myRules: 'x.com###t2' } });
    changed({ lists: { newValue: {} } });
    await settle(300);
    expect(getComputedStyle(document.getElementById('t2') as HTMLElement).display).toBe('none');
    expect(report().rules).toEqual([{ selector: '#t2 [my rule]', matches: 1 }]);

    // The main switch.
    await chrome.storage.sync.set({ settings: { enabled: false } });
    changed({ settings: { newValue: { enabled: false } } });
    await settle(250);
    expect(hiddenIds()).toEqual([]);
    expect(getComputedStyle(document.getElementById('t2') as HTMLElement).display).not.toBe('none');
    expect(report()).toMatchObject({ active: false, reason: 'disabled' });
  });
});
