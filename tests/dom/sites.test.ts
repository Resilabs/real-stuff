// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PageContext } from '../../src/engine/context';
import { SITE_MODULES } from '../../src/sites';
import { hiddenIds, installChrome, makeContext, placeAt, settle, setUrl, type FakeWorker } from '../helpers/env';
import type { Settings, UserLists } from '../../src/shared/settings';

let worker: FakeWorker;
let ctx: PageContext | null = null;

function run(url: string, html: string, settings: Partial<Settings> = {}, lists: Partial<UserLists> = {}): PageContext {
  setUrl(url);
  document.body.innerHTML = html;
  const host = new URL(url).hostname;
  const context = makeContext(host, settings, lists);
  ctx = context;
  context.start();
  const module = SITE_MODULES[context.site.site];
  if (!module) throw new Error(`no module for ${context.site.site}`);
  module(context);
  context.scanner.runNow();
  return context;
}

const overlays = () => document.querySelectorAll('[data-rs-ui="overlay"]').length;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  worker = installChrome();
});

afterEach(() => {
  ctx?.dispose();
  ctx = null;
});

describe('X', () => {
  const timeline = `
    <article id="t1" data-testid="tweet"><div data-testid="tweetText">Just shipped my new AI agent</div></article>
    <article id="t2" data-testid="tweet"><div data-testid="tweetText">Lovely weather in Lisbon</div></article>
    <article id="t3" data-testid="tweet"><div data-testid="tweetText">Look at this</div><a href="https://grok.com/share/abc">grok.com</a></article>
    <article id="t4" data-testid="tweet"><div data-testid="tweetText">A photo</div><a href="https://grok.com/imagine?action=img_edit&id=1">Edit image</a></article>
    <article id="t5" data-testid="tweet"><span>Promoted by OpenAI</span><div data-testid="tweetText">Try our product</div></article>`;

  it('hides AI posts and shared Grok chats in timelines', () => {
    run('https://x.com/home', timeline);
    expect(hiddenIds()).toEqual(['t1', 't3']);
  });

  it('never hides the post you opened, and only filters replies for Grok links', () => {
    run('https://x.com/someone/status/123', timeline);
    expect(hiddenIds()).toEqual(['t3']);
  });

  it('shows everything when you searched for AI yourself', () => {
    run('https://x.com/search?q=AI%20agents', timeline);
    expect(hiddenIds()).toEqual(['t3']);
  });
});

describe('Reddit', () => {
  const feed = `
    <article id="a1" aria-label="Which LLM do you use for coding?"><shreddit-post post-title="Which LLM do you use for coding?"></shreddit-post></article>
    <article id="a2" aria-label="My sourdough finally worked"><shreddit-post post-title="My sourdough finally worked"><a href="/r/bread/comments/1/x">x</a></shreddit-post></article>
    <shreddit-post id="a3" post-title="Midjourney v7 is wild"></shreddit-post>`;

  it('hides AI posts in feeds, at the outer element', () => {
    run('https://www.reddit.com/r/all/', feed);
    expect(hiddenIds()).toEqual(['a1', 'a3']);
    expect(worker.counts).toHaveLength(2);
  });

  it('leaves comment threads alone', () => {
    run('https://www.reddit.com/r/bread/comments/1/my_sourdough/', feed);
    expect(hiddenIds()).toEqual([]);
  });

  it('filters search result posts but not other tracker elements', () => {
    run(
      'https://www.reddit.com/search/?q=bread',
      `<search-telemetry-tracker id="s1" data-testid="search-sdui-post">ChatGPT wrote my recipe</search-telemetry-tracker>
       <search-telemetry-tracker id="s2" data-testid="search-sdui-post">Rye starter help</search-telemetry-tracker>
       <search-telemetry-tracker id="s3">Communities about AI</search-telemetry-tracker>`,
    );
    expect(hiddenIds()).toEqual(['s1']);
  });
});

