import type { PageContext } from '../engine/context';
import { queryAll, rawText } from '../engine/dom';

/**
 * Gmail and Google Workspace (paid tier in the reference product).
 *
 * Gemini entry points are mostly hidden by cosmetic rules. This module covers
 * what needs logic: promotional mail that mentions AI, menu entries that can
 * only be recognised by their label, and promo dialogs.
 */

/* ---------------------------------- Gmail ---------------------------------- */

/**
 * Tab panels of the Promotions and Social inbox categories. Mail in Primary is
 * never touched. These ids are Gmail's own and may change; see docs/OPEN_QUESTIONS.md.
 */
const GMAIL_CATEGORY_PANELS = 'div[id=":1q"][role="tabpanel"], div[id=":1r"][role="tabpanel"]';

function visiblePanels(): HTMLElement[] {
  return queryAll(document, GMAIL_CATEGORY_PANELS).filter((panel) => panel.style.display !== 'none');
}

export function gmailModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    ctx.filter({
      items: () => visiblePanels().flatMap((panel) => queryAll(panel, 'tr[role="row"]').filter((row) => !row.closest('div[role="dialog"]'))),
      kind: 'email',
      decide: (_row, text) => ctx.judge(text),
    });

    // "Summarise this email" cards: the button and the card that carries it.
    for (const button of queryAll(document, '[role="button"][data-card-id*="kopisummary"]')) {
      const card = button.parentElement;
      const target = card && (card.getAttribute('data-card-id') ?? '').includes('kopisummary') ? card : button;
      ctx.hider.hide(target, 'rule', 'ai-feature');
    }
    // Gemini promo row in the account menu.
    for (const marker of queryAll(document, '#og-am-uaic, [data-id="og-am-uaic"]')) {
      ctx.hider.hide(marker.closest('[role="menuitem"]') ?? marker, 'rule', 'ai-feature');
    }
  });
}

/* ------------------------- Docs, Drive, Workspace site ------------------------ */

/** Menu entries in Docs, Slides and Vids that start a generative feature, by visible label. */
const AI_MENU_ENTRIES = [
  /^beautify as image\b/i,
  /^help me (?:visualize|write|create|organize)\b/i,
  /^create a slide\b/i,
  /^generate an? (?:avatar|ai video clip|voiceover|image)\b/i,
];

const DRIVE_AI_ENTRIES = ['Ask Gemini', 'Create an audio overview'];

const GETTING_STARTED_VIEWS = [
  'getting-started-dialog-videogen',
  'getting-started-dialog-avatars',
  'getting-started-dialog-import-slides',
  'getting-started-dialog-import-docs',
];

export function workspaceModule(ctx: PageContext): void {
  const host = location.hostname;
  const onDrive = host === 'drive.google.com' || host.endsWith('.drive.google.com');
  const onDocs = host === 'docs.google.com' || host.endsWith('.docs.google.com');
  const onWorkspaceSite = host === 'workspace.google.com' || host.endsWith('.workspace.google.com');

  ctx.scanner.add(() => {
    if (onWorkspaceSite) {
      for (const banner of queryAll(document, '[class*="TemplatePromoBanner_gemini"]')) {
        ctx.hider.hide(banner.closest('dialog, [role="dialog"]') ?? banner, 'rule', 'ai-feature');
      }
    }

    if (onDocs || onDrive) {
      for (const view of GETTING_STARTED_VIEWS) {
        for (const button of queryAll(document, `button[data-view-id="${view}"]`)) {
          ctx.hider.hide(button.closest('li') ?? button, 'rule', 'ai-feature');
        }
      }
      for (const item of queryAll(document, '.goog-menuitem')) {
        const label = item.querySelector('span[aria-label]')?.getAttribute('aria-label') ?? '';
        if (!label || !AI_MENU_ENTRIES.some((pattern) => pattern.test(label))) continue;
        ctx.hider.hide(item, 'rule', 'ai-feature');
        const next = item.nextElementSibling;
        if (next && next.classList.contains('goog-menuseparator')) ctx.hider.hide(next, 'rule', 'ai-feature');
      }
    }

    if (onDrive) {
      for (const item of queryAll(document, 'li')) {
        if (item.childElementCount > 6) continue;
        const text = rawText(item);
        if (text.length <= 60 && DRIVE_AI_ENTRIES.some((label) => text.includes(label))) {
          ctx.hider.hide(item, 'rule', 'ai-feature');
        }
      }
    }
  });
}
