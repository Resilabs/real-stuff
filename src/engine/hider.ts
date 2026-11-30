import { HIDDEN_ATTR, UI_ATTR } from './dom';

export type HideReason =
  | 'keyword'
  | 'custom-keyword'
  | 'label'
  | 'hashtag'
  | 'channel'
  | 'artist'
  | 'image-host'
  | 'rule'
  | 'classifier'
  | 'comment-signal';

/** What kind of thing was hidden. Feeds the "By content type" statistics. */
export type ContentKind =
  | 'ai-answer'
  | 'ai-feature'
  | 'video'
  | 'post'
  | 'result'
  | 'image'
  | 'track'
  | 'email'
  | 'item';

const STYLE_ID = 'rs-hide-style';

const BASE_CSS = `[${HIDDEN_ATTR}] { display: none !important; }`;

export function ensureStyle(id: string, css: string): HTMLStyleElement {
  let style = document.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    style.setAttribute(UI_ATTR, 'style');
    (document.head ?? document.documentElement).appendChild(style);
  }
  if (style.textContent !== css) style.textContent = css;
  return style;
}

export function removeStyle(id: string): void {
  document.getElementById(id)?.remove();
}

/**
 * Elements whose hiding has already been reported during this page's life.
 * It outlives a Hider, so switching filtering off and on again does not add
 * the same items to the statistics twice.
 */
const reported = new WeakSet<Element>();

/**
 * Hides elements by tagging them with an attribute that a single stylesheet
 * rule targets. Nothing is removed from the page, so everything can be shown
 * again the moment the user switches filtering off.
 */
export class Hider {
  private hidden = new Set<Element>();
  private counted = new WeakSet<Element>();
  /** Elements inside shadow trees, which the page-level stylesheet cannot reach: [value, priority] of their inline display. */
  private inline = new Map<HTMLElement, [string, string]>();

  /** `fresh` is false for an element that was already reported earlier in this page's life. */
  constructor(private readonly onNew: (count: number, kind: ContentKind, reason: HideReason, fresh: boolean) => void) {}

  private report(target: Element, kind: ContentKind, reason: HideReason): void {
    this.counted.add(target);
    const fresh = !reported.has(target);
    reported.add(target);
    this.onNew(1, kind, reason, fresh);
  }

  install(): void {
    ensureStyle(STYLE_ID, BASE_CSS);
  }

  /** Returns true when the element was not hidden before. */
  hide(target: Element, reason: HideReason, kind: ContentKind): boolean {
    if (target.getAttribute(HIDDEN_ATTR) === reason) {
      this.hidden.add(target);
      return false;
    }
    const already = target.hasAttribute(HIDDEN_ATTR);
    target.setAttribute(HIDDEN_ATTR, reason);
    this.hidden.add(target);
    this.hideInShadowTree(target);
    if (already) return false;
    if (!this.counted.has(target)) this.report(target, kind, reason);
    return true;
  }

  /** Count an element that a stylesheet rule hides for us. Returns true when it is new. */
  note(target: Element, kind: ContentKind, reason: HideReason = 'rule'): boolean {
    if (this.counted.has(target)) return false;
    this.report(target, kind, reason);
    return true;
  }

  private hideInShadowTree(target: Element): void {
    if (typeof ShadowRoot === 'undefined' || !(target.getRootNode() instanceof ShadowRoot)) return;
    const node = target as HTMLElement;
    if (!node.style) return;
    if (!this.inline.has(node)) {
      this.inline.set(node, [node.style.getPropertyValue('display'), node.style.getPropertyPriority('display')]);
    }
    node.style.setProperty('display', 'none', 'important');
  }

  private restoreInline(target: Element): void {
    const saved = this.inline.get(target as HTMLElement);
    if (!saved) return;
    this.inline.delete(target as HTMLElement);
    const style = (target as HTMLElement).style;
    if (saved[0]) style.setProperty('display', saved[0], saved[1]);
    else style.removeProperty('display');
  }

  reveal(target: Element): void {
    target.removeAttribute(HIDDEN_ATTR);
    this.restoreInline(target);
    this.hidden.delete(target);
  }

  /** Let a recycled list row be counted again once its content has changed. */
  forget(target: Element): void {
    this.reveal(target);
    this.counted.delete(target);
    reported.delete(target);
  }

  /** Hidden elements that are still part of the page. */
  connectedCount(): number {
    let n = 0;
    for (const node of this.hidden) if (node.isConnected) n++;
    return n;
  }

  isHidden(target: Element): boolean {
    return target.hasAttribute(HIDDEN_ATTR);
  }

  revealAll(): void {
    for (const node of this.hidden) {
      node.removeAttribute(HIDDEN_ATTR);
      this.restoreInline(node);
    }
    this.hidden.clear();
    // Anything tagged by an earlier instance of the script (extension reload).
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach((n) => n.removeAttribute(HIDDEN_ATTR));
    this.counted = new WeakSet<Element>();
  }

  uninstall(): void {
    this.revealAll();
    removeStyle(STYLE_ID);
  }
}