describe('YouTube', () => {
  const card = (id: string, title: string, channel: string, handle: string, extra = '') => `
    <ytd-rich-item-renderer id="${id}">
      <a id="video-title" href="/watch?v=${id}">${title}</a>
      <ytd-channel-name><a href="/@${handle}">${channel}</a></ytd-channel-name>${extra}
    </ytd-rich-item-renderer>`;

  it('hides cards by keyword, listed channel handle and listed channel name', async () => {
    worker.listed.add('yt-handle:slopfactory');
    worker.listed.add('channel-name:lofi phantom');
    run(
      'https://www.youtube.com/',
      card('v1', 'Restoring a 1970s road bike', 'Bike Shed', 'bikeshed') +
        card('v2', 'I let ChatGPT plan my week', 'Daily Vlogs', 'dailyvlogs') +
        card('v3', 'Relaxing ocean waves', 'Slop Factory', 'SlopFactory') +
        card('v4', 'Rainy night beats', 'Lofi Phantom', 'lofiphantom'),
    );
    expect(hiddenIds()).toEqual(['v2']); // keyword hits are immediate
    await settle();
    expect(hiddenIds()).toEqual(['v2', 'v3', 'v4']);
  });

  it('applies your own block and allow lists when their switch is on', async () => {
    const html =
      card('v1', 'Restoring a 1970s road bike', 'Bike Shed', 'bikeshed') +
      card('v2', 'How I use AI for research', 'Trusted Science', 'trustedscience');
    const lists = { ytBlocked: ['bike shed'], ytAllowed: ['Trusted Science'] };
    run('https://www.youtube.com/', html, { features: { customLists: true } }, lists);
    await settle();
    expect(hiddenIds()).toEqual(['v1']);
    ctx?.dispose();

    run('https://www.youtube.com/', html, {}, lists); // switch off: lists are ignored
    await settle();
    expect(hiddenIds()).toEqual(['v2']);
  });

  it('does not judge a card by the AI summary YouTube attaches to it, and hides that summary', async () => {
    run(
      'https://www.youtube.com/results?search_query=bike+repair',
      `<ytd-video-renderer id="v1">
         <a id="video-title" href="/watch?v=v1">Fixing a flat tyre</a>
         <ytd-channel-name><a href="/@bikeshed">Bike Shed</a></ytd-channel-name>
         <div id="expandable-metadata"><span id="sum">Summary: generated with AI</span></div>
       </ytd-video-renderer>`,
    );
    await settle();
    expect(hiddenIds()).toEqual(['expandable-metadata']);
  });

  it('hides Shorts in the search grid by their whole cell, so no hole is left', async () => {
    const short = (id: string, title: string) => `
      <div id="${id}" class="ytGridShelfViewModelGridShelfItem">
        <ytm-shorts-lockup-view-model-v2><ytm-shorts-lockup-view-model>
          <a href="/shorts/${id}"><h3>${title}</h3></a><div>832K views</div>
        </ytm-shorts-lockup-view-model></ytm-shorts-lockup-view-model-v2>
      </div>`;
    run(
      'https://www.youtube.com/results?search_query=sad+cat+story',
      `<grid-shelf-view-model><div class="ytGridShelfViewModelGridShelfRow">
         ${short('s1', 'Sad Cat Story - AI Video #catstory #aivideo')}
         ${short('s2', 'My cat meets the new kitten')}
         ${short('s3', 'Nobody believed in them #catstory #aicat #cat')}
       </div></grid-shelf-view-model>`,
    );
    await settle();
    expect(hiddenIds()).toEqual(['s1', 's3']);
  });

  it('does not match a channel by a name made only of genre words', async () => {
    worker.listed.add('channel-name:country blues');
    run('https://www.youtube.com/', card('v1', 'Porch session', 'Country Blues', 'countrybluesporch'));
    await settle();
    expect(hiddenIds()).toEqual([]);
  });

  it('shows nothing hidden on the watch history page', async () => {
    run('https://www.youtube.com/feed/history', card('v2', 'I let ChatGPT plan my week', 'Daily Vlogs', 'dailyvlogs'));
    await settle();
    expect(hiddenIds()).toEqual([]);
  });

  const watch = (description: string, extra = '') => `
    <div id="movie_player"><video></video></div>
    <ytd-watch-metadata>
      <div id="title"><h1>Top 10 ocean facts</h1></div>
      <div id="owner"><ytd-channel-name><a href="/@facts">Facts Daily</a></ytd-channel-name></div>
      <div id="description">${description}</div>
    </ytd-watch-metadata>${extra}`;

  it('warns on the watch page for an AI hashtag', () => {
    run('https://www.youtube.com/watch?v=abc', watch('Enjoy! #ocean #aivideo'));
    expect(overlays()).toBe(1);
    expect(document.querySelector('#movie_player [data-rs-ui="overlay"]')).not.toBeNull();
    expect(worker.counts).toEqual([{ n: 1, kind: 'video', platform: 'YouTube' }]);
    ctx!.scanner.runNow();
    expect(worker.counts).toHaveLength(1); // one warning per video
  });

  it('warns for an AI hashtag in the title when the description is empty', () => {
    run('https://www.youtube.com/watch?v=abc', watch('No description has been added to this video.').replace('Top 10 ocean facts', 'Sad Cat Story #catstory #aivideo'));
    expect(overlays()).toBe(1);
  });

  it("warns for YouTube's own disclosure", () => {
    run(
      'https://www.youtube.com/watch?v=abc',
      watch('No tags', '<div class="ytwHowThisWasMadeSectionViewModelHost">How this content was made: Altered or synthetic content</div>'),
    );
    expect(overlays()).toBe(1);
  });

  it('warns when viewers call the video out, but not when the video is about that topic', () => {
    const comments = `<ytd-comments>
      <ytd-comment-thread-renderer>this is ai slop</ytd-comment-thread-renderer>
      <ytd-comment-thread-renderer>the ai voice gives it away</ytd-comment-thread-renderer>
      <ytd-comment-thread-renderer>ai generated garbage</ytd-comment-thread-renderer>
    </ytd-comments>`;
    run('https://www.youtube.com/watch?v=abc', watch('No tags', comments));
    expect(overlays()).toBe(1);
    ctx?.dispose();

    run('https://www.youtube.com/watch?v=abc', watch('No tags', comments).replace('Top 10 ocean facts', 'The AI slop problem'));
    expect(overlays()).toBe(0);
  });

  it('stays quiet on an ordinary video', () => {
    run('https://www.youtube.com/watch?v=abc', watch('Filmed in Portugal #ocean'));
    expect(overlays()).toBe(0);
    expect(worker.counts).toEqual([]);
  });
});

