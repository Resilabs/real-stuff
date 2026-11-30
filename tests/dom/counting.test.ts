// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { installChrome, makeContext, setUrl, type FakeWorker } from '../helpers/env';

let worker: FakeWorker;

beforeEach(() => {
  setUrl('https://blog.example.org/');
  document.head.innerHTML = '';
  document.body.innerHTML = '<article id="a1">one</article><article id="a2">two</article>';
  worker = installChrome();
});

const again = (): (boolean | undefined)[] => worker.counts.map((count) => count.again);

describe('counting across an off and on switch', () => {
  it('reports each hidden item to the statistics once per page', () => {
    const a1 = document.getElementById('a1') as HTMLElement;
    const a2 = document.getElementById('a2') as HTMLElement;

    const first = makeContext('blog.example.org');
    first.start();
    first.hider.hide(a1, 'keyword', 'item');
    first.hider.note(a2, 'ai-feature');
    expect(again()).toEqual([undefined, undefined]);
    first.dispose(); // filtering switched off: everything is shown again
    expect(a1.hasAttribute('data-rs-hidden')).toBe(false);

    const second = makeContext('blog.example.org'); // and on again
    second.start();
    second.hider.hide(a1, 'keyword', 'item');
    second.hider.note(a2, 'ai-feature');
    expect(again()).toEqual([undefined, undefined, true, true]);
    expect(second.hidden).toBe(2); // the page count still shows both
    expect(second.report().hides).toEqual({ 'keyword/item': 1, 'rule/ai-feature': 1 });

    // A list row that is reused for different content is a new item.
    second.hider.forget(a1);
    second.hider.hide(a1, 'keyword', 'item');
    expect(again().at(-1)).toBeUndefined();
    second.dispose();
  });

  it('counts a warning once per page address, and every skipped track', () => {
    setUrl('https://www.youtube.com/watch?v=abc');
    const first = makeContext('www.youtube.com');
    first.tally(1, 'video');
    first.dispose();

    const second = makeContext('www.youtube.com');
    second.tally(1, 'video'); // the same warning, shown again after off and on
    setUrl('https://www.youtube.com/watch?v=def');
    second.tally(1, 'video'); // another video: a new warning
    second.tally(1, 'track', 'skip');
    second.tally(1, 'track', 'skip');
    expect(again()).toEqual([undefined, true, undefined, undefined, undefined]);
    second.dispose();
  });
});
