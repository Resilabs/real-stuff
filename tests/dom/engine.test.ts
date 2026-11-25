// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CosmeticLayer } from '../../src/engine/cosmetic';
import { Hider } from '../../src/engine/hider';
import { showOverlay, showPlaceholder } from '../../src/engine/overlay';
import { parseLine, type CompiledRule } from '../../src/shared/cosmetic-syntax';
import { HIDDEN, hiddenIds, installChrome, makeContext, settle, setUrl, type FakeWorker } from '../helpers/env';

let worker: FakeWorker;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  setUrl('https://example.org/');
  worker = installChrome();
});

function rule(line: string, src = 0): CompiledRule {
  const parsed = parseLine(line);
  if (!parsed.ok) throw new Error(parsed.reason);
  return { ...parsed.line.rule, src };
}

describe('Hider', () => {
  it('hides with an attribute, counts each element once, and restores everything', () => {
    document.body.innerHTML = '<p id="a">one</p><p id="b">two</p>';
    const counted: string[] = [];
    const hider = new Hider((n, kind, reason) => counted.push(`${n}:${kind}:${reason}`));
    hider.install();
    const a = document.getElementById('a')!;

    expect(hider.hide(a, 'keyword', 'post')).toBe(true);
    expect(hider.hide(a, 'keyword', 'post')).toBe(false);
    expect(a.getAttribute(HIDDEN)).toBe('keyword');
    expect(getComputedStyle(a).display).toBe('none');
    expect(counted).toEqual(['1:post:keyword']);

    hider.reveal(a);
    expect(hider.isHidden(a)).toBe(false);
    hider.hide(a, 'keyword', 'post');
    expect(counted).toHaveLength(1); // same content shown and hidden again is not a new item

    hider.forget(a);
    hider.hide(a, 'hashtag', 'post');
    expect(counted).toHaveLength(2); // a recycled row with new content is

    hider.uninstall();
    expect(document.querySelectorAll(`[${HIDDEN}]`)).toHaveLength(0);
    expect(document.getElementById('rs-hide-style')).toBeNull();
  });

  it('hides elements inside shadow roots with an inline style and puts the old value back', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<button id="ai" style="display: flex">Ask AI</button>';
    const button = root.getElementById('ai') as HTMLElement;
    const hider = new Hider(() => undefined);
    hider.install();

    hider.hide(button, 'rule', 'ai-feature');
    expect(button.style.display).toBe('none');
    expect(button.style.getPropertyPriority('display')).toBe('important');
    hider.revealAll();
    expect(button.style.display).toBe('flex');
  });
});

describe('PageContext.filter', () => {
  it('judges an item again only when its content changes', () => {
    document.body.innerHTML = '<ul><li id="r1">Gardening tips</li><li id="r2">New AI model</li></ul>';
    const ctx = makeContext('example.org');
    ctx.start();
    let calls = 0;
    const scan = () =>
      ctx.filter({
        items: 'li',
        kind: 'item',
        decide: (_item, text) => {
          calls++;
          return ctx.judge(text);
        },
      });
    scan();
    scan();
    expect(calls).toBe(2);
    expect(hiddenIds()).toEqual(['r2']);

    // A virtualised list reuses the row element for different content.
    document.getElementById('r2')!.textContent = 'Bread recipes';
    document.getElementById('r1')!.textContent = 'ChatGPT tricks';
    scan();
    expect(hiddenIds()).toEqual(['r1']);
    expect(worker.counts.reduce((sum, c) => sum + c.n, 0)).toBe(2);
    ctx.dispose();
    expect(hiddenIds()).toEqual([]);
  });

  it('waits for list lookups and applies them on the following scan', async () => {
    document.body.innerHTML = '<div class="row" id="a" data-artist="A1"></div><div class="row" id="b" data-artist="B2"></div>';
    worker.listed.add('spotify-artist:B2');
    const ctx = makeContext('open.spotify.com');
    ctx.scanner.add(() =>
      ctx.filter({
        items: '.row',
        kind: 'track',
        decide: (row) => {
          const answer = ctx.check('spotify-artist', row.getAttribute('data-artist') ?? '');
          return answer === undefined ? undefined : answer ? 'artist' : null;
        },
      }),
    );
    ctx.start();
    expect(hiddenIds()).toEqual([]); // nothing known yet
    await settle();
    expect(hiddenIds()).toEqual(['b']);
    expect(worker.requests.filter((r) => r.t === 'lookup')).toHaveLength(1); // one batched request
    ctx.dispose();
  });

  it('stands down for built-in terms when the user searched for AI', () => {
    setUrl('https://example.org/search?q=best+ai+tools');
    const ctx = makeContext('example.org');
    expect(ctx.searchingForAi).toBe(true);
    expect(ctx.judge('Top AI tools of the year')).toBeNull();
    ctx.dispose();
  });

  it('applies custom keywords only when their switch is on', () => {
    const lists = { keywords: ['crypto'] };
    const off = makeContext('example.org', {}, lists);
    const on = makeContext('example.org', { features: { customLists: true } }, lists);
    expect(off.judge('crypto prices today')).toBeNull();
    expect(on.judge('crypto prices today')).toBe('custom-keyword');
    off.dispose();
    on.dispose();
  });

  it('stands down on a page whose own subject is AI', () => {
    document.title = 'ChatGPT explained | Example Encyclopedia';
    const ctx = makeContext('example.org');
    expect(ctx.judge('How ChatGPT was trained')).toBeNull();
    ctx.dispose();
    document.title = 'Cooking | Example Encyclopedia';
    const other = makeContext('example.org');
    expect(other.judge('How ChatGPT was trained')).toBe('keyword');
    other.dispose();
    document.title = '';
  });

  it('uses the balanced mode and allow-phrases from settings', () => {
    const balanced = makeContext('example.org', { keywordMode: 'balanced' });
    expect(balanced.judge('Claude Monet at the museum')).toBeNull();
    expect(balanced.judge('Claude 3.5 writes code')).toBe('keyword');
    balanced.dispose();
    const allowed = makeContext('example.org', {}, { allowPhrases: ['Gemini horoscope'] });
    expect(allowed.judge('Gemini horoscope for today')).toBeNull();
    allowed.dispose();
  });
});

