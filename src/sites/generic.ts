import type { PageContext } from '../engine/context';
import { fingerprint, isOurUi, queryAll } from '../engine/dom';
import type { HideReason } from '../engine/hider';
import { showHiddenBar } from '../engine/overlay';

/**
 * Fallback for every site without a dedicated module.
 *
 * It looks for repeated, list-like blocks (feed entries, cards, table rows),
 * and hides the ones whose text mentions AI, leaving a bar with a Show button
 * in their place. Single large blocks are left alone so an article you opened
 * on purpose is never blanked out.
 */

const TOKENS = ['post', 'article', 'story', 'entry', 'item', 'thread', 'topic'];

const CANDIDATE_SELECTOR = [
  'article',
  '[itemtype*="Article"]',
  '[itemtype*="BlogPosting"]',
  ...TOKENS.flatMap((t) => [`[class*="${t}"]:not(script):not(style):not(html):not(body)`, `[id*="${t}"]:not(script):not(style)`]),
  '[data-testid*="post"]',
  '[data-testid*="article"]',
  '[data-testid*="item"]',
  '[data-cy*="post"]',
  '[data-cy*="article"]',
  '[data-feature-id*="story"]',
  '.card',
  '.tile',
  '.hentry',
  '.node',
  '.views-row',
  '.message',
  '.graf',
  'tr[id]',
  'tr.odd',
  'tr.even',
  'table tr:nth-child(n+2)',
].join(',');

const AI_WIDGET_SELECTOR = 'div[class*="ai-chat" i], div[class*="aichat" i]';

const MAX_CANDIDATES = 100;
const MAX_ITEM_HEIGHT = 0.5; // of the viewport
const MAX_WRAPPER_HEIGHT = 0.4;
const MAX_WRAPPER_WIDTH = 0.8;
const WRAPPER_CLIMB = 3;

const WRAPPER_NAME = /\b(article|story|post|item|card|entry|content-item|news-item)\b/;
const META_TEXT =
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}\b|\b\d+\s+(?:minutes?|hours?|days?|weeks?|months?)\s+ago\b|\bby\s+[a-z][a-z\s]{1,29}\b|\b\d+\s+(?:views?|reads?|comments?|shares?|likes?|points?)\b|\b\d+\s+min(?:ute)?\s+read/;
const ROW_META = /\b\d+\s+(?:points?|pts?)\b|\bby\s+\w+|\b\d+\s+(?:minutes?|hours?|days?)\s+ago\b|\b(?:comments?|discuss)\b/;

function isVisible(element: Element): boolean {
  const html = element as HTMLElement;
  return html.offsetParent !== null || html.getClientRects().length > 0;
}

/** Text a reader can actually see, plus the attributes that describe the element. */
function visibleText(element: Element): string {
  let text = '';
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent && isVisible(parent)) text += node.textContent + ' ';
  }
  for (const name of ['title', 'alt', 'aria-label']) {
    const value = element.getAttribute(name);
    if (value) text += ' ' + value;
  }
  return text.replace(/\s+/g, ' ').trim();
}

function firstClass(element: Element): string {
  return element.classList.length ? (element.classList[0] as string) : '';
}

/** Elements that repeat: same tag under the same parent, or same tag sharing a class. */
function repeated(candidates: Element[]): Set<Element> {
  const bySibling = new Map<string, Element[]>();
  const byClass = new Map<string, Element[]>();
  const parentIds = new Map<Element, number>();
  for (const element of candidates) {
    const parent = element.parentElement;
    if (parent) {
      let id = parentIds.get(parent);
      if (id === undefined) parentIds.set(parent, (id = parentIds.size));
      const key = `${id}|${element.tagName}`;
      (bySibling.get(key) ?? bySibling.set(key, []).get(key)!).push(element);
    }
    const cls = firstClass(element);
    if (cls) {
      const key = `${element.tagName}|${cls}`;
      (byClass.get(key) ?? byClass.set(key, []).get(key)!).push(element);
    }
  }
  const out = new Set<Element>();
  for (const group of [...bySibling.values(), ...byClass.values()]) {
    if (group.length >= 2) for (const element of group) out.add(element);
  }
  return out;
}

function hasItemMetadata(element: Element): boolean {
  if (element.querySelector('[class*="meta"], [class*="date"], [class*="author"], [class*="byline"], [class*="timestamp"], time')) {
    return true;
  }
  return META_TEXT.test(visibleText(element).toLowerCase());
}

function hasSimilarSiblings(element: Element): boolean {
  const significant = [...element.classList].find((c) => c.length > 3 && !/^(container|wrapper|content)$/i.test(c));
  try {
    const selector = significant ? `.${CSS.escape(significant)}` : element.tagName.toLowerCase();
    return document.querySelectorAll(selector).length >= 3;
  } catch {
    return false;
  }
}

