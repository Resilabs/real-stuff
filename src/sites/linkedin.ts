import { TextSampler } from '../classify/text';
import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';

/**
 * LinkedIn (a paid-tier site in the reference product). Feed posts that
 * mention AI are hidden, and long posts can additionally be sent to the text
 * classifier when one is configured.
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

function bodyText(post: Element): string {
  const parts = queryAll(post, BODY)
    .filter((span) => !span.parentElement?.closest(BODY))
    .map((span) => rawText(span));
  return parts.join(' ');
}

export function linkedinModule(ctx: PageContext): void {
  const sampler = new TextSampler(ctx, { posts, textOf: bodyText });
  ctx.scanner.add(() => {
    ctx.filter({
      items: posts,
      kind: 'post',
      key: (post) => post.getAttribute('data-id') ?? post.getAttribute('data-urn') ?? '',
      decide: (_post, text) => ctx.judge(text),
    });
    sampler.scan();
  });
}
