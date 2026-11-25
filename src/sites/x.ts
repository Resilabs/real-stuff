import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';

/**
 * X (Twitter). Hides posts whose text mentions AI and posts that share Grok
 * conversations. Grok buttons and panels are handled by cosmetic rules.
 *
 * On a post's own page the main post is never hidden: you opened it on
 * purpose. Replies there are only hidden for Grok links, not for keywords.
 */

const POST = '[data-testid="tweet"]';
const POST_TEXT = '[data-testid="tweetText"]';

const onStatusPage = () => location.pathname.includes('/status/');

const postText = (post: Element): string =>
  queryAll(post, POST_TEXT)
    .map((node) => rawText(node))
    .join(' \n ');

/** Links into Grok, ignoring the "edit image with Grok" shortcuts X adds to every image. */
function sharesGrok(post: Element): boolean {
  const links = queryAll<HTMLAnchorElement>(post, 'a[href*="grok.com"]');
  if (links.length === 0) return false;
  return !links.some((link) => /[?&]action=img(?:_edit)?\b/.test(link.getAttribute('href') ?? ''));
}

export function xModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    const status = onStatusPage();
    const mainPost = status ? document.querySelector('article') : null;
    ctx.filter({
      items: POST,
      kind: 'post',
      text: postText,
      key: (post) => post.querySelector('a[href*="/status/"]')?.getAttribute('href') ?? '',
      decide: (post, text) => {
        if (mainPost && (post === mainPost || mainPost.contains(post))) return null;
        if (!status) {
          const verdict = ctx.judge(text);
          if (verdict) return verdict;
        }
        return sharesGrok(post) ? 'rule' : null;
      },
      // Pro: long posts in feeds only. A post you opened is yours to read.
      ...(status ? {} : { review: postText }),
    });
  });
}