/** Prefer hiding the whole card when the match is only its title or body. */
function wrapperOf(element: Element): Element {
  let current = element;
  for (let level = 0; level < WRAPPER_CLIMB; level++) {
    const parent = current.parentElement;
    if (!parent || parent === document.body) break;
    const rect = parent.getBoundingClientRect();
    if (rect.height > window.innerHeight * MAX_WRAPPER_HEIGHT || rect.width > window.innerWidth * MAX_WRAPPER_WIDTH) break;
    const named =
      WRAPPER_NAME.test(String(parent.getAttribute('class') ?? '').toLowerCase()) ||
      WRAPPER_NAME.test(parent.id.toLowerCase()) ||
      (parent.getAttribute('data-testid') ?? '').includes('article') ||
      (parent.getAttribute('data-cy') ?? '').includes('article');
    if ((named || hasItemMetadata(parent)) && hasSimilarSiblings(parent)) return parent;
    current = parent;
  }
  return element;
}

/** Rows that belong to an item: the byline row and spacer row of table-based feeds, or a trailing meta line. */
function companions(element: Element): Element[] {
  const out: Element[] = [];
  const next = element.nextElementSibling;
  if (!next) return out;
  const text = visibleText(next).toLowerCase();
  if (element.tagName === 'TR') {
    if (next.tagName !== 'TR') return out;
    const looksLikeSubtext =
      next.classList.contains('subtext') || next.querySelector('.subtext') !== null || ROW_META.test(text);
    if (looksLikeSubtext && !next.querySelector('a[class*="storylink"], .titleline')) {
      out.push(next);
      const spacer = next.nextElementSibling;
      if (spacer && spacer.tagName === 'TR' && visibleText(spacer).length < 5) out.push(spacer);
    }
    return out;
  }
  if (text.length < 200 && /\b\d+\s+(?:points?|likes?|shares?|comments?)\b|\bby\s+\w+|\b\d+\s+(?:minutes?|hours?|days?)\s+ago\b/.test(text)) {
    out.push(next);
  }
  return out;
}

/** The scan reads layout, so it runs less often than the shared scanner fires. */
const MIN_INTERVAL_MS = 750;

/** Elements that cannot take a bar in front of them without breaking the page's markup. */
const NO_BAR = new Set(['TR', 'TD', 'TH', 'TBODY', 'THEAD', 'OPTION', 'DT', 'DD']);

export function genericModule(ctx: PageContext): void {
  const judged = new WeakMap<Element, string>();
  /** Entries the reader chose to see again. They stay visible. */
  const revealed = new WeakSet<Element>();
  let lastRun = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  ctx.onCleanup(() => {
    if (retry) clearTimeout(retry);
  });

  ctx.scanner.add(() => {
    const now = Date.now();
    if (now - lastRun < MIN_INTERVAL_MS) {
      retry ??= setTimeout(() => {
        retry = null;
        ctx.scanner.request();
      }, MIN_INTERVAL_MS - (now - lastRun));
      return;
    }
    lastRun = now;

    // Embedded AI chat widgets.
    for (const widget of queryAll(document, AI_WIDGET_SELECTOR)) {
      if (!isOurUi(widget)) ctx.hider.hide(widget, 'rule', 'ai-feature');
    }

    const candidates: Element[] = [];
    for (const element of queryAll(document, CANDIDATE_SELECTOR)) {
      if (candidates.length >= MAX_CANDIDATES) break;
      if (isOurUi(element) || !isVisible(element)) continue;
      candidates.push(element);
    }
    if (candidates.length < 2) return;

    const listLike = repeated(candidates);
    const viewport = window.innerHeight || 800;

    for (const element of candidates) {
      if (!listLike.has(element)) continue;
      if (ctx.hider.isHidden(element) || revealed.has(element)) continue;
      // Cheap change check first; the visible-text walk below forces layout.
      const print = fingerprint(element.textContent ?? '');
      if (judged.get(element) === print) continue;
      judged.set(element, print);
      const text = visibleText(element);
      if (!text) continue;

      if (element.getBoundingClientRect().height > viewport * MAX_ITEM_HEIGHT) continue;
      const verdict: HideReason | null = ctx.judge(text);
      if (!verdict) continue;

      const target = wrapperOf(element);
      if (target.getBoundingClientRect().height > viewport * MAX_ITEM_HEIGHT) continue;
      if (revealed.has(target)) continue;
      const extras = companions(target);
      if (!ctx.hider.hide(target, verdict, 'item')) continue;
      for (const extra of extras) ctx.hider.hide(extra, verdict, 'item');
      // A keyword match is a guess about the topic, so leave a way to undo it.
      if (ctx.settings.placeholders && !NO_BAR.has(target.tagName)) {
        showHiddenBar(target, 'Hidden: mentions AI.', () => {
          revealed.add(target);
          revealed.add(element);
          ctx.hider.reveal(target);
          for (const extra of extras) ctx.hider.reveal(extra);
        });
      }
    }
  });
}