describe('Google', () => {
  const results = `
    <div id="rcnt"><div id="center_col"><div id="rso">
      <div id="ov"><div><h1>AI Overview</h1><p>Generated answer text</p></div></div>
      <div id="r1"><a href="https://example.org"><h3>Example result</h3></a></div>
      <div id="paa"><div role="heading" aria-level="2" id="paa-h">People also ask</div></div>
    </div></div></div>
    <div role="navigation"><div role="listitem" id="tab-ai"><a href="/search?q=bike&udm=50">AI Mode</a></div>
      <div role="listitem" id="tab-img"><a href="/search?q=bike&udm=2">Images</a></div></div>`;

  it('hides the AI Overview block and the AI Mode tab, and keeps ordinary results', () => {
    run('https://www.google.com/search?q=bike+repair', results);
    expect(hiddenIds()).toEqual(['ov', 'tab-ai']);
  });

  it('recognises the overview heading in other languages', () => {
    run('https://www.google.de/search?q=fahrrad', results.replace('AI Overview', 'Übersicht mit KI'));
    expect(hiddenIds()).toContain('ov');
  });

  it("prefers Google's own container markers when they are present", () => {
    run(
      'https://www.google.com/search?q=bike+repair',
      `<div id="rso">
         <div id="outer"><div id="ready" data-al="AI overview is ready"><div data-hveid="x1" id="inner"><span>AI Overview</span><p>text</p></div></div>
           <div id="sibling">Related searches</div></div>
       </div>`,
    );
    expect(hiddenIds()).toEqual(['ready']);
  });

  it('keeps an ordinary result that merely mentions AI Overviews in its title', () => {
    run(
      'https://www.google.com/search?q=turn+off+ai+overview',
      `<div id="rso"><div id="r1" data-hveid="a"><a href="https://example.org"><h3>What is Google's AI Overview and how do you turn it off?</h3></a>
         <span>Google AI Overview explained in plain words</span></div></div>`,
    );
    expect(hiddenIds()).toEqual([]);
  });

  it('replaces an AI answer inside "People also ask" with a placeholder that can be opened', () => {
    setUrl('https://www.google.com/search?q=bike+repair');
    document.body.innerHTML = `<div id="rso"><div id="paa" data-hveid="p">
        <div role="heading" aria-level="2">People also ask</div>
        <div id="q1"><div role="button" aria-expanded="true">How do I fix a flat?</div>
          <div id="ans" jsname="NRdf4c"><div id="panel" data-subtree="aimc"><span>AI Overview</span><p>Generated steps</p></div></div></div>
        <div id="q2"><div role="button" aria-expanded="false">How often should I oil the chain?</div>
          <div id="ans2" jsname="NRdf4c"><div id="panel2" data-subtree="aimc"><span>AI Overview</span></div></div></div>
      </div></div>`;
    placeAt(document.getElementById('ans')!, 100, 200);
    placeAt(document.getElementById('panel')!, 100, 200); // expanded: has a real height
    const context = makeContext('www.google.com');
    ctx = context;
    context.start();
    SITE_MODULES.google!(context);
    context.scanner.runNow();

    const answer = document.getElementById('ans')!;
    expect(answer.style.display).toBe('none');
    expect(answer.previousElementSibling?.getAttribute('data-rs-ui')).toBe('placeholder');
    expect(document.getElementById('ans2')!.style.display).toBe(''); // collapsed entry is left alone
    expect(hiddenIds()).toEqual([]); // the section itself is never hidden
    expect(worker.counts).toEqual([{ n: 1, kind: 'ai-answer', platform: 'Google' }]);

    context.dispose();
    ctx = null;
    expect(answer.style.display).toBe('');
    expect(document.querySelector('[data-rs-ui="placeholder"]')).toBeNull();
  });

  it('hides AI Mode controls and thread buttons but never the search box', () => {
    run(
      'https://www.google.com/search?q=bike+repair',
      `<form role="search" id="form"><textarea name="q"></textarea><button id="inbox" jscontroller="x">AI Mode</button></form>
       <div id="wrap"><div id="mode" jscontroller="DyTeib">Dive deeper in AI Mode</div></div>
       <button id="threads"><span>Search threads</span></button>
       <button id="plain"><span>Search</span></button>
       <div id="promo"><a href="https://ai.google/about">Learn about AI</a></div>`,
    );
    expect(hiddenIds()).toEqual(['inbox', 'mode', 'promo', 'threads']);
  });

  it('adds a switch next to "People also ask" that turns the page off', async () => {
    run('https://www.google.com/search?q=bike+repair', results);
    const toggle = document.getElementById('rs-google-switch');
    expect(toggle).not.toBeNull();
    expect(toggle!.previousElementSibling?.id).toBe('paa-h');
    expect(toggle!.dataset.on).toBe('true');
  });

  it('filters image results from listed AI image hosts', async () => {
    worker.listed.add('image-url:https://aiart.example/gallery/1');
    run(
      'https://www.google.com/search?q=castle',
      `<div id="rso">
         <div id="i1" data-attrid="images universal"><a href="/imgres?imgurl=x&imgrefurl=https%3A%2F%2Faiart.example%2Fgallery%2F1">a</a></div>
         <div id="i2" data-attrid="images universal" data-lpage="https://photos.example/castle">b</div>
       </div>`,
    );
    await settle();
    expect(hiddenIds()).toEqual(['i1']);
  });
});

