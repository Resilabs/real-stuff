/** Small DOM helpers shared by the engine and the site modules. */

export const PREFIX = 'aif';
export const HIDDEN_ATTR = 'data-aif-hidden';
export const UI_ATTR = 'data-aif-ui';

/** Visible-ish text of an element, collapsed to single spaces. */
export function textOf(el: Element | null | undefined): string {
  if (!el) return '';
  const raw = (el as HTMLElement).innerText ?? el.textContent ?? '';
  return raw.replace(/\s+/g, ' ').trim();
}

/** Like textOf but never forces layout; good enough for hidden or detached nodes. */
export function rawText(el: Element | null | undefined): string {
  return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
}

export function queryAll<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  try {
    return Array.from(root.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

export function closest<T extends Element = HTMLElement>(el: Element, selector: string): T | null {
  try {
    return el.closest<T>(selector);
  } catch {
    return null;
  }
}

/** Climb `levels` parents, stopping at <body>. */
export function ancestor(el: Element, levels: number): Element {
  let cur: Element = el;
  for (let i = 0; i < levels; i++) {
    const p = cur.parentElement;
    if (!p || p === document.body || p === document.documentElement) break;
    cur = p;
  }
  return cur;
}

export function isOurUi(el: Element): boolean {
  return el.closest(`[${UI_ATTR}]`) !== null;
}

/** Run once the document has a <body>. Content scripts start at document_start. */
export function whenBodyReady(fn: () => void): void {
  if (document.body) {
    fn();
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.body) {
      observer.disconnect();
      fn();
    }
  });
  observer.observe(document.documentElement, { childList: true });
}

/** Cheap, stable-enough fingerprint of an element's content, used to notice recycled list rows. */
export function fingerprint(text: string, extra = ''): string {
  let h = 5381;
  const s = text.length > 600 ? text.slice(0, 600) : text;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${h}:${extra}`;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) node.append(child);
  return node;
}

export function belowViewport(element: Element): boolean {
  return element.getBoundingClientRect().top > window.innerHeight;
}

/** Like queryAll, but also searches inside open shadow roots (web-component UIs). */
export function deepQueryAll<T extends Element = HTMLElement>(root: ParentNode, selector: string, limit = 4000): T[] {
  const found: T[] = [];
  const visit = (scope: ParentNode, budget: { left: number }) => {
    found.push(...queryAll<T>(scope, selector));
    for (const node of queryAll<HTMLElement>(scope, '*')) {
      if (budget.left-- <= 0) return;
      if (node.shadowRoot) visit(node.shadowRoot, budget);
    }
  };
  visit(root, { left: limit });
  return found;
}
