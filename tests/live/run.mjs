// Live-site pass: the built extension (dist/) in Chrome against the real sites.
//
//   npm run build && npm run test:live              every site below
//   npm run test:live -- google youtube-search      only these
//   npm run test:live -- --headed                   a visible window (some sites refuse headless Chrome)
//   SETTINGS='{"features":{"news":true}}' npm run test:live -- news
//
// For each page it prints the extension's own page report (what each module hid
// and why, and which rules matched), any AI entry point still on screen, and
// saves a screenshot to .cache/live/. It signs in nowhere and answers no bot
// checks: a site that shows one is reported as blocked.
//
// Like test:e2e it needs Chrome for Testing, because regular Chrome ignores the
// flag that loads an unpacked extension: point CHROME_PATH at it. Run it from
// your own connection; cloud networks get bot checks on Google, YouTube and others.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const only = args.filter((a) => !a.startsWith('--'));
const dist = path.resolve(process.env.EXT ?? 'dist');
const out = path.resolve('.cache/live');
const chromePath =
  process.env.CHROME_PATH ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : '/usr/bin/google-chrome');
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Text of an AI entry point that should be gone, per site. */
const SITES = {
  google: { url: 'https://www.google.com/search?q=how+do+vaccines+work&hl=en', ai: '^(AI Overview|AI Mode|Ask anything|Dive deeper in AI Mode)$' },
  'google-images': { url: 'https://www.google.com/search?q=fantasy+castle+art&udm=2&hl=en', ai: '^(AI Mode)$' },
  bing: { url: 'https://www.bing.com/search?q=how+do+vaccines+work', ai: '^(Copilot|AI Mode|Copilot Search)$' },
  duckduckgo: { url: 'https://duckduckgo.com/?q=how+do+vaccines+work', ai: '^(Ask Duck\\.ai|Duck\\.ai|Search Assist)$' },
  'youtube-search': { url: 'https://www.youtube.com/results?search_query=sad+cat+story', ai: '#ai(video|cat|art)?\\b|ai[- ]generated' },
  'youtube-channel': { url: 'https://www.youtube.com/results?search_query=boleroencantado', ai: 'zzz' },
  spotify: { url: 'https://open.spotify.com/search/breaking%20rust', ai: '^AI Persona$' },
  soundcloud: { url: 'https://soundcloud.com/search?q=lofi', ai: 'zzz' },
  reddit: { url: 'https://www.reddit.com/r/all/', ai: '^(Reddit Answers|Answers)$' },
  x: { url: 'https://x.com/explore', ai: '^Grok$' },
  pinterest: { url: 'https://www.pinterest.com/search/pins/?q=fantasy%20castle', ai: '^AI modified$' },
  news: { url: 'https://www.npr.org/sections/technology/', ai: 'zzz' },
  wikipedia: { url: 'https://en.wikipedia.org/wiki/ChatGPT', ai: 'zzz' },
};

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: !headed,
  userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'real-stuff-live-')),
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    '--no-first-run',
    '--window-size=1280,900',
    '--lang=en-US',
    ...(process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : []),
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
  ],
});
const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
await wait(1000);
for (const p of await browser.pages()) if (p.url().startsWith('chrome-extension://')) await p.close();
if (process.env.SETTINGS) {
  await worker.evaluate(async (s) => {
    const current = (await chrome.storage.sync.get('settings')).settings ?? {};
    await chrome.storage.sync.set({ settings: { ...current, ...JSON.parse(s) } });
  }, process.env.SETTINGS);
}

const report = (url) =>
  worker.evaluate(async (u) => {
    const host = new URL(u).hostname.replace(/^www\./, '');
    for (const tab of await chrome.tabs.query({})) {
      try {
        const r = await chrome.tabs.sendMessage(tab.id, { t: 'page-report' }, { frameId: 0 });
        if (r && new URL(r.url).hostname.replace(/^www\./, '').endsWith(host)) return r;
      } catch {
        /* no content script in that tab */
      }
    }
    return null;
  }, url);

const BLOCKED = /unusual traffic|not a robot|confirm you.re not a bot|bots use duckduckgo|you've been blocked|access denied|not optimized for your browser/i;

const rows = [];
for (const name of only.length ? only : Object.keys(SITES)) {
  const site = SITES[name];
  if (!site) {
    console.log(`unknown site: ${name}`);
    continue;
  }
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  let status = '';
  try {
    status = String((await page.goto(site.url, { waitUntil: 'networkidle2', timeout: 45000 }))?.status() ?? '');
  } catch (error) {
    status = String(error).slice(0, 60);
  }
  await wait(3500);
  await page.evaluate(() => window.scrollBy(0, 1200)).catch(() => {});
  await wait(2500);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await wait(1200);
  const text = await page.evaluate(() => document.body?.innerText.slice(0, 3000) ?? '').catch(() => '');
  const blocked = BLOCKED.test(text) || page.url().includes('/sorry/');
  const r = await report(site.url);
  const stillVisible = await page
    .evaluate((pattern) => {
      const re = new RegExp(pattern, 'i');
      const seen = new Set();
      for (const el of document.querySelectorAll('body *')) {
        if (el.childElementCount > 2) continue;
        const own = (el.textContent ?? '').trim();
        if (own.length > 120 || !re.test(own)) continue;
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.getBoundingClientRect().height === 0) continue;
        seen.add(own.replace(/\s+/g, ' ').slice(0, 70));
      }
      return [...seen].slice(0, 6);
    }, site.ai)
    .catch(() => []);
  await page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});
  rows.push({
    site: name,
    status: blocked ? `${status} BLOCKED` : status,
    active: r ? (r.active ? 'on' : `off (${r.reason})`) : 'no report',
    hidden: r?.hidden ?? '',
    why: r ? Object.entries(r.hides).map(([k, v]) => `${k} ${v}`).join(', ') : '',
    rules: r ? r.rules.filter((x) => x.matches > 0).length : '',
    stillVisible: stillVisible.join(' | '),
  });
  await page.close();
}
await browser.close();

console.table(rows);
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(rows, null, 2));
console.log(`Screenshots and results.json: ${out}`);