describe('music services', () => {
  it('hides rows by listed artists on Spotify and skips them when they play', async () => {
    const listed = 'A'.repeat(22);
    const clean = 'B'.repeat(22);
    worker.listed.add(`spotify-artist:${listed}`);
    let skipped = 0;
    run(
      'https://open.spotify.com/playlist/xyz',
      `<div id="row1" data-testid="tracklist-row"><a href="/artist/${listed}">Neon Static</a></div>
       <div id="row2" data-testid="tracklist-row"><a href="/artist/${clean}">Real Band</a></div>
       <div data-testid="now-playing-widget"><a href="/track/1">Song</a> <a href="/artist/${listed}">Neon Static</a></div>
       <button id="next" data-testid="control-button-skip-forward"></button>`,
    );
    document.getElementById('next')!.addEventListener('click', () => skipped++);
    await settle(1500);
    expect(hiddenIds()).toEqual(['row1']);
    expect(skipped).toBe(1); // once per track, however long it stays on screen
  });

  it('matches by artist name on services without ids', async () => {
    worker.listed.add('artist-name:neon static');
    run(
      'https://soundcloud.com/discover',
      `<ul><li id="s1" class="soundList__item"><a class="soundTitle__username">Neon Static</a><a class="soundTitle__title">Track one</a></li>
           <li id="s2" class="soundList__item"><a class="soundTitle__username">Real Band</a><a class="soundTitle__title">Neon Static</a></li></ul>`,
    );
    await settle();
    expect(hiddenIds()).toEqual(['s1']); // a song merely titled like a listed artist stays
  });

  it('does not match by a name made only of genre words, such as an account called LoFi', async () => {
    worker.listed.add('artist-name:lofi');
    worker.listed.add('artist-name:lofi chill');
    run(
      'https://soundcloud.com/search?q=lofi',
      `<ul><li id="s1" class="soundList__item"><a class="soundTitle__username">LoFi</a><a class="soundTitle__title">LoFi Chill</a></li></ul>`,
    );
    await settle();
    expect(hiddenIds()).toEqual([]);
  });

  it('hides Spotify rows and cards that Spotify itself tags "AI Persona"', async () => {
    run(
      'https://open.spotify.com/search/xania',
      `<div id="card" data-testid="top-result-card"><a href="/artist/${'C'.repeat(22)}">Xania Monet</a><span data-encore-id="tag">AI Persona</span></div>
       <div id="row1" data-testid="tracklist-row"><a href="/artist/${'C'.repeat(22)}">Xania Monet</a><span data-encore-id="tag">AI Persona</span></div>
       <div id="row2" data-testid="tracklist-row"><a href="/artist/${'D'.repeat(22)}">Real Band</a><span data-encore-id="tag">Explicit</span></div>`,
    );
    await settle();
    expect(hiddenIds()).toEqual(['card', 'row1']);
  });
});

