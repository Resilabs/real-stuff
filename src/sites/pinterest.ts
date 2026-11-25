import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';
import { showOverlay, type OverlayHandle } from '../engine/overlay';

/**
 * Pinterest. Pins that mention AI are hidden from grids. On a pin's own page,
 * when Pinterest itself labels the image as AI modified or generated, the
 * image is blurred behind a notice with a "Show" button.
 */

const PIN = '[data-test-id="pin"]';
const CLOSEUP = '[data-test-id="closeup-visual-container"]';
const PLATFORM_LABEL = '[data-test-id="ai-generated-label"]';
const BLUR_ATTR = 'data-aif-blur';
const BLUR_STYLE_ID = 'aif-pinterest-blur';

function pinText(pin: Element): string {
  const labels = queryAll(pin, 'a[aria-label]').map((a) => a.getAttribute('aria-label') ?? '');
  return `${labels.join(' \n ')} \n ${rawText(pin)}`;
}

function currentPinId(): string {
  const m = /^\/pin\/([^/]+)/.exec(location.pathname);
  return m && m[1] ? m[1] : '';
}

export function pinterestModule(ctx: PageContext): void {
  const handled = new Set<string>();
  let overlay: OverlayHandle | null = null;
  let blurred: HTMLElement | null = null;

  const unblur = () => {
    blurred?.removeAttribute(BLUR_ATTR);
    blurred = null;
  };
  const reset = () => {
    overlay?.close();
    overlay = null;
    unblur();
  };

  const ensureBlurStyle = () => {
    if (document.getElementById(BLUR_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = BLUR_STYLE_ID;
    style.textContent = `[${BLUR_ATTR}] img, [${BLUR_ATTR}] video { filter: blur(28px) !important; }`;
    (document.head ?? document.documentElement).append(style);
  };

  ctx.scanner.add(() => {
    ctx.filter({
      items: PIN,
      kind: 'image',
      text: pinText,
      key: (pin) => pin.querySelector('a[href*="/pin/"]')?.getAttribute('href') ?? '',
      decide: (_pin, text) => ctx.judge(text),
    });

    const id = currentPinId();
    if (!id || handled.has(id)) return;
    for (const container of queryAll(document, CLOSEUP)) {
      if (!container.querySelector(PLATFORM_LABEL)) continue;
      handled.add(id);
      ensureBlurStyle();
      container.setAttribute(BLUR_ATTR, '');
      blurred = container;
      ctx.tally(1, 'image');
      overlay = showOverlay(container, 'Pinterest labels this image as AI modified.', [
        { label: 'Show', primary: true, run: unblur },
        { label: 'Back', run: () => history.back() },
      ]);
      break;
    }
  });

  ctx.scanner.onNavigate(reset);
  ctx.onCleanup(() => {
    reset();
    document.getElementById(BLUR_STYLE_ID)?.remove();
    document.querySelectorAll(`[${BLUR_ATTR}]`).forEach((n) => n.removeAttribute(BLUR_ATTR));
  });
}
