import { VoiceSampler } from '../classify/voice';
import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';
import { showOverlay } from '../engine/overlay';
import { findAiHashtag } from '../detect/signals';

/**
 * TikTok (governed by the same toggle as YouTube, as in the reference product).
 *
 * Grids (search, explore, profiles): matching tiles are hidden.
 * The vertical feed and single-video pages: a warning card is laid over the
 * video instead, with a Skip button, because removing the current item from a
 * snap-scrolling feed breaks it.
 */

const GRID_ITEM = '[id^="grid-item-container"]';
const FEED_ITEM = 'article[id^="one-column-item-"]';
const VIDEO_PAGE = 'div[class*="BaseBodyContainer"]';
/** TikTok's own "AI-generated" label and its help link. */
const PLATFORM_LABEL = '[data-e2e="aigc-tag"], a[href*="ai-generated-content"]';

function whyFlagged(ctx: PageContext, node: Element): string | null {
  if (node.querySelector(PLATFORM_LABEL)) return 'TikTok labels this video as AI-generated.';
  const text = rawText(node);
  const tag = findAiHashtag(text);
  if (tag) return `This video is tagged #${tag}.`;
  if (ctx.judge(text)) return 'This video mentions AI.';
  return null;
}

function skipFrom(article: Element | null): void {
  const next = article?.nextElementSibling;
  if (next) {
    next.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
}

export function tiktokModule(ctx: PageContext): void {
  const warned = new WeakSet<Element>();
  const voice = new VoiceSampler(ctx, { every: 3, minDurationSec: 45, requireSound: true, delayMs: 5000 });

  const warn = (holder: Element, message: string, article: Element | null) => {
    if (warned.has(holder)) return;
    warned.add(holder);
    const surface = (holder.querySelector<HTMLElement>('[id^="media-card-"]') ?? holder) as HTMLElement;
    ctx.tally(1, 'video');
    showOverlay(surface, message, [
      { label: 'Skip', primary: true, run: () => skipFrom(article) },
      { label: 'Watch anyway', run: () => undefined },
    ]);
  };

  ctx.scanner.add(() => {
    ctx.filter({
      items: GRID_ITEM,
      kind: 'video',
      decide: (item, text) => {
        if (item.querySelector(PLATFORM_LABEL)) return 'label';
        if (findAiHashtag(text)) return 'hashtag';
        return ctx.judge(text);
      },
    });

    const onVideoPage = location.pathname.includes('/video/');
    const holders = onVideoPage ? queryAll(document, VIDEO_PAGE).slice(0, 1) : queryAll(document, FEED_ITEM);
    for (const holder of holders) {
      if (warned.has(holder)) continue;
      const message = whyFlagged(ctx, holder);
      if (message) {
        warn(holder, message, onVideoPage ? null : holder);
        continue;
      }
      const video = holder.querySelector('video');
      if (video && voice.enabled) {
        const key = video.currentSrc || video.src || holder.id || location.pathname;
        voice.consider(
          video,
          key,
          () => video.isConnected && !video.paused,
          () => warn(holder, "This video's audio was flagged as AI-generated.", onVideoPage ? null : holder),
        );
      }
    }
  });
}