describe('Meta', () => {
  it('hides Instagram feed posts by keyword and hashtag, and labelled posts once they are off screen', () => {
    setUrl('https://www.instagram.com/');
    document.body.innerHTML = `<main>
      <article id="p1"><span>Sunset in Porto</span></article>
      <article id="p2"><span>Made this with Midjourney</span></article>
      <article id="p3"><span>Cute kittens #aicats</span></article>
      <article id="p4"><span>A portrait</span><div role="button">AI info</div></article>
      <article id="p5"><span>Another portrait</span><div role="button">AI info</div></article>
    </main>`;
    placeAt(document.getElementById('p4')!, 100); // on screen
    placeAt(document.getElementById('p5')!, 5000); // further down the feed
    const context = makeContext('www.instagram.com');
    ctx = context;
    context.start();
    SITE_MODULES.instagram!(context);
    context.scanner.runNow();
    expect(hiddenIds()).toEqual(['p2', 'p3', 'p5']);
  });

  it('warns on a single Instagram post that carries the AI label', () => {
    run('https://www.instagram.com/p/abc123/', '<main><article><video></video><div role="button">AI info</div></article></main>');
    expect(overlays()).toBe(1);
  });

  it('hides Threads posts by keyword', () => {
    run(
      'https://www.threads.com/',
      `<div id="th1" data-pressable-container="true" data-interactive-id="1">Trying the new Claude model</div>
       <div id="th2" data-pressable-container="true" data-interactive-id="2">Coffee first</div>`,
    );
    expect(hiddenIds()).toEqual(['th1']);
  });
});

