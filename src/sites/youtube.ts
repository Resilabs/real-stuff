import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';
import type { HideReason } from '../engine/hider';
import { showOverlay, type OverlayAction, type OverlayHandle } from '../engine/overlay';
import { commentsSuggestAi, findAiHashtag } from '../detect/signals';
import { isGenericName } from '../shared/generic-names';
import { LIMITS, loadLists, saveLists } from '../shared/settings';

/**
 * YouTube.
 *
 * Feeds (home, search, sidebar, channel pages): a card is hidden when its
 * channel is on a blocklist or its text mentions AI.
 * Watch and Shorts pages: a warning card is laid over the player when the
 * video carries YouTube's own AI disclosure, an AI hashtag, or enough viewer
 * comments calling it AI. The viewer can dismiss it and keep watching.
 */

const CARD_SELECTOR = [
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-playlist-video-renderer',
  'ytd-reel-item-renderer',
  'yt-lockup-view-model',
  // Shorts in search results and shelves. The grid cell is hidden so no hole is left.
  '.ytGridShelfViewModelGridShelfItem',
  'ytm-shorts-lockup-view-model-v2',
  'ytm-shorts-lockup-view-model',
].join(',');

const AI_SUMMARY_SELECTOR = '#expandable-metadata, expandable-metadata';

/** Titles YouTube gives its generated summaries, by interface language. */
const SUMMARY_WORDS = ['summary', 'zusammenfassung', 'resumen', 'résumé', 'resume', 'riepilogo', 'sommario', 'samenvatting', 'resumo'];

/** Wording of YouTube's "How this content was made" disclosure, by interface language. */
const DISCLOSURE_TEXT = [
  'altered or synthetic content',
  'made with ai',
  'veränderte oder synthetische inhalte',
  'mit ki erstellt',
  'contenido alterado o sintético',
  'creado con ia',
  'hecho con ia',
  'contenu modifié ou synthétique',
  "créé avec l'ia",
  "réalisé avec l'ia",
  'contenuti sintetici o alterati',
  "creato con l'ia",
  "realizzato con l'ia",
  'conteúdo alterado ou sintético',
  'conteúdo sintético ou alterado',
  'criado com ia',
  'feito com ia',
  'aangepaste of synthetische content',
  'gemaakt met ai',
];

const AI_BADGES = new Set(['AI', 'IA', 'KI', 'ШІ', 'ИИ']);

const DESCRIPTION_SELECTOR = [
  'ytd-watch-metadata #description',
  '#description-inline-expander',
  'ytd-expandable-video-description-body-renderer',
  '#structured-description',
].join(',');
/** Some uploaders put their hashtags in the title and leave the description empty. */
const WATCH_TITLE_SELECTOR = 'ytd-watch-metadata #title';
const SHORTS_CAPTION_SELECTOR = 'yt-reel-metapanel-view-model, #metapanel, #overlay.ytd-reel-video-renderer';

const isWatch = () => location.pathname.startsWith('/watch');
const isShorts = () => location.pathname.startsWith('/shorts');
const isHistory = () => location.pathname.startsWith('/feed/history');

