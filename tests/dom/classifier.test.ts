// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PageContext } from '../../src/engine/context';
import { uiRootOf } from '../../src/engine/overlay';
import { REVIEW } from '../../src/shared/pro';
import { SITE_MODULES } from '../../src/sites';
import { hiddenIds, installChrome, makeContext, placeAt, settle, setUrl, type FakeWorker } from '../helpers/env';

const long = (word: string): string => `${word} `.repeat(100).trim();
const BELOW = 5000; // far below the 768px jsdom viewport

let worker: FakeWorker;
let ctx: PageContext | null = null;

function run(url: string, html: string, classifier = true): PageContext {
  setUrl(url);
  document.body.innerHTML = html;
  for (const node of document.querySelectorAll('[data-below]')) placeAt(node, BELOW);
  const host = new URL(url).hostname;
  const context = makeContext(host, { features: { linkedin: true, classifier: true } }, {}, { classifier });
  ctx = context;
  context.start();
  SITE_MODULES[context.site.site]?.(context);
  context.scanner.runNow();
  return context;
}

const asked = (): string[] => worker.requests.flatMap((request) => (request.t === 'classify' ? request.texts : []));
const post = (id: string, text: string, below = true): string =>
  `<div id="${id}" role="listitem"${below ? ' data-below' : ''}><span>Jane Doe</span><span dir="ltr">${text}</span><button>Like</button></div>`;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  worker = installChrome();
  worker.classifier = (text) => (text.includes('robot') ? 0.97 : 0.04);
});

afterEach(() => {
  ctx?.dispose();
  ctx = null;
});

describe('Pro classifier check', () => {
  it('hides long posts the classifier rates as AI, behind a Show bar', async () => {
    const context = run(
      'https://www.linkedin.com/feed/',
      post('p1', long('robot')) + post('p2', long('garden')) + post('p3', 'robot, but short') + post('p4', long('ChatGPT')) + post('p5', long('robot'), false),
    );
    expect(hiddenIds()).toEqual(['p4']); // the free keyword check is immediate
    await settle(500);

    expect(hiddenIds()).toEqual(['p1', 'p4']);
    const p1 = document.getElementById('p1') as HTMLElement;
    expect(p1.getAttribute('data-rs-hidden')).toBe('classifier');
    const bar = p1.previousElementSibling as HTMLElement;
    expect(bar.getAttribute('data-rs-ui')).toBe('placeholder');
    expect(uiRootOf(bar)?.textContent).toContain('a classifier rates this as AI-written');

    // Only the words of long posts that nothing else hid, and that are not on screen yet, were sent.
    expect(asked()).toEqual([long('robot'), long('garden')]);
    expect(context.report().classifier).toEqual({ on: true, asked: 2, flagged: 1, late: 0 });
    expect(worker.counts.at(-1)).toMatchObject({ kind: 'post', platform: 'LinkedIn' });
  });

  it('brings a post back for good when Show is clicked', async () => {
    run('https://www.linkedin.com/feed/', post('p1', long('robot')));
    await settle(500);
    const p1 = document.getElementById('p1') as HTMLElement;
    uiRootOf(p1.previousElementSibling as Element)?.querySelector('button')?.click();
    expect(hiddenIds()).toEqual([]);
    expect(document.querySelector('[data-rs-ui="placeholder"]')).toBeNull();

    ctx?.resetSeen();
    ctx?.scanner.runNow();
    await settle(500);
    expect(hiddenIds()).toEqual([]);
  });

  it('drops the verdict when a feed reuses the element for another post', async () => {
    run('https://www.linkedin.com/feed/', post('p1', long('robot')));
    await settle(500);
    expect(hiddenIds()).toEqual(['p1']);
    (document.querySelector('#p1 [dir="ltr"]') as HTMLElement).textContent = long('garden');
    ctx?.scanner.runNow();
    expect(hiddenIds()).toEqual([]);
    expect(document.querySelector('[data-rs-ui="placeholder"]')).toBeNull();
    await settle(500);
    expect(hiddenIds()).toEqual([]);
  });

  it('does not hide a post the reader has reached while the answer was on its way', async () => {
    const context = run('https://www.linkedin.com/feed/', post('p1', long('robot')));
    placeAt(document.getElementById('p1') as HTMLElement, 100);
    await settle(500);
    expect(hiddenIds()).toEqual([]);
    expect(context.report().classifier).toMatchObject({ asked: 1, flagged: 0, late: 1 });
  });

  it('hides nothing without a verdict or below the cut-off', async () => {
    worker.classifier = (text) => (text.includes('robot') ? REVIEW.hideAt - 0.01 : null);
    run('https://www.linkedin.com/feed/', post('p1', long('robot')) + post('p2', long('garden')));
    await settle(500);
    expect(hiddenIds()).toEqual([]);
  });

  it('asks nothing when Pro is not active', async () => {
    run('https://www.linkedin.com/feed/', post('p1', long('robot')), false);
    await settle(500);
    expect(asked()).toEqual([]);
    expect(hiddenIds()).toEqual([]);
  });

  it('asks about long posts in the X feed, but not on a post you opened', async () => {
    const tweet = (id: string, text: string) => `<article id="${id}" data-testid="tweet" data-below><div data-testid="tweetText">${text}</div></article>`;
    run('https://x.com/home', tweet('t1', long('robot')) + tweet('t2', long('garden')));
    await settle(500);
    expect(hiddenIds()).toEqual(['t1']);
    ctx?.dispose();

    worker.requests.length = 0;
    run('https://x.com/someone/status/1', tweet('t1', long('robot')) + tweet('t2', long('robot reply')));
    await settle(500);
    expect(asked()).toEqual([]);
    expect(hiddenIds()).toEqual([]);
  });

  it('asks about the body of Reddit text posts', async () => {
    run(
      'https://www.reddit.com/r/gardening/',
      `<article id="r1" data-below><shreddit-post post-title="My tomatoes"><div slot="text-body">${long('robot')}</div></shreddit-post></article>
       <article id="r2" data-below><shreddit-post post-title="A photo"></shreddit-post></article>`,
    );
    await settle(500);
    expect(asked()).toEqual([long('robot')]);
    expect(hiddenIds()).toEqual(['r1']);
  });

  it('never sends posts from sites that are not on the list', async () => {
    run(
      'https://www.threads.net/',
      `<div id="th1" data-pressable-container="true" data-interactive-id="1" data-below>${long('robot')}</div>`,
    );
    await settle(500);
    expect(asked()).toEqual([]);
    ctx?.dispose();
    setUrl('https://mail.google.com/mail/u/0/');
    const mail = makeContext('mail.google.com', { features: { workspace: true, classifier: true } }, {}, { classifier: true });
    expect(mail.report().classifier.on).toBe(false);
    mail.dispose();
  });
});
