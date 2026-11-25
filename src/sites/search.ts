import type { PageContext } from '../engine/context';
import { UI_ATTR, el, queryAll } from '../engine/dom';
import { showPlaceholder } from '../engine/overlay';
import { STORAGE_KEYS } from '../shared/settings';
import { normalizeHost } from '../shared/hosts';

/**
 * Search engines. Static AI entry points are hidden by cosmetic rules
 * (rules/core.rules). This module adds what selectors alone cannot do:
 * finding Google's AI Overview by its label, AI Mode entry points, AI answers
 * inside "People also ask", image results from known AI image hosts, and the
 * in-page switch on Google.
 */

/* --------------------------------- labels ---------------------------------- */

/** Heading text of Google's AI Overview block, by interface language. */
const OVERVIEW_LABELS = [
  'AI Overview',
  'AI Overviews',
  'Übersicht mit KI',
  'Aperçu IA',
  'Visión general creada por IA',
  'Vista creada con IA',
  'Resumen de IA',
  'Resúmenes de IA',
  'Visão geral criada por IA',
  'Visões gerais de IA',
  'Vista geral de IA',
  'AI-overzicht',
  'Przegląd od AI',
  'Огляд від ШІ',
  'Обзор от ИИ',
  'AI による概要',
  'AI 개요',
  'Ringkasan AI',
  'AI-översikt',
].map(normalizeLabel);

/** Status text shown while an overview is still being generated. */
const LOADING_LABELS = new Set(
  [
    'Searching',
    'Thinking',
    'Generating',
    'Buscando',
    'Pensando',
    'Generando',
    'Pesquisando',
    'A pesquisar',
    'Wird gesucht',
    'Sucht',
    'Denkt nach',
    'Recherche',
    'Réflexion',
    'Ricerca',
    'Zoeken',
  ].map(normalizeLabel),
);

/** Label of the AI Mode tab and buttons, by interface language. */
const AI_MODE_LABELS = [
  'AI Mode',
  'Modo IA',
  'Modo AI',
  'Modo de IA',
  'Mode IA',
  'Modalità AI',
  'Modalità IA',
  'Modalita IA',
  'KI-Modus',
  'KI Modus',
  'Modus KI',
  'AI-modus',
  'Tryb AI',
  'Режим ШІ',
  'Режим ИИ',
  'AI モード',
  'AI 모드',
  'AI-läge',
].map(normalizeLabel);

const PEOPLE_ALSO_ASK = new Set(
  [
    'People also ask',
    'Otras preguntas de los usuarios',
    'Más preguntas',
    'Autres questions',
    'Autres questions posées',
    'Ähnliche Fragen',
    'Weitere Fragen',
    'Le persone hanno chiesto anche',
    'As pessoas também perguntam',
    'Outras perguntas',
    'Mensen vragen ook',
    'Podobne pytania',
    'Люди також запитують',
  ].map(normalizeLabel),
);