describe('Pinterest and TikTok', () => {
  it('hides AI pins in grids', () => {
    run(
      'https://www.pinterest.com/',
      `<div id="pin1" data-test-id="pin"><a aria-label="Stable Diffusion castle art" href="/pin/1/"></a></div>
       <div id="pin2" data-test-id="pin"><a aria-label="Oak bookshelf plans" href="/pin/2/"></a></div>`,
    );
    expect(hiddenIds()).toEqual(['pin1']);
  });

  it('blurs a pin that Pinterest labels as AI and offers to show it', () => {
    run(
      'https://www.pinterest.com/pin/12345/',
      '<div id="closeup" data-test-id="closeup-visual-container"><img src="x.jpg"><div data-test-id="ai-generated-label">AI modified</div></div>',
    );
    expect(document.getElementById('closeup')!.hasAttribute('data-rs-blur')).toBe(true);
    expect(overlays()).toBe(1);
  });

  it('hides TikTok grid items and warns on labelled feed videos', () => {
    run(
      'https://www.tiktok.com/foryou',
      `<div id="grid-item-container-1">My AI girlfriend #aigirl</div>
       <div id="grid-item-container-2">Skate clips</div>
       <article id="one-column-item-0"><div id="media-card-0"><video></video></div><div data-e2e="aigc-tag">AI-generated</div></article>
       <article id="one-column-item-1"><div id="media-card-1"><video></video></div><span>Dog at the beach</span></article>`,
    );
    expect(hiddenIds()).toEqual(['grid-item-container-1']);
    expect(document.querySelector('#media-card-0 [data-rs-ui="overlay"]')).not.toBeNull();
    expect(document.querySelector('#media-card-1 [data-rs-ui="overlay"]')).toBeNull();
  });
});

describe('work apps', () => {
  it('hides AI promotions in the Gmail category tabs only', () => {
    run(
      'https://mail.google.com/mail/u/0/',
      `<div id=":1p" role="tabpanel"><table><tr id="m0" role="row"><td>Your AI invoice from a colleague</td></tr></table></div>
       <div id=":1q" role="tabpanel"><table>
         <tr id="m1" role="row"><td>Try our new AI assistant today</td></tr>
         <tr id="m2" role="row"><td>50% off running shoes</td></tr></table></div>`,
      { features: { workspace: true } },
    );
    expect(hiddenIds()).toEqual(['m1']);
    expect(worker.counts[0]).toMatchObject({ kind: 'email', platform: 'Gmail' });
  });

  it('hides generative menu entries in Docs by their label', () => {
    run(
      'https://docs.google.com/presentation/d/1/edit',
      `<div id="mi1" class="goog-menuitem"><span aria-label="Generate an image o">Generate an image</span></div>
       <div id="sep" class="goog-menuseparator"></div>
       <div id="mi2" class="goog-menuitem"><span aria-label="Image from Drive d">Drive</span></div>`,
      { features: { workspace: true } },
    );
    expect(hiddenIds()).toEqual(['mi1', 'sep']);
  });
});
