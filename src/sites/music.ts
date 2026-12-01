import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';
import { isGenericName } from '../shared/generic-names';
import type { LookupKind } from '../shared/messages';

/**
 * Music services: Spotify, YouTube Music, SoundCloud and Apple Music.
 *
 * Rows and cards by artists on the AI-music lists are hidden, and when a
 * listed artist starts playing the track is skipped. Artists are matched by
 * the service's own artist id where the page exposes one, otherwise by name.
 */

interface Ref {
  kind: LookupKind;
  value: string;
}

interface MusicService {
  /** List rows and cards. */
  rows: string;
  /** Skip container rows that merely wrap other rows. */
  leafOnly?: boolean;
  /** Artist references found in a row or in the player. */
  refs: (root: Element) => Ref[];
  /** The persistent player. */
  player: string;
  /** The part of the player that names the current track. */
  nowPlaying: (player: Element) => Element | null;
  next: (player: Element) => HTMLElement | null;
  /** The service itself marks the current track as AI-generated. */
  platformFlag?: (player: Element) => boolean;
  /** Hide every row on the current page (for example an artist page the service marks as AI). */
  hideWholePage?: () => boolean;
  /** The service itself marks this row or card as AI. */
  rowFlag?: (row: Element) => boolean;
}

const SEPARATORS = /\s*[•·,&;|]\s*|\s+(?:feat\.?|ft\.?|with|x|vs\.?)\s+/i;

/** Split a byline such as "A, B & C • Album • 2024" into candidate artist names. */
export function namesIn(text: string): string[] {
  const out = new Set<string>();
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
  const usable = (name: string) =>
    name.length >= 2 && name.length <= 60 && !/^\d[\d\s.:kmb]*(?:views|plays|songs|tracks|min|sec)?$/.test(name);
  // The whole string first: some names contain a separator themselves.
  const whole = clean(text);
  if (usable(whole)) out.add(whole);
  for (const part of text.split(SEPARATORS)) {
    const name = clean(part);
    if (usable(name)) out.add(name);
  }
  return [...out];
}

function nameRefs(nodes: Element[]): Ref[] {
  const names = new Set<string>();
  for (const node of nodes) {
    // Names made only of genre words ("lofi", "soul tunes") belong to too many real people to match by name.
    for (const name of namesIn(rawText(node))) if (!isGenericName(name)) names.add(name);
    if (names.size >= 16) break;
  }
  return [...names].map((value) => ({ kind: 'artist-name' as const, value }));
}

function idRefs(root: Element, selector: string, pattern: RegExp, kind: LookupKind): Ref[] {
  const ids = new Set<string>();
  const nodes = root.matches(selector) ? [root, ...queryAll(root, selector)] : queryAll(root, selector);
  for (const link of nodes) {
    const m = pattern.exec(link.getAttribute('href') ?? '');
    if (m && m[1]) ids.add(m[1]);
  }
  return [...ids].map((value) => ({ kind, value }));
}

/* --------------------------------- services -------------------------------- */

