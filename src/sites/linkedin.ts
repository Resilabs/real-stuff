import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';

/**
 * LinkedIn. Feed posts that mention AI are hidden. Off unless switched on in
 * settings. With Pro, long posts that got through can be sent to the classifier.
 */

const POST_NEW = 'div[role="listitem"]';
const POST_LEGACY = 'div.full-height[data-view-name="feed-full-update"]';
const BODY = 'span[data-testid="expandable-text-box"], span[dir="ltr"]';

/** Feed posts, preferring the outer list item when both markups match the same post. */
function posts(): HTMLElement[] {
  const items = queryAll(document, POST_NEW).filter((item) => !item.parentElement?.closest(POST_NEW));
  const legacy = queryAll(document, POST_LEGACY).filter((post) => !post.closest(POST_NEW));
  return [...items, ...legacy];
}

/** The words of the post itself, without the author's name, buttons and counters. */
function bodyText(post: Element): string {
  return queryAll(post, BODY)
    .filter((span) => !span.parentElement?.closest(BODY))
    .map((span) => rawText(span))
    .join(' ');
}

export function linkedinModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    ctx.filter({
      items: posts,
      kind: 'post',
      key: (post) => post.getAttribute('data-id') ?? post.getAttribute('data-urn') ?? '',
      decide: (_post, text) => ctx.judge(text),
      review: bodyText,
    });
  });
}
