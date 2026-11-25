import { UI_ATTR, el } from './dom';

/**
 * In-page UI: a warning card laid over a media player, and a placeholder bar
 * that stands in for a hidden post. Both render inside a closed shadow root so
 * page styles cannot reach them and they cannot leak styles into the page.
 */

const BRAND = 'Real Stuff';

const SHEET = `
:host { all: initial; }
.card {
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #f4f4f5; background: rgba(24, 24, 27, 0.96);
  border: 1px solid #3f3f46; border-radius: 14px; padding: 16px 18px;
  min-width: 260px; max-width: 420px; box-sizing: border-box;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
}
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.brand { font-weight: 600; font-size: 13px; letter-spacing: 0.02em; color: #a1a1aa; }
.msg { margin: 0 0 14px; font-size: 15px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
button {
  font: inherit; cursor: pointer; border-radius: 999px; padding: 7px 14px;
  border: 1px solid #52525b; background: #27272a; color: #f4f4f5;
}
button:hover { background: #3f3f46; }
button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
button.primary { background: #f4f4f5; color: #18181b; border-color: #f4f4f5; }
button.primary:hover { background: #e4e4e7; }
button.x { padding: 2px 9px; border-radius: 8px; line-height: 1.4; }
.bar {
  font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 14px; margin: 8px 0; border-radius: 10px;
  color: #3f3f46; background: #f4f4f5; border: 1px dashed #a1a1aa;
}
@media (prefers-color-scheme: dark) {
  .bar { color: #d4d4d8; background: #27272a; border-color: #52525b; }
}
.bar button { background: transparent; color: inherit; border-color: currentColor; padding: 4px 12px; }
`;

/** Closed shadow roots keep page scripts out; this map lets our own code find them again. */
const roots = new WeakMap<Element, ShadowRoot>();

/** The shadow root of one of our bars or cards (or of the list item wrapped around a bar). */
export function uiRootOf(element: Element): ShadowRoot | undefined {
  return roots.get(element) ?? (element.firstElementChild ? roots.get(element.firstElementChild) : undefined);
}

function shadowHost(tag: string, style: string): { host: HTMLElement; root: ShadowRoot } {
  const host = el('div', { [UI_ATTR]: tag, style });
  const root = host.attachShadow({ mode: 'closed' });
  roots.set(host, root);
  root.append(el('style', {}, [SHEET]));
  return { host, root };
}

export interface OverlayAction {
  label: string;
  primary?: boolean;
  /** Return false to keep the overlay open. */
  run: () => void | boolean;
}

export interface OverlayHandle {
  close(): void;
  readonly open: boolean;
}

/**
 * Show a warning card centred over `container` (typically the video player).
 * The container is given `position: relative` if it has no positioning.
 */
export function showOverlay(container: HTMLElement, message: string, actions: OverlayAction[]): OverlayHandle {
  container.querySelectorAll(`:scope > [${UI_ATTR}="overlay"]`).forEach((n) => n.remove());
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

  const { host, root } = shadowHost(
    'overlay',
    'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483000;pointer-events:auto;',
  );
  let open = true;
  const close = () => {
    open = false;
    host.remove();
  };

  const closeButton = el('button', { class: 'x', type: 'button', 'aria-label': 'Dismiss warning' }, ['×']);
  closeButton.addEventListener('click', close);
  const row = el('div', { class: 'row' });
  for (const action of actions) {
    const button = el('button', { type: 'button', class: action.primary ? 'primary' : '' }, [action.label]);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (action.run() !== false) close();
    });
    row.append(button);
  }
  const card = el('div', { class: 'card', role: 'dialog', 'aria-label': `${BRAND} warning` }, [
    el('div', { class: 'head' }, [el('span', { class: 'brand' }, [BRAND]), closeButton]),
    el('p', { class: 'msg' }, [message]),
    row,
  ]);
  // Keep clicks and keys from reaching the player underneath.
  for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'keydown', 'keyup', 'pointerdown']) {
    card.addEventListener(type, (event) => event.stopPropagation());
  }
  root.append(card);
  container.append(host);
  return {
    close,
    get open() {
      return open;
    },
  };
}

/**
 * Collapse `target` and put a slim bar in its place with a button to bring it
 * back. Returns a function that restores the original without the bar.
 */
export function showPlaceholder(target: HTMLElement, label: string, onReveal?: () => void): () => void {
  const previous = target.style.display;
  const { host, root } = shadowHost('placeholder', 'display:block;');
  const restore = () => {
    target.style.display = previous;
    host.remove();
  };
  const button = el('button', { type: 'button' }, ['Show']);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    restore();
    onReveal?.();
  });
  root.append(el('div', { class: 'bar', role: 'note' }, [el('span', {}, [label]), button]));
  target.before(host);
  target.style.display = 'none';
  return restore;
}

/**
 * Put a slim bar in front of an element that the hider has hidden, with a
 * button that brings it back. Used where a wrong guess should be easy to undo.
 * Returns the bar so the caller can remove it.
 */
export function showHiddenBar(target: Element, label: string, onReveal: () => void): HTMLElement {
  const { host, root } = shadowHost('placeholder', 'display:block;');
  // A list item can only be preceded by another list item.
  const outer = target.tagName === 'LI' ? el('li', { [UI_ATTR]: 'placeholder', style: 'list-style:none;' }, [host]) : host;
  const button = el('button', { type: 'button' }, ['Show']);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    outer.remove();
    onReveal();
  });
  root.append(el('div', { class: 'bar', role: 'note' }, [el('span', {}, [label]), button]));
  target.before(outer);
  return outer;
}

export function removeAllUi(): void {
  document.querySelectorAll(`[${UI_ATTR}="overlay"], [${UI_ATTR}="placeholder"]`).forEach((n) => n.remove());
}