const SPOTIFY_ARTIST = /\/artist\/([0-9A-Za-z]{22})(?:[/?#]|$)/;

const spotify: MusicService = {
  rows: '[data-testid="tracklist-row"], [data-testid="top-result-card"], [data-encore-id="card"], li[role="row"]',
  refs: (root) => [
    ...idRefs(root, 'a[href*="/artist/"]', SPOTIFY_ARTIST, 'spotify-artist'),
    ...nameRefs(queryAll(root, 'a[href*="/artist/"]')),
  ],
  player: '[data-testid="now-playing-widget"]',
  nowPlaying: (player) => player,
  next: () => document.querySelector<HTMLElement>('button[data-testid="control-button-skip-forward"]'),
  // Spotify lists "Generative AI" among the credits of tracks it knows to be AI-made.
  platformFlag: () =>
    queryAll(document, 'aside [data-encore-id="listRow"][aria-labelledby="listrow-title-GenerativeAI"]').some(
      (row) => row.getClientRects().length > 0,
    ),
  // Rows and cards that Spotify tags "AI Persona", whether or not the artist is on a list.
  rowFlag: (row) => queryAll(row, '[data-encore-id="tag"]').some((tag) => rawText(tag).toLowerCase() === 'ai persona'),
  // Artist pages that Spotify marks with an "AI Persona" button.
  hideWholePage: () =>
    /^\/artist\/[0-9A-Za-z]{22}(?:\/|$)/.test(location.pathname) &&
    queryAll(document, 'button[aria-label*="AI Persona"]').some((button) => button.getClientRects().length > 0),
};

const YT_CHANNEL = /(?:channel|browse)\/(UC[0-9A-Za-z_-]{22})/;

const ytmusic: MusicService = {
  rows: 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-player-queue-item',
  leafOnly: true,
  refs: (root) => [
    ...idRefs(root, 'a[href*="channel/"], a[href*="browse/UC"]', YT_CHANNEL, 'yt-channel-id'),
    ...nameRefs(
      queryAll(
        root,
        '[class*="secondary-flex-columns"] yt-formatted-string, .subtitle yt-formatted-string, .byline, .subtitle a, .byline a, a[href*="channel/"]',
      ),
    ),
  ],
  player: 'ytmusic-player-bar',
  nowPlaying: (player) => player.querySelector('[class*="content-info-wrapper"]'),
  next: (player) => player.querySelector<HTMLElement>('[class*="next-button"]'),
  // A standalone "AI" badge in the player bar, outside the title and byline.
  platformFlag: (player) => {
    const info = player.querySelector('[class*="content-info-wrapper"]');
    return queryAll(player, '[aria-label], [title], span, yt-formatted-string').some((node) => {
      if (info && info.contains(node)) return false;
      if (node.getClientRects().length === 0) return false;
      const label = (node.getAttribute('aria-label') ?? node.getAttribute('title') ?? '').trim().toLowerCase();
      if (label === 'ai') return true;
      return node.childElementCount === 0 && (node.textContent ?? '').trim().toLowerCase() === 'ai';
    });
  },
};

const soundcloud: MusicService = {
  rows: 'li.soundList__item, li[class*="trackList__item"], li[class*="searchList__item"]',
  refs: (root) =>
    nameRefs(
      queryAll(root, '[class*="soundTitle__username"], [class*="trackItem__username"], [class*="userBadge"] a, [class*="LightLink"], [class*="lightLink"]'),
    ),
  player: 'section[aria-label="miniplayer"], .playControls',
  nowPlaying: (player) => player.querySelector('[class*="playbackSoundBadge"]') ?? player,
  next: (player) => player.querySelector<HTMLElement>('[class*="skipControl__next"]'),
};

const APPLE_ARTIST = /\/artist\/(?:[^/]+\/)?(\d{4,})(?:[/?#]|$)/;

const applemusic: MusicService = {
  rows: '[data-testid="track-list-item"], li[class*="shelf-grid__list-item"]',
  refs: (root) => [
    ...idRefs(root, 'a[href*="/artist/"]', APPLE_ARTIST, 'apple-artist'),
    ...nameRefs(
      queryAll(root, 'a[href*="/artist/"], [data-testid*="artist" i], [data-testid*="subtitle" i], [class*="subtitle"], [class*="by-line"]'),
    ),
  ],
  player: '[data-testid="player-bar"], amp-chrome-player',
  nowPlaying: (player) => player.querySelector('[class*="lcd"], amp-lcd') ?? player,
  next: (player) => player.querySelector<HTMLElement>('amp-playback-controls-item-skip.next') ?? document.querySelector<HTMLElement>('amp-playback-controls-item-skip.next'),
};

/* ---------------------------------- engine --------------------------------- */

const STABLE_MS = 300;
const SKIP_WINDOW_MS = 60_000;
const MAX_SKIPS_PER_WINDOW = 10;
const POLL_MS = 400;

function runService(ctx: PageContext, service: MusicService): void {
  /** true = listed, false = clear, undefined = still looking up. */
  const listed = (root: Element): boolean | undefined => {
    let pending = false;
    for (const ref of service.refs(root)) {
      const answer = ctx.check(ref.kind, ref.value);
      if (answer) return true;
      if (answer === undefined) pending = true;
    }
    return pending ? undefined : false;
  };

  const scanRows = () => {
    const wholePage = service.hideWholePage?.() ?? false;
    ctx.filter({
      items: () => {
        const rows = queryAll(document, service.rows);
        return service.leafOnly ? rows.filter((row) => !row.querySelector(service.rows)) : rows;
      },
      kind: 'track',
      key: () => (wholePage ? 'page' : ''),
      decide: (row) => {
        if (wholePage || service.rowFlag?.(row)) return 'label';
        const answer = listed(row);
        if (answer === undefined) return undefined;
        return answer ? 'artist' : null;
      },
    });
  };

  /* Auto-skip: act once per track, only after the display has settled. */
  let lastPrint = '';
  let stableSince = 0;
  let handledPrint = '';
  let skips: number[] = [];

  const click = (button: HTMLElement) => {
    button.click();
    // Custom-element buttons keep the real control in a shadow root.
    button.shadowRoot?.querySelector<HTMLElement>('button')?.click();
  };

  const checkPlayer = () => {
    const player = document.querySelector(service.player);
    if (!player) return;
    const info = service.nowPlaying(player);
    if (!info) return;
    const print = rawText(info).slice(0, 200);
    if (!print) return;
    const now = Date.now();
    if (print !== lastPrint) {
      lastPrint = print;
      stableSince = now;
      return;
    }
    if (print === handledPrint || now - stableSince < STABLE_MS) return;

    const flagged = service.platformFlag?.(player) === true;
    const answer = flagged ? true : listed(info);
    if (answer === undefined) return; // lookup pending, try again on the next tick
    handledPrint = print;
    if (!answer) return;

    skips = skips.filter((at) => now - at < SKIP_WINDOW_MS);
    if (skips.length >= MAX_SKIPS_PER_WINDOW) return; // a queue full of listed artists: stop fighting it
    const button = service.next(player);
    if (!button || button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true') return;
    skips.push(now);
    ctx.tally(1, 'track', 'skip'); // an event, not a warning: every skip counts
    click(button);
  };

  ctx.scanner.add(scanRows);
  const timer = setInterval(checkPlayer, POLL_MS);
  ctx.onCleanup(() => clearInterval(timer));
}

export const spotifyModule = (ctx: PageContext): void => runService(ctx, spotify);
export const ytMusicModule = (ctx: PageContext): void => runService(ctx, ytmusic);
export const soundcloudModule = (ctx: PageContext): void => runService(ctx, soundcloud);
export const appleMusicModule = (ctx: PageContext): void => runService(ctx, applemusic);