function currentVideoId(): string {
  if (isWatch()) return new URLSearchParams(location.search).get('v') ?? '';
  const m = /^\/shorts\/([^/?#]+)/.exec(location.pathname);
  return m && m[1] ? m[1] : '';
}

function handleOf(card: Element): string {
  for (const link of queryAll<HTMLAnchorElement>(card, 'a[href^="/@"], a[href*="youtube.com/@"]')) {
    const href = link.getAttribute('href') ?? '';
    const m = /\/@([^/?#]+)/.exec(href);
    if (!m || !m[1]) continue;
    try {
      return decodeURIComponent(m[1]).toLowerCase();
    } catch {
      return m[1].toLowerCase();
    }
  }
  return '';
}

function channelNamesOf(card: Element): string[] {
  const names = new Set<string>();
  const add = (text: string | null | undefined) => {
    const first = (text ?? '').split('\n')[0]?.trim().toLowerCase();
    if (first && first.length <= 80) names.add(first);
  };
  for (const link of queryAll(card, '#channel-name a, ytd-channel-name a, a[href^="/@"], a[href^="/channel/"]')) add(link.textContent);
  for (const node of queryAll(card, '#channel-name, ytd-channel-name')) add(node.textContent);
  return [...names];
}

/** Card text without YouTube's generated summary, which would otherwise always mention AI. */
function cardText(card: Element): string {
  const summary = card.querySelector(AI_SUMMARY_SELECTOR);
  if (!summary) return rawText(card);
  const clone = card.cloneNode(true) as Element;
  clone.querySelectorAll(AI_SUMMARY_SELECTOR).forEach((n) => n.remove());
  return rawText(clone);
}

export function youtubeModule(ctx: PageContext): void {
  const custom = ctx.has('customLists');
  const blockedNames = new Set(custom ? ctx.lists.ytBlocked.map((n) => n.toLowerCase()) : []);
  const allowedNames = new Set(custom ? ctx.lists.ytAllowed.map((n) => n.toLowerCase()) : []);

  /* ------------------------------ channel pages ----------------------------- */

  const onAllowedChannelPage = (): boolean => {
    if (allowedNames.size === 0 || !/^\/@[^/?#]+/.test(location.pathname)) return false;
    const header = rawText(document.querySelector('yt-page-header-view-model h1, #channel-header #channel-name, ytd-channel-name#channel-name')).toLowerCase();
    if (!header) return false;
    for (const name of allowedNames) {
      if (header === name) return true;
      if (name.length >= 3 && header.includes(name)) return true;
      if (header.length >= 3 && name.includes(header)) return true;
    }
    return false;
  };

  /* ---------------------------------- feeds --------------------------------- */

  const decideCard = (card: Element, text: string): HideReason | null | undefined => {
    const names = channelNamesOf(card);
    if (names.some((n) => allowedNames.has(n))) return null;
    if (names.some((n) => blockedNames.has(n))) return 'channel';

    let pending = false;
    // Handle lists apply to browsing surfaces, not to the "up next" column of a video you chose.
    if (!isWatch() && !isShorts()) {
      const handle = handleOf(card);
      if (handle) {
        const listed = ctx.check('yt-handle', handle);
        if (listed) return 'channel';
        if (listed === undefined) pending = true;
      }
    }
    for (const name of names) {
      // The name list comes from music projects. Short single-word names and plain genre words collide with human creators.
      if ((name.length < 8 && !name.includes(' ')) || isGenericName(name)) continue;
      const listed = ctx.check('channel-name', name);
      if (listed) return 'channel';
      if (listed === undefined) pending = true;
    }
    const verdict = ctx.judge(text);
    if (verdict) return verdict;
    // Tags such as #aicat or #aivideogenerator carry no standalone "AI" for the keyword check to find.
    if (findAiHashtag(text)) return 'hashtag';
    return pending ? undefined : null;
  };

  const scanFeeds = () => {
    if (isHistory() || onAllowedChannelPage()) return;
    if (ctx.searchingForAi) return;
    ctx.filter({
      items: () => queryAll(document, CARD_SELECTOR).filter((card) => !card.parentElement?.closest(CARD_SELECTOR)),
      kind: 'video',
      text: cardText,
      key: handleOf,
      decide: decideCard,
    });
  };

  /* ------------------------------ AI summaries ------------------------------ */

  const scanSummaries = () => {
    if (isHistory()) return;
    for (const summary of queryAll(document, AI_SUMMARY_SELECTOR)) {
      const text = rawText(summary).toLowerCase();
      if (!text) continue;
      const looksGenerated =
        SUMMARY_WORDS.some((word) => text.includes(word)) || /(?<![\w])(?:ai|ia)(?![\w])/.test(text) || ctx.judge(text) !== null;
      if (looksGenerated) ctx.hider.hide(summary, 'rule', 'ai-feature');
    }
  };

  /* ---------------------------- watch page warning --------------------------- */

  const warned = new Set<string>();
  const commentsDone = new Set<string>();
  let overlay: OverlayHandle | null = null;

  const playerContainer = (): HTMLElement | null => {
    if (isShorts()) {
      return document.querySelector<HTMLElement>(
        'ytd-reel-video-renderer[is-active] #short-video-container, #shorts-player, ytd-reel-video-renderer[is-active], ytd-shorts',
      );
    }
    return document.querySelector<HTMLElement>('#movie_player') ?? document.querySelector<HTMLElement>('ytd-player');
  };

  const watchChannelName = (): string =>
    rawText(document.querySelector('ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a, #upload-info ytd-channel-name a'));

  const warn = (id: string, message: string) => {
    if (warned.has(id) || currentVideoId() !== id) return;
    const container = playerContainer();
    if (!container) return;
    warned.add(id);
    ctx.tally(1, 'video');

    const actions: OverlayAction[] = [
      { label: 'Home', primary: true, run: () => void (location.href = 'https://www.youtube.com/') },
      { label: 'Subscriptions', run: () => void (location.href = 'https://www.youtube.com/feed/subscriptions') },
    ];
    const channel = watchChannelName();
    if (custom && !isShorts() && channel) {
      actions.push({
        label: 'Block channel',
        run: () => {
          void loadLists().then((lists) => {
            const exists = lists.ytBlocked.some((n) => n.toLowerCase() === channel.toLowerCase());
            if (!exists && lists.ytBlocked.length < LIMITS.channels) {
              return saveLists({ ...lists, ytBlocked: [...lists.ytBlocked, channel.slice(0, LIMITS.channelLength)] });
            }
            return undefined;
          });
        },
      });
    }
    overlay?.close();
    overlay = showOverlay(container, message, actions);
  };

  const scanWatch = () => {
    const id = currentVideoId();
    if (!id || warned.has(id)) return;

    // 1. YouTube's own disclosure
    for (const badge of queryAll(document, '.ytBadgeShapeText, .yt-badge-shape__text')) {
      // Badges on recommended videos say nothing about the one being watched.
      if (badge.closest(`${CARD_SELECTOR}, #secondary, #related`)) continue;
      if (AI_BADGES.has(rawText(badge).toUpperCase())) {
        warn(id, 'YouTube labels this video as AI content.');
        return;
      }
    }
    for (const section of queryAll(document, '.ytwHowThisWasMadeSectionViewModelHost, how-this-was-made-section-view-model')) {
      const text = rawText(section).toLowerCase();
      if (DISCLOSURE_TEXT.some((phrase) => text.includes(phrase))) {
        warn(id, 'The uploader disclosed altered or synthetic content in this video.');
        return;
      }
    }

    // 2. Hashtags in the title, the description or the Shorts caption
    const caption = queryAll(document, isShorts() ? SHORTS_CAPTION_SELECTOR : `${DESCRIPTION_SELECTOR}, ${WATCH_TITLE_SELECTOR}`)
      .filter((node) => !node.closest('ytd-comments, #comments'))
      .map((node) => rawText(node))
      .join(' ');
    const tag = findAiHashtag(caption);
    if (tag) {
      warn(id, `This video is tagged #${tag}.`);
      return;
    }

    // 3. Viewers calling it out in the comments
    if (isWatch() && !commentsDone.has(id)) {
      const threads = queryAll(document, 'ytd-comments ytd-comment-thread-renderer, ytd-comments ytd-comment-view-model');
      if (threads.length > 0) {
        const comments = threads.slice(0, 25).map((thread) => rawText(thread));
        const title = rawText(document.querySelector('ytd-watch-metadata #title, #title h1'));
        if (commentsSuggestAi(comments, title)) {
          warn(id, 'Several viewers say this video is AI-generated.');
          return;
        }
        if (threads.length >= 25) commentsDone.add(id);
      }
    }
  };

  ctx.scanner.add(() => {
    scanSummaries();
    scanFeeds();
    if (isWatch() || isShorts()) scanWatch();
  });

  // A new video replaces the old warning; scrolling Shorts counts as navigation.
  ctx.scanner.onNavigate(() => {
    overlay?.close();
    overlay = null;
  });
  ctx.onCleanup(() => overlay?.close());
}