function normalizeLabel(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/[\u2026.]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Is this the overview's own label? Exact text, or the label followed by a few
 * words ("AI Overview Learn more"). A search result that merely talks about
 * AI Overviews does not count.
 */
export function isOverviewLabel(text: string): boolean {
  const t = normalizeLabel(text);
  if (!t || t.length > 40) return false;
  return OVERVIEW_LABELS.some((label) => t === label || t.startsWith(label + ' '));
}

function isAiModeLabel(text: string): boolean {
  const t = normalizeLabel(text);
  if (!t || t.length > 40) return false;
  return AI_MODE_LABELS.some((label) => t === label || t.startsWith(label + ' ') || t.endsWith(' ' + label));
}

/* ---------------------------------- Google --------------------------------- */

/** Elements that can carry the overview label. Google's class and jsname values are obfuscated and change over time. */
const LABEL_NODES =
  'h1, h2, h3, [role="heading"], [aria-level="1"], [aria-level="2"], [aria-level="3"], span, [aria-live], [role="status"], div.Fzsovc, div[jsname="cUzNTd"]';

const RESULT_ROOTS =
  '#rso, #center_col, #search, #res, #rcnt, #main, #cnt, #topstuff, #taw, #bres, #botstuff, #rhs, #appbar, [role="main"], main, body';
/** Containers that hold the organic results; a block that contains one of them is far too big to be an AI answer. */
const RESULT_CONTAINERS = '#rso, #search, #res, #center_col';
const SEARCH_FORM = 'form[role="search"], form#tsf, textarea[name="q"], input[name="q"]';

/** The answer wrapper inside an expanded "People also ask" entry, and the panels that show once it is open. */
const PAA_ANSWER = 'div[jsname="NRdf4c"], div.bCOlv';
const PAA_OPEN_PANEL = 'div.lJyoBc, div[data-subtree="aimc"], div[data-subtree="mfc"], section.bzXtMb';

/** AI Mode entry points that carry no readable label. */
const AI_MODE_NODES = 'div[jscontroller="DyTeib"], div[jsname="kaAqEe"], div#EUjKDc, div.CWUHib';
/** Controls that only exist for AI conversations. */
const AI_CONTROLS = [
  'button[aria-label="New thread"]',
  'button[data-value="manage_public_links"]',
  'button[data-value="personalization"]',
  'a[data-value="gen_ai_media_watermarking"]',
  'a[data-value="personalization"]',
].join(',');
const AI_CONTROL_TEXTS = new Set(['search threads', 'new thread']);

function rendered(element: Element): boolean {
  return element.getClientRects().length > 0;
}

/** Never hide the page skeleton or anything that holds the search box. */
function safeToHide(element: Element): boolean {
  if (element === document.body || element === document.documentElement) return false;
  if (element.matches(RESULT_ROOTS)) return false;
  if (element.querySelector(SEARCH_FORM) || element.querySelector(RESULT_CONTAINERS)) return false;
  return element.querySelectorAll('a[href] h3').length <= 3;
}

/** Largest ancestor of `node` that is still a single block of the results page. */
function resultBlockOf(node: Element): Element | null {
  let current: Element = node;
  for (;;) {
    const parent = current.parentElement;
    if (!parent) return null;
    if (parent.matches(RESULT_ROOTS)) break;
    current = parent;
  }
  return current === node && current.matches('h1, h2, h3') ? null : current;
}

/** The block to hide for an overview label: Google's own markers first, then the page structure. */
function overviewContainer(label: Element): Element | null {
  const candidates = [
    label.closest('div[data-al="AI overview is ready"]'),
    label.closest('div[data-subtree="mfc"]')?.closest('div[data-sut]') ?? null,
    label.closest('div[data-tma="80"], div#eKIzJc, div[data-hveid="CAUQBQ"]'),
    label.closest('div[data-hveid]'),
    resultBlockOf(label),
  ];
  for (const candidate of candidates) {
    if (candidate && safeToHide(candidate)) return candidate;
  }
  return null;
}

function paaHeading(): Element | null {
  return (
    queryAll(document, 'h2, h3, [role="heading"]').find(
      (h) => h.childElementCount <= 2 && PEOPLE_ALSO_ASK.has(normalizeLabel(h.textContent ?? '')),
    ) ?? null
  );
}

function paaSection(): Element | null {
  const heading = paaHeading();
  if (!heading) return null;
  const section = heading.closest('div[data-hveid]') ?? heading.parentElement;
  // Never mistake the whole results column for the section.
  return section && !section.matches(RESULT_ROOTS) && !section.querySelector(RESULT_CONTAINERS) ? section : null;
}

function hasOverviewLabel(root: Element): boolean {
  return queryAll(root, LABEL_NODES).some((node) => (node.textContent ?? '').length <= 200 && isOverviewLabel(node.textContent ?? ''));
}

interface GoogleState {
  /** PAA answers the reader chose to see. */
  revealed: WeakSet<Element>;
  /** PAA answers currently replaced by a placeholder, with the function that restores each. */
  placeholders: Map<Element, () => void>;
}

function hideOverviews(ctx: PageContext, section: Element | null): void {
  for (const label of queryAll(document, LABEL_NODES)) {
    if (label.childElementCount > 3) continue;
    const text = label.textContent ?? '';
    if (text.length > 200) continue;
    const loading =
      LOADING_LABELS.has(normalizeLabel(text)) && label.closest('[aria-live], [role="status"]') !== null && label.closest('div[data-subtree="mfc"], div[data-al]') !== null;
    if (!loading && !isOverviewLabel(text)) continue;
    if (section && section.contains(label)) continue; // handled with a placeholder, see hidePaaAnswers
    if (label.closest(`[${UI_ATTR}]`)) continue;
    const block = overviewContainer(label);
    if (block) ctx.hider.hide(block, 'label', 'ai-answer');
  }

  // Compact "AI Overview" entries in menus and expanders.
  for (const slot of queryAll(document, 'div[jsslot]')) {
    const text = slot.textContent ?? '';
    if (text.length >= 500 || !OVERVIEW_LABELS.some((label) => normalizeLabel(text).includes(label))) continue;
    if (queryAll(slot, 'div[jsslot]').some((inner) => OVERVIEW_LABELS.some((label) => normalizeLabel(inner.textContent ?? '').includes(label)))) continue;
    if (safeToHide(slot)) ctx.hider.hide(slot, 'label', 'ai-answer');
  }
}

/**
 * AI answers inside "People also ask". These get a placeholder with a Show
 * button instead of vanishing, because the reader has just asked to open that
 * question and an empty panel would look broken.
 */
function hidePaaAnswers(ctx: PageContext, section: Element | null, state: GoogleState): void {
  if (!section) return;
  for (const answer of queryAll(section, PAA_ANSWER)) {
    if (answer.parentElement?.closest(PAA_ANSWER)) continue;
    if (state.revealed.has(answer) || state.placeholders.has(answer)) continue;
    if (!rendered(answer)) continue;
    const open = queryAll(answer, PAA_OPEN_PANEL).some((panel) => rendered(panel) && panel.getBoundingClientRect().height >= 40);
    if (!open || !hasOverviewLabel(answer)) continue;
    const restore = showPlaceholder(answer, 'AI answer hidden.', () => {
      state.placeholders.delete(answer);
      state.revealed.add(answer);
    });
    state.placeholders.set(answer, restore);
    ctx.tally(1, 'ai-answer');
  }
}

function hideAiMode(ctx: PageContext): void {
  const hide = (node: Element) => {
    if (!node.closest(`[${UI_ATTR}]`) && safeToHide(node)) ctx.hider.hide(node, 'rule', 'ai-feature');
  };
  // udm=50 is the AI Mode vertical.
  for (const link of queryAll<HTMLAnchorElement>(document, 'a[href*="udm=50"]')) {
    hide(link.closest('[role="listitem"], li') ?? link);
  }
  for (const control of queryAll(document, 'button[jscontroller], div[role="listitem"], [role="tab"]')) {
    if (isAiModeLabel(control.textContent ?? '')) hide(control);
  }
  for (const node of queryAll(document, AI_MODE_NODES)) hide(node);
  for (const control of queryAll(document, AI_CONTROLS)) hide(control);
  for (const button of queryAll(document, 'button')) {
    if ((button.textContent ?? '').length > 80) continue;
    const labelled = [button, ...queryAll(button, '*')].some((node) => AI_CONTROL_TEXTS.has((node.textContent ?? '').trim().toLowerCase()));
    if (labelled) hide(button);
  }
  // Promotional links to Google's AI site.
  for (const link of queryAll(document, 'a[href*="//ai.google/"]')) {
    const holder = link.closest('div');
    if (holder) hide(holder);
  }
}

function parseMaybeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    // Unwrap redirect and viewer links to the page the image comes from.
    if (/(^|\.)google\.[a-z.]+$/.test(url.hostname) || /(^|\.)bing\.com$/.test(url.hostname) || url.hostname === location.hostname) {
      for (const name of ['imgrefurl', 'imgurl', 'mediaurl', 'q', 'url', 'u']) {
        const inner = url.searchParams.get(name);
        if (inner && /^https?:\/\//i.test(inner)) return inner;
      }
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

/** Hide image tiles whose source page is on the AI image host list. */
function filterImageTiles(
  ctx: PageContext,
  tiles: Element[],
  urlsOf: (tile: Element) => (string | null)[],
  targetOf: (tile: Element) => Element = (tile) => tile,
): void {
  for (const tile of tiles) {
    const target = targetOf(tile);
    if (ctx.hider.isHidden(target)) continue;
    // While a lookup is pending the tile is simply looked at again on the next scan.
    if (urlsOf(tile).some((url) => url !== null && ctx.check('image-url', url) === true)) {
      ctx.hider.hide(target, 'image-host', 'image');
    }
  }
}

function googleImageUrls(tile: Element): (string | null)[] {
  const urls: (string | null)[] = [];
  for (const name of ['data-lpage', 'data-url', 'data-rurl']) urls.push(parseMaybeUrl(tile.getAttribute(name)));
  for (const node of queryAll(tile, 'a[href], [data-lpage], [data-url], [data-rurl]')) {
    urls.push(parseMaybeUrl(node.getAttribute('href')));
    for (const name of ['data-lpage', 'data-url', 'data-rurl']) urls.push(parseMaybeUrl(node.getAttribute(name)));
  }
  return urls;
}

function onGoogleImagesGrid(): boolean {
  const params = new URLSearchParams(location.search);
  return params.get('udm') === '2' || params.get('tbm') === 'isch';
}

export function googleModule(ctx: PageContext): void {
  const state: GoogleState = { revealed: new WeakSet(), placeholders: new Map() };
  ctx.scanner.add(() => {
    const section = paaSection();
    hideOverviews(ctx, section);
    hidePaaAnswers(ctx, section, state);
    hideAiMode(ctx);
    const grid = onGoogleImagesGrid();
    filterImageTiles(ctx, queryAll(document, 'div[data-attrid="images universal"]'), googleImageUrls, (tile) =>
      // On the image grid each result sits in its own shell; hide the shell so no gap is left.
      grid ? (tile.closest('[data-docid]') ?? tile) : tile,
    );
    installGoogleSwitch(true);
  });
  ctx.onCleanup(() => {
    for (const restore of state.placeholders.values()) restore();
    state.placeholders.clear();
    removeGoogleSwitch();
  });
}

/* --------------------------- Google in-page switch -------------------------- */

const SWITCH_ID = 'aif-google-switch';

function pageKey(): string {
  return STORAGE_KEYS.pageOff(normalizeHost(location.hostname), location.pathname);
}

export function removeGoogleSwitch(): void {
  document.getElementById(SWITCH_ID)?.remove();
}

/**
 * A small on/off switch beside the "People also ask" heading that flips the
 * per-page setting for Google results, the same setting the popup controls.
 */
export function installGoogleSwitch(on: boolean): void {
  const existing = document.getElementById(SWITCH_ID);
  if (existing) {
    if (existing.dataset.on === String(on)) return;
    existing.remove();
  }
  const heading = paaHeading();
  if (!heading || !heading.parentElement) return;

  const host = el('span', {
    id: SWITCH_ID,
    [UI_ATTR]: 'switch',
    'data-on': String(on),
    style: 'display:inline-flex;vertical-align:middle;margin-inline-start:12px;',
  });
  const root = host.attachShadow({ mode: 'closed' });
  const button = el(
    'button',
    { type: 'button', role: 'switch', 'aria-checked': String(on), title: 'Hide AI answers on Google results' },
    [el('span', { class: 'track' }, [el('span', { class: 'knob' })]), el('span', { class: 'text' }, ['Hide AI'])],
  );
  root.append(
    el('style', {}, [
      `button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:8px;font:13px/1 system-ui,sans-serif;color:GrayText;padding:2px 0 2px 12px;border-inline-start:1px solid color-mix(in srgb,currentColor 35%,transparent)}
       button:focus-visible{outline:2px solid Highlight;outline-offset:2px;border-radius:4px}
       .track{width:28px;height:16px;border-radius:999px;background:#9aa0a6;position:relative;transition:background .15s}
       .knob{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;transition:transform .15s}
       button[aria-checked="true"] .track{background:#1a73e8}
       button[aria-checked="true"] .knob{transform:translateX(12px)}`,
    ]),
    button,
  );
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const key = pageKey();
    // "on" means filtering is active, so switching off stores the page as off.
    if (on) void chrome.storage.local.set({ [key]: true });
    else void chrome.storage.local.remove(key);
  });
  heading.after(host);
}

/** While this page is switched off: keep showing the switch, in its off position. */
export function googleStandby(): () => void {
  const tick = () => {
    if (document.body) installGoogleSwitch(false);
  };
  const timer = setInterval(tick, 1000);
  tick();
  return () => {
    clearInterval(timer);
    removeGoogleSwitch();
  };
}

/* ----------------------------------- Bing ---------------------------------- */

function safeHost(url: string): string {
  try {
    return new URL(url, location.href).hostname;
  } catch {
    return '';
  }
}

function bingImageUrls(tile: Element): (string | null)[] {
  const urls: (string | null)[] = [];
  for (const node of queryAll(tile, '[data-m], [m], a[href], [data-src]')) {
    // Image results carry a JSON blob with the page (purl) and media (murl) addresses.
    const blob = node.getAttribute('data-m') ?? node.getAttribute('m');
    if (blob) {
      try {
        const meta = JSON.parse(blob) as { purl?: string; murl?: string };
        urls.push(parseMaybeUrl(meta.purl ?? null), parseMaybeUrl(meta.murl ?? null));
      } catch {
        /* not JSON */
      }
    }
    urls.push(parseMaybeUrl(node.getAttribute('href')), parseMaybeUrl(node.getAttribute('data-src')));
  }
  return urls;
}

export function bingModule(ctx: PageContext): void {
  ctx.scanner.add(() => {
    filterImageTiles(ctx, queryAll(document, 'li[data-idx]'), bingImageUrls);
  });
}

/* ------------------ DuckDuckGo, Brave, Ecosia, Yahoo search ------------------ */

function proxiedImageUrls(tile: Element): (string | null)[] {
  const urls: (string | null)[] = [];
  for (const anchor of queryAll(tile, 'a[href]')) {
    const href = anchor.getAttribute('href');
    if (href && /^https?:/i.test(href) && safeHost(href) !== location.hostname) urls.push(parseMaybeUrl(href));
  }
  // Image proxies carry the original address in a query parameter.
  for (const img of queryAll(tile, 'img[src], [data-src]')) {
    for (const name of ['src', 'data-src']) {
      const value = img.getAttribute(name);
      if (!value) continue;
      try {
        const inner = new URL(value, location.href).searchParams.get('u');
        if (inner) urls.push(parseMaybeUrl(inner));
      } catch {
        /* ignore */
      }
    }
  }
  return urls;
}

export function altSearchModule(ctx: PageContext): void {
  const host = normalizeHost(location.hostname);
  if (!host.endsWith('duckduckgo.com')) return; // the other engines are covered by cosmetic rules alone
  ctx.scanner.add(() => {
    const tiles = new Set<Element>();
    for (const figure of queryAll(document, 'li figure')) {
      const item = figure.closest('li');
      if (item) tiles.add(item);
    }
    filterImageTiles(ctx, [...tiles], proxiedImageUrls);
  });
}