describe('CosmeticLayer', () => {
  it('turns plain rules into a stylesheet and runs scripted rules on scan', () => {
    document.body.innerHTML = `
      <div id="box" class="ai-box">summary</div>
      <ul><li id="one"><span>Search Assist</span></li><li id="two"><span>Images</span></li></ul>
      <a id="link" class="promo" data-ai="1">x</a>`;
    const ctx = makeContext('example.org');
    ctx.start();
    const layer = new CosmeticLayer(ctx.hider, ctx.scanner, 'ai-feature');
    layer.addLocal([
      rule('example.org##.ai-box'),
      rule('example.org#?#li span:has-text(/^Search Assist$/):upward(li)'),
      rule('example.org##a.promo:remove-attr(data-ai)'),
    ]);
    layer.start();
    ctx.scanner.runNow();

    const sheet = document.getElementById('rs-cosmetic-style')!.textContent ?? '';
    expect(sheet).toContain('.ai-box{display:none!important}');
    expect(getComputedStyle(document.getElementById('box')!).display).toBe('none');
    expect(hiddenIds()).toEqual(['one']);
    expect(document.getElementById('link')!.hasAttribute('data-ai')).toBe(false);

    layer.stop();
    ctx.dispose();
    expect(document.getElementById('rs-cosmetic-style')).toBeNull();
    expect(hiddenIds()).toEqual([]);
  });

  it('respects matches-path', () => {
    setUrl('https://example.org/maps/place');
    document.body.innerHTML = '<div id="x" class="ai-answer">x</div>';
    const ctx = makeContext('example.org');
    ctx.start();
    const layer = new CosmeticLayer(ctx.hider, ctx.scanner, 'ai-answer');
    layer.addLocal([rule('example.org##:matches-path(/search) .ai-answer')]);
    layer.start();
    expect(document.getElementById('rs-cosmetic-style')).toBeNull();
    layer.stop();
    ctx.dispose();
  });
});

describe('in-page UI', () => {
  it('shows a warning card with actions and removes it on close', () => {
    document.body.innerHTML = '<div id="player"></div>';
    const player = document.getElementById('player')!;
    let ran = 0;
    const handle = showOverlay(player, 'Flagged', [{ label: 'Go', run: () => void ran++ }]);
    expect(player.querySelector('[data-rs-ui="overlay"]')).not.toBeNull();
    expect(handle.open).toBe(true);
    handle.close();
    expect(handle.open).toBe(false);
    expect(player.querySelector('[data-rs-ui="overlay"]')).toBeNull();
    expect(ran).toBe(0);
  });

  it('swaps a post for a placeholder and restores it', () => {
    document.body.innerHTML = '<article id="post">long text</article>';
    const post = document.getElementById('post')!;
    const restore = showPlaceholder(post, 'Hidden');
    expect(post.style.display).toBe('none');
    expect(document.querySelector('[data-rs-ui="placeholder"]')).not.toBeNull();
    restore();
    expect(post.style.display).toBe('');
    expect(document.querySelector('[data-rs-ui="placeholder"]')).toBeNull();
  });
});
