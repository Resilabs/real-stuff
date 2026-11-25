// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PageContext } from '../../src/engine/context';
import { genericModule } from '../../src/sites/generic';
import { HIDDEN, hiddenIds, installChrome, makeContext, setUrl } from '../helpers/env';

/**
 * jsdom does no layout, and the generic scanner depends on it (visibility and
 * element height). These stubs give every connected, non-hidden element a box
 * whose height comes from a data-h attribute (default 80px).
 */
const original = {
  rects: HTMLElement.prototype.getClientRects,
  box: HTMLElement.prototype.getBoundingClientRect,
};

beforeAll(() => {
  HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
    return (this.isConnected && !this.closest(`[${HIDDEN}]`) ? [{}] : []) as unknown as DOMRectList;
  };
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const height = Number(this.getAttribute('data-h') ?? 80);
    return { top: 0, left: 0, bottom: height, right: 600, width: 600, height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
});

afterAll(() => {
  HTMLElement.prototype.getClientRects = original.rects;
  HTMLElement.prototype.getBoundingClientRect = original.box;
});

let ctx: PageContext | null = null;

function run(html: string, url = 'https://blog.example.org/'): void {
  setUrl(url);
  document.body.innerHTML = html;
  ctx = makeContext(new URL(url).hostname);
  ctx.start();
  genericModule(ctx);
  ctx.scanner.runNow();
}

beforeEach(() => {
  installChrome();
});
afterEach(() => {
  ctx?.dispose();
  ctx = null;
});

describe('generic list scanner', () => {
  it('hides repeated list items that mention AI', () => {
    run(`<main>
      <article id="a1" class="post"><h2>How we scaled Postgres</h2></article>
      <article id="a2" class="post"><h2>Our new AI assistant is here</h2></article>
      <article id="a3" class="post"><h2>Notes on woodworking</h2></article>
    </main>`);
    expect(hiddenIds()).toEqual(['a2']);
  });

  it('leaves a single article alone: one item is a page, not a feed', () => {
    run('<main><article id="only" class="post"><h1>Why AI matters</h1><p>Long essay</p></article></main>');
    expect(hiddenIds()).toEqual([]);
  });

  it('does not hide items that fill most of the screen', () => {
    run(`<main>
      <article id="a1" class="post" data-h="700"><h2>Everything about AI, a long read</h2></article>
      <article id="a2" class="post" data-h="700"><h2>Gardening</h2></article>
    </main>`);
    expect(hiddenIds()).toEqual([]);
  });

  it('hides the story row together with its byline and spacer rows in table feeds', () => {
    run(`<table><tbody>
      <tr id="s1" class="athing"><td><span class="titleline"><a>Show HN: my LLM toolkit</a></span></td></tr>
      <tr id="s1b"><td class="subtext">120 points by alice 3 hours ago | 45 comments</td></tr>
      <tr id="s1c" class="spacer"><td></td></tr>
      <tr id="s2" class="athing"><td><span class="titleline"><a>A history of the bicycle</a></span></td></tr>
      <tr id="s2b"><td class="subtext">80 points by bob 5 hours ago | 12 comments</td></tr>
      <tr id="s2c" class="spacer"><td></td></tr>
    </tbody></table>`);
    expect(hiddenIds()).toEqual(['s1', 's1b', 's1c']);
  });

  it('hides embedded AI chat widgets', () => {
    run('<div id="w" class="site-ai-chat-launcher">Ask our bot</div><p>content</p>');
    expect(hiddenIds()).toEqual(['w']);
  });

  it('shows everything when the visitor searched the site for AI', () => {
    run(
      `<article id="a1" class="post"><h2>Our new AI assistant</h2></article>
       <article id="a2" class="post"><h2>AI in the kitchen</h2></article>`,
      'https://blog.example.org/?s=ai',
    );
    expect(hiddenIds()).toEqual([]);
  });
});
