import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';

/**
 * Reddit. Hides posts that mention AI in feeds and search results. Comment
 * pages are left alone: you opened that thread on purpose. The "Answers"
 * panels are handled by cosmetic rules.
 */

const FEED_POSTS = 'shreddit-post, article[aria-label], article[class*="w-full"], [data-testid="post-container"]';
const SEARCH_POSTS = 'search-telemetry-tracker, div[data-testid="search-post"]';
/** Compact post links in sidebars ("popular in this community" and similar). */
const SIDE_POSTS = 'div.mx-md';

const onThread = () => location.pathname.includes('/comments/');
const onSearch = () => location.pathname.includes('/search');

/** A post is usually wrapped in an <article>; hide the wrapper so no gap is left behind. */
function outermost(post: Element): Element {
  return post.closest('article') ?? post;
}

/** Search results come as tracker elements; only the ones that wrap a post count. */
function isPost(node: Element): boolean {
  if (node.localName !== 'search-telemetry-tracker') return true;
  return node.getAttribute('data-testid') === 'search-sdui-post' || node.querySelector('[data-id="search-media-post-unit"]') !== null;
}

function postText(wrapper: Element): string {
  const label = wrapper.getAttribute('aria-label') ?? '';
  const inner = wrapper.matches('shreddit-post') ? wrapper : wrapper.querySelector('shreddit-post');
  const title = inner?.getAttribute('post-title') ?? '';
  return `${label} \n ${title} \n ${rawText(wrapper)}`;
}

export function redditModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    if (onThread()) return;
    const selector = onSearch() ? `${SEARCH_POSTS}, ${FEED_POSTS}` : FEED_POSTS;
    ctx.filter({
      // Nested matches (a shreddit-post inside its article) are judged once, at the outer element.
      items: () => {
        const seen = new Set<Element>();
        for (const node of queryAll(document, selector)) {
          if (isPost(node)) seen.add(outermost(node));
        }
        return [...seen];
      },
      kind: 'post',
      text: postText,
      key: (post) => post.querySelector('a[href*="/comments/"]')?.getAttribute('href') ?? '',
      decide: (_post, text) => ctx.judge(text),
      // Pro: the body of a text post, when the feed shows it.
      ...(onSearch() ? {} : { review: (post: Element) => rawText(post.querySelector('[slot="text-body"]')) }),
    });
    if (!onSearch()) {
      ctx.filter({
        items: SIDE_POSTS,
        kind: 'post',
        decide: (_post, text) => ctx.judge(text),
      });
    }
  });
}
