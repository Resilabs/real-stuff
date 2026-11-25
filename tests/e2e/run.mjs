// End-to-end check in a real browser.
//   npm run build && npm run test:e2e
// Loads dist/ into Chrome, maps every hostname to a local HTTPS fixture server,
// and checks that the extension hides what it should on each kind of site.
import puppeteer from 'puppeteer-core';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURES } from './fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
const shots = path.join(root, '.cache', 'e2e');
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
if (!existsSync(path.join(dist, 'manifest.json'))) throw new Error('dist/ is missing. Run "npm run build" first.');
mkdirSync(shots, { recursive: true });

/* ------------------------- local HTTPS fixture server ------------------------ */

const work = mkdtempSync(path.join(tmpdir(), 'aif-e2e-'));
const keyFile = path.join(work, 'key.pem');
const certFile = path.join(work, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=aif-e2e'], { stdio: 'ignore' });
const cert = readFileSync(certFile);
// Chrome is told to accept exactly this key, and nothing else.
const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');

const lists = JSON.parse(readFileSync(path.join(dist, 'data', 'lists.json'), 'utf8'));
const imageHosts = JSON.parse(readFileSync(path.join(dist, 'data', 'image-hosts.json'), 'utf8'));
const realArtist = String(lists.spotifyArtists).split('\n')[0];
const realImageHost = (Array.isArray(imageHosts.domains) ? imageHosts.domains : String(imageHosts.domains).split('\n'))[0];

const server = https.createServer({ key: readFileSync(keyFile), cert }, (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  const fixture = FIXTURES[host];
  if (!fixture) {
    res.writeHead(404).end('no fixture');
    return;
  }
  const html = fixture(req.url ?? '/').replaceAll('SPOTIFY_ARTIST', realArtist).replaceAll('IMAGE_HOST', realImageHost);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

/* ---------------------------------- browser --------------------------------- */

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  userDataDir: path.join(work, 'profile'),
  args: [
    '--no-sandbox',
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    `--host-resolver-rules=MAP * 127.0.0.1:${port}, EXCLUDE localhost`,
    `--ignore-certificate-errors-spki-list=${spki}`,
    '--no-proxy-server',
    '--no-first-run',
    '--window-size=1200,900',
  ],
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
};

try {
  const workerTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 15000 });
  const extensionId = new URL(workerTarget.url()).host;
  const worker = await workerTarget.worker();
  check('service worker starts', Boolean(worker));

  // The options page opens on install; close it so it does not interfere.
  await new Promise((r) => setTimeout(r, 800));
  for (const p of await browser.pages()) if (p.url().startsWith('chrome-extension://')) await p.close();

  const open = async (url) => {
    const p = await browser.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(url, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 900)); // let the scan, lookups and rescan run
    return { p, errors };
  };
  const displayOf = (p, id) => p.evaluate((i) => { const n = document.getElementById(i); return n ? getComputedStyle(n).display : 'missing'; }, id);
  const hidden = async (p, id) => (await displayOf(p, id)) === 'none';
  const storage = (fn, ...args) => worker.evaluate(fn, ...args);

  /* generic site */
  {
    const { p, errors } = await open('https://blog.example.org/');
    check('generic: AI post hidden', await hidden(p, 'a2'));
    check('generic: other posts visible', !(await hidden(p, 'a1')) && !(await hidden(p, 'a3')));
    check('generic: no page errors', errors.length === 0, errors.join('; '));

    // Without the "tabs" permission the worker cannot look tabs up by URL, so read every tab's badge.
    const badges = await storage(async () => {
      const tabs = await chrome.tabs.query({});
      return Promise.all(tabs.map((tab) => chrome.action.getBadgeText({ tabId: tab.id })));
    });
    check('badge shows the page count', badges.includes('1'), `badges=${JSON.stringify(badges)}`);

    await storage(() => chrome.storage.local.set({ 'off:site:blog.example.org': true }));
    await new Promise((r) => setTimeout(r, 500));
    check('site switch off: post shown again without reload', !(await hidden(p, 'a2')));
    await storage(() => chrome.storage.local.remove('off:site:blog.example.org'));
    await new Promise((r) => setTimeout(r, 700));
    check('site switch on: post hidden again', await hidden(p, 'a2'));

    await storage(async () => {
      const { settings = {} } = await chrome.storage.sync.get('settings');
      await chrome.storage.sync.set({ settings: { ...settings, enabled: false } });
    });
    await new Promise((r) => setTimeout(r, 500));
    check('master switch off: post shown', !(await hidden(p, 'a2')));
    await storage(async () => {
      const { settings = {} } = await chrome.storage.sync.get('settings');
      await chrome.storage.sync.set({ settings: { ...settings, enabled: true } });
    });
    await new Promise((r) => setTimeout(r, 700));
    check('master switch on: post hidden', await hidden(p, 'a2'));
    await p.close();
  }

  /* YouTube */
  {
    const { p } = await open('https://www.youtube.com/');
    check('youtube: keyword card hidden', await hidden(p, 'v2'));
    check('youtube: ordinary card visible', !(await hidden(p, 'v1')));
    check('youtube: "Ask" button hidden by a project rule', await hidden(p, 'ask'));
    await p.close();
  }

  /* Google */
  {
    const { p } = await open('https://www.google.com/search?q=bike+repair');
    check('google: AI Overview block hidden', await hidden(p, 'ov'));
    check('google: organic result visible', !(await hidden(p, 'r1')));
    check('google: image from a listed AI host hidden', await hidden(p, 'img1'), `host=${realImageHost}`);
    check('google: other image visible', !(await hidden(p, 'img2')));
    check('google: in-page switch present', await p.evaluate(() => document.getElementById('aif-google-switch') !== null));
    await p.close();
  }

  /* X */
  {
    const { p } = await open('https://x.com/home');
    check('x: AI post hidden', await hidden(p, 't1'));
    check('x: other post visible', !(await hidden(p, 't2')));
    check('x: Grok link hidden by a project rule', await hidden(p, 'grok'));
    await p.close();
  }

  /* Spotify: bundled list lookup through the worker */
  {
    const { p } = await open('https://open.spotify.com/playlist/x');
    check('spotify: row by a listed artist hidden', await hidden(p, 'row1'), `artist=${realArtist}`);
    check('spotify: other row visible', !(await hidden(p, 'row2')));
    await p.close();
  }

  /* Excluded host and pro-only host */
  {
    const { p } = await open('https://chatgpt.com/');
    check('excluded host: nothing hidden', !(await hidden(p, 'e1')) && !(await hidden(p, 'e2')));
    await p.close();
    const shop = await open('https://www.amazon.com/dp/1');
    check('amazon on the free plan: assistant visible', !(await hidden(shop.p, 'nav-rufus-disco')));
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, plan: 'pro', features: { shopping: true } } }));
    await new Promise((r) => setTimeout(r, 900));
    check('amazon with the pro feature: assistant hidden', await hidden(shop.p, 'nav-rufus-disco'));
    await shop.p.close();
  }

  /* Extension pages */
  {
    const { p, errors } = await open(`chrome-extension://${extensionId}/options.html`);
    const sections = await p.evaluate(() => [...document.querySelectorAll('#app > section')].map((s) => s.id));
    check('settings page renders all sections', ['plan', 'free', 'pro', 'lists', 'schedule', 'detection', 'stats', 'data'].every((id) => sections.includes(id)), sections.join(','));
    check('settings page: no errors', errors.length === 0, errors.join('; '));
    const total = await p.evaluate(() => document.querySelector('#stats .stat:nth-child(4) .v')?.textContent ?? '');
    check('statistics recorded', Number(total.replace(/\D/g, '')) > 0, `all time="${total}"`);
    await p.setViewport({ width: 900, height: 1400 });
    await p.screenshot({ path: path.join(shots, 'options.png'), fullPage: true });
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, plan: 'pro', features: { shopping: true, darkMode: true, schedule: true, customLists: true } } }));
    await new Promise((r) => setTimeout(r, 500));
    await p.screenshot({ path: path.join(shots, 'options-dark.png'), fullPage: true });
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, plan: 'free', features: {} } }));
    await p.close();

    // The real popup, opened over a filtered page, so it can report on that page.
    const blog = await open('https://blog.example.org/');
    await blog.p.bringToFront();
    const popupTarget = browser.waitForTarget((t) => t.url().endsWith('/popup.html'), { timeout: 8000 }).catch(() => null);
    await storage(() => chrome.action.openPopup()).catch(() => undefined);
    const target = await popupTarget;
    const popupPage = target ? await target.asPage().catch(() => null) : null;
    if (popupPage) {
      await new Promise((r) => setTimeout(r, 900));
      const state = await popupPage.evaluate(() => ({
        master: document.getElementById('master')?.getAttribute('aria-checked'),
        count: document.getElementById('page-count')?.textContent,
        host: document.getElementById('host')?.textContent,
        site: document.getElementById('site-switch')?.getAttribute('aria-checked'),
      }));
      check('popup reports the active page', state.master === 'true' && state.count === '1' && state.host === 'blog.example.org' && state.site === 'true', JSON.stringify(state));
      await popupPage.screenshot({ path: path.join(shots, 'popup.png') }).catch(() => undefined);
      await popupPage.evaluate(() => document.getElementById('page-switch')?.click());
      await new Promise((r) => setTimeout(r, 700));
      check('popup page switch turns filtering off for that page', !(await hidden(blog.p, 'a2')));
      const note = await popupPage.evaluate(() => document.getElementById('note')?.textContent ?? '');
      check('popup explains why filtering is off', /this page/.test(note), note);
    } else {
      console.log('SKIP  popup over a page (this browser cannot open the action popup headlessly)');
      const popup = await open(`chrome-extension://${extensionId}/popup.html`);
      check('popup renders', await popup.p.evaluate(() => document.getElementById('master')?.getAttribute('aria-checked') === 'true'));
      check('popup: no errors', popup.errors.length === 0, popup.errors.join('; '));
      await popup.p.close();
    }
    await blog.p.close();
  }
} catch (error) {
  check('run completed', false, String(error));
} finally {
  await browser.close();
  server.close();
  rmSync(work, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed. Screenshots: ${path.relative(root, shots)}/`);
process.exit(failed ? 1 : 0);
