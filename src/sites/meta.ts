import { TextSampler } from '../classify/text';
import { VoiceSampler } from '../classify/voice';
import type { PageContext } from '../engine/context';
import { belowViewport, queryAll, rawText } from '../engine/dom';
import type { HideReason } from '../engine/hider';
import { showOverlay, type OverlayHandle } from '../engine/overlay';
import { findAiHashtag } from '../detect/signals';

/**
 * Instagram, Facebook and Threads.
 *
 * Signals: Meta's own "AI info" label on a post, AI hashtags, and AI terms in
 * the post text. Feed posts are hidden. On a single post or reel page a
 * warning card is shown over the media instead, with a way back to the feed.
 */

/** Text of Meta's AI disclosure chip, by interface language (lowercase). */
const META_AI_LABELS = new Set([
  'ai info',
  'ai content',
  'made with ai',
  'ki-info',
  'ki-inhalt',
  'ki inhalt',
  'infos zur ki',
  'infos ia',
  'contenu ia',
  "contenu d'ia",
  'información de ia',
  'contenido de ia',
  'contenido ia',
  'informazioni ia',
  'contenuto ia',
  'contenuto di ia',
  'informações de ia',
  'conteúdo de ia',
  'conteúdo ia',
  'conteudo de ia',
  'conteudo ia',
  'ai-info',
  'ai-inhoud',
]);

