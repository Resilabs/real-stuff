import type { OffReason } from '../shared/gate';
import { featureInfo } from '../shared/features';
import type { PageInfo, PageReport } from '../shared/messages';
import { STORAGE_KEYS } from '../shared/settings';
import { fmt, masterState, send, setMaster, setSwitch } from './common';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const master = $<HTMLButtonElement>('master');
const siteSwitch = $<HTMLButtonElement>('site-switch');
const pageSwitch = $<HTMLButtonElement>('page-switch');
const note = $('note');

let page: PageInfo | null = null;
let tabId: number | undefined;

async function askPage(): Promise<PageInfo | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id;
    if (tabId === undefined) return null;
    return ((await chrome.tabs.sendMessage(tabId, { t: 'page-info' }, { frameId: 0 })) as PageInfo | undefined) ?? null;
  } catch {
    return null; // browser pages, the web store, or a tab opened before the extension was installed
  }
}

function explain(reason: OffReason | null, info: PageInfo): string {
  switch (reason) {
    case 'disabled':
      return 'Filtering is switched off.';
    case 'schedule':
      return 'Outside your scheduled hours.';
    case 'site-off':
      return 'You switched filtering off for this site.';
    case 'page-off':
      return 'You switched filtering off for this page.';
    case 'excluded-host':
      return 'Real Stuff stands down here by itself (AI tools, work apps, private networks and similar), so nothing is hidden.';
    case 'news-site':
      return 'News sites are skipped unless "AI-related stories on news sites" is switched on in Settings.';
    case 'feature-off':
      return `"${featureInfo(info.feature).title}" is switched off in Settings.`;
    default:
      return '';
  }
}

async function render(): Promise<void> {
  const { on } = await masterState();
  setSwitch(master, on);

  const stats = await send({ t: 'stats' });
  $('today').textContent = fmt.format(stats?.today ?? 0);
  $('total').textContent = fmt.format(stats?.total ?? 0);

  page = await askPage();
  const siteBox = $('site');
  if (!page) {
    $('page-count').textContent = '0';
    $('page-label').textContent = 'Not available on this page';
    siteBox.hidden = true;
    return;
  }
  siteBox.hidden = false;

  let count = page.hidden;
  if (tabId !== undefined) {
    // The badge counter also includes embedded frames.
    const fromWorker = await send({ t: 'tab-count', tabId });
    if (fromWorker && fromWorker.count > count) count = fromWorker.count;
  }
  $('page-count').textContent = fmt.format(count);
  $('page-label').textContent = 'hidden on this page';
  $('host').textContent = page.host;

  const siteKey = STORAGE_KEYS.siteOff(page.host);
  const pageKey = STORAGE_KEYS.pageOff(page.host, page.path);
  const stored = await chrome.storage.local.get([siteKey, pageKey]);
  const siteOn = stored[siteKey] !== true;
  const pageOn = stored[pageKey] !== true;
  setSwitch(siteSwitch, siteOn, !on);
  setSwitch(pageSwitch, pageOn && siteOn, !on || !siteOn);

  const text = page.active ? '' : explain(page.reason, page);
  note.hidden = text === '';
  note.textContent = text;
}

master.addEventListener('click', () => {
  void setMaster(master.getAttribute('aria-checked') !== 'true');
});

siteSwitch.addEventListener('click', () => {
  if (!page) return;
  const key = STORAGE_KEYS.siteOff(page.host);
  if (siteSwitch.getAttribute('aria-checked') === 'true') void chrome.storage.local.set({ [key]: true });
  else void chrome.storage.local.remove(key);
});

pageSwitch.addEventListener('click', () => {
  if (!page) return;
  const key = STORAGE_KEYS.pageOff(page.host, page.path);
  if (pageSwitch.getAttribute('aria-checked') === 'true') void chrome.storage.local.set({ [key]: true });
  else void chrome.storage.local.remove(key);
});

// A plain-text account of what matched on this page, for checking selectors against the live site.
const copyButton = $<HTMLButtonElement>('copy-report');
copyButton.addEventListener('click', () => {
  void (async () => {
    let text = 'No report: Real Stuff cannot run on this page.';
    try {
      if (tabId !== undefined) {
        const report = (await chrome.tabs.sendMessage(tabId, { t: 'page-report' }, { frameId: 0 })) as PageReport | undefined;
        if (report) text = JSON.stringify(report, null, 2);
      }
    } catch {
      /* keep the fallback text */
    }
    try {
      await navigator.clipboard.writeText(text);
      copyButton.textContent = 'Copied';
      copyButton.classList.add('done');
    } catch {
      copyButton.textContent = 'Copy failed';
    }
    setTimeout(() => {
      copyButton.textContent = 'Copy page report';
      copyButton.classList.remove('done');
    }, 1600);
  })();
});

$('open-settings').addEventListener('click', () => void chrome.runtime.openOptionsPage());
$('open-stats').addEventListener('click', () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#stats') });
});

// The page re-evaluates within a moment of a storage change; redraw after it has.
let timer: ReturnType<typeof setTimeout> | null = null;
chrome.storage.onChanged.addListener((changes) => {
  if (Object.keys(changes).every((key) => key === STORAGE_KEYS.stats)) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void render(), 250);
});

void render();