function norm(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Does this subtree contain Meta's AI disclosure chip? It is always a button. */
export function hasMetaAiLabel(root: ParentNode): boolean {
  for (const button of queryAll(root, 'button, [role="button"]')) {
    if (META_AI_LABELS.has(norm(button.getAttribute('aria-label')))) return true;
    const text = norm(button.textContent);
    if (text.length <= 40 && META_AI_LABELS.has(text)) return true;
  }
  return false;
}

/* -------------------------------- Instagram -------------------------------- */

const IG_SINGLE = /\/(p|reel|reels|stories)\//;

export function instagramModule(ctx: PageContext): void {
  const warned = new Set<string>();
  let overlay: OverlayHandle | null = null;
  const voice = new VoiceSampler(ctx, { every: 3, minDurationSec: 45, requireSound: true, delayMs: 5000 });

  const warn = (path: string, video: HTMLVideoElement | null, message: string) => {
    if (warned.has(path) || location.pathname !== path) return;
    const surface = (video?.parentElement ?? document.querySelector('main article') ?? document.querySelector('main')) as HTMLElement | null;
    if (!surface) return;
    warned.add(path);
    ctx.tally(1, 'post');
    overlay?.close();
    overlay = showOverlay(surface, message, [
      { label: 'Home', primary: true, run: () => void (location.href = 'https://www.instagram.com/') },
      { label: 'Explore', run: () => void (location.href = 'https://www.instagram.com/explore/') },
    ]);
  };

  const considerVoice = (video: HTMLVideoElement, holder: Element | null, path: string) => {
    if (!voice.enabled) return;
    const key = video.currentSrc || video.src || path;
    voice.consider(
      video,
      key,
      () => video.isConnected && !video.paused && location.pathname === path,
      () => {
        if (holder && !IG_SINGLE.test(path)) {
          if (ctx.hider.hide(holder, 'classifier', 'post')) video.pause();
        } else {
          warn(path, video, "This video's audio was flagged as AI-generated.");
        }
      },
    );
  };

  ctx.scanner.add(() => {
    const path = location.pathname;
    if (IG_SINGLE.test(path)) {
      if (warned.has(path)) return;
      const main = document.querySelector('main') ?? document.body;
      const video = main.querySelector('video');
      if (hasMetaAiLabel(main)) {
        warn(path, video, 'Instagram labels this post as AI content.');
        return;
      }
      const tag = findAiHashtag(rawText(main));
      if (tag) {
        warn(path, video, `This post is tagged #${tag}.`);
        return;
      }
      if (video) considerVoice(video, null, path);
      return;
    }

    ctx.filter({
      items: 'article',
      kind: 'post',
      key: (post) => post.querySelector('a[href*="/p/"], a[href*="/reel/"]')?.getAttribute('href') ?? '',
      decide: (post, text): HideReason | null | undefined => {
        const verdict = ctx.judge(text);
        if (verdict) return verdict;
        if (findAiHashtag(text)) return 'hashtag';
        if (hasMetaAiLabel(post)) {
          // Do not pull a post out from under the reader; it is judged again once it scrolls away.
          return belowViewport(post) ? 'label' : undefined;
        }
        return null;
      },
    });
    for (const video of queryAll<HTMLVideoElement>(document, 'article video')) {
      if (!video.paused) considerVoice(video, video.closest('article'), path);
    }
  });

  ctx.scanner.onNavigate(() => {
    overlay?.close();
    overlay = null;
  });
  ctx.onCleanup(() => overlay?.close());
}

/* --------------------------------- Facebook -------------------------------- */

const FB_MESSAGE = '[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]';
const FB_ENGAGEMENT = '[data-ad-rendering-role="like_button"], [aria-label="Like"][role="button"]';
const FB_POST_MENU = /actions for this post/i;
const FB_NOISE = new Set(['timeline photos', 'see more', 'see less', 'facebook']);

/** Feed post containers. Facebook has no stable post element, so two anchors are combined. */
function facebookPosts(): HTMLElement[] {
  const roots = new Set<HTMLElement>(queryAll(document, 'div[aria-posinset]'));
  for (const button of queryAll(document, '[aria-label][role="button"]')) {
    if (!FB_POST_MENU.test(button.getAttribute('aria-label') ?? '')) continue;
    if (button.closest('div[aria-posinset]')) continue;
    let node: HTMLElement | null = button.parentElement;
    for (let depth = 0; node && depth < 14; depth++, node = node.parentElement) {
      if (node.querySelector(FB_MESSAGE) && node.querySelector(FB_ENGAGEMENT)) {
        roots.add(node);
        break;
      }
    }
  }
  return [...roots].filter((post) => !post.closest('div[role="dialog"]'));
}

function facebookPostText(post: Element): string {
  const parts: string[] = [];
  const message = post.querySelector(FB_MESSAGE);
  if (message) parts.push(rawText(message));
  const author = post.querySelector('[data-ad-rendering-role="profile_name"]');
  if (author) parts.push(rawText(author));
  for (const span of queryAll(post, 'span[dir="auto"]')) parts.push(rawText(span));
  return parts.join(' ');
}

function facebookBodyText(post: Element): string {
  const seen = new Set<string>();
  for (const span of queryAll(post, 'span[dir="auto"]')) {
    const text = rawText(span);
    if (!text || FB_NOISE.has(text.toLowerCase())) continue;
    if (text.length > 20 || span.closest(FB_MESSAGE)) seen.add(text);
  }
  return [...seen].join(' ');
}

export function facebookModule(ctx: PageContext): void {
  const warnedReels = new Set<string>();
  let overlay: OverlayHandle | null = null;
  const sampler = new TextSampler(ctx, { posts: facebookPosts, textOf: facebookBodyText });

  const onReel = () => location.pathname.includes('/reel');
  const onSinglePost = () => location.pathname.includes('/posts');

  ctx.scanner.add(() => {
    if (onReel()) {
      const key = location.pathname + location.search;
      if (warnedReels.has(key)) return;
      const player = document.querySelector<HTMLElement>('div[aria-label="Video player"]');
      if (!player || !hasMetaAiLabel(player)) return;
      warnedReels.add(key);
      ctx.tally(1, 'video');
      overlay?.close();
      overlay = showOverlay(player, 'Facebook labels this reel as AI content.', [
        { label: 'Home', primary: true, run: () => void (location.href = 'https://www.facebook.com/') },
      ]);
      return;
    }
    if (onSinglePost()) return;

    ctx.filter({
      items: facebookPosts,
      kind: 'post',
      text: facebookPostText,
      decide: (post, text): HideReason | null | undefined => {
        let reason: HideReason | null = ctx.judge(text);
        if (!reason && findAiHashtag(text)) reason = 'hashtag';
        if (!reason && hasMetaAiLabel(post)) reason = 'label';
        if (!reason) return null;
        // Only posts the reader has not reached yet, so the feed does not jump.
        return belowViewport(post) ? reason : undefined;
      },
    });
    sampler.scan();
  });

  ctx.scanner.onNavigate(() => {
    overlay?.close();
    overlay = null;
  });
  ctx.onCleanup(() => overlay?.close());
}

/* ---------------------------------- Threads --------------------------------- */

export function threadsModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    ctx.filter({
      items: '[data-pressable-container="true"][data-interactive-id]',
      kind: 'post',
      key: (post) => post.getAttribute('data-interactive-id') ?? '',
      decide: (post, text) => ctx.judge(text) ?? (hasMetaAiLabel(post) ? 'label' : null),
    });
  });
}
