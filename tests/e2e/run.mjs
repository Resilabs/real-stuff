// End-to-end check in a real browser.
//   npm run build && npm run test:e2e
// Maps every hostname to a local HTTPS fixture server and runs Chrome twice:
// first with dist/, the public build, to prove that it has no Pro; then with
// the same code built with Pro, to check what the extension hides on each kind
// of site and the whole Pro path.
//   npm run store:shots   also writes the store screenshots and promo tile to store/
import puppeteer from 'puppeteer-core';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mock } from '../../service/engines.mjs';
import { createClassifierHandler } from '../../service/handler.mjs';
import { FIXTURES } from './fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
const shots = path.join(root, '.cache', 'e2e');
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
if (!existsSync(path.join(dist, 'manifest.json'))) throw new Error('dist/ is missing. Run "npm run build" first.');
mkdirSync(shots, { recursive: true });
const proDist = path.join(shots, 'ext-pro');
execFileSync(process.execPath, [path.join(root, 'build.mjs'), '--pro', '--out', proDist], { stdio: 'ignore' });
const storeShots = process.argv.includes('--store-shots');
const storeDir = path.join(root, 'store');

/* ------------------------- local HTTPS fixture server ------------------------ */

const work = mkdtempSync(path.join(tmpdir(), 'rs-e2e-'));
const keyFile = path.join(work, 'key.pem');
const certFile = path.join(work, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=rs-e2e'], { stdio: 'ignore' });
const cert = readFileSync(certFile);
// Chrome is told to accept exactly this key, and nothing else.
const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');

const lists = JSON.parse(readFileSync(path.join(dist, 'data', 'lists.json'), 'utf8'));
const imageHosts = JSON.parse(readFileSync(path.join(dist, 'data', 'image-hosts.json'), 'utf8'));
const realArtist = String(lists.spotifyArtists).split('\n')[0];
const realImageHost = (Array.isArray(imageHosts.domains) ? imageHosts.domains : String(imageHosts.domains).split('\n'))[0];
const ytHandles = JSON.parse(readFileSync(path.join(dist, 'data', 'yt-handles.json'), 'utf8'));
const realHandle = String(ytHandles.ytHandles).split('\n').find((handle) => /^[a-z0-9]{8,}$/.test(handle)) ?? '';

// The Pro classifier service, with a test double for an engine, on its own host name.
const CLASSIFIER_HOST = 'classifier.realstuff.test';
const classifier = createClassifierHandler({ engine: mock, keys: ['e2e-key'], engineName: 'mock' });
let classifierHits = 0; // every request to that host, of any kind

const server = https.createServer({ key: readFileSync(keyFile), cert }, (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  if (host === CLASSIFIER_HOST) {
    classifierHits++;
    void classifier(req, res);
    return;
  }
  const fixture = FIXTURES[host];
  if (!fixture) {
    res.writeHead(404).end('no fixture');
    return;
  }
  const html = fixture(req.url ?? '/').replaceAll('SPOTIFY_ARTIST', realArtist).replaceAll('IMAGE_HOST', realImageHost).replaceAll('YT_HANDLE', realHandle);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

/* ---------------------------------- browser --------------------------------- */

const launch = (extension, profile) =>
  puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    userDataDir: path.join(work, profile),
    args: [
      '--no-sandbox',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shown = (p, id) => p.evaluate((i) => { const n = document.getElementById(i); return n ? getComputedStyle(n).display !== 'none' : null; }, id);

/* ------------------------- the public build (dist/) ------------------------- */
// What goes to the store. It has no Pro. Prove it in a real browser, with
// storage set the way a paying user's would be.
{
  const publicBrowser = await launch(dist, 'profile-public');
  try {
    const target = await publicBrowser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 15000 });
    const id = new URL(target.url()).host;
    const worker = await target.worker();
    check('public build: service worker starts', Boolean(worker));
    await wait(800);
    for (const p of await publicBrowser.pages()) if (p.url().startsWith('chrome-extension://')) await p.close();
    await worker.evaluate(
      (service) =>
        Promise.all([
          chrome.storage.sync.set({ settings: { enabled: true, features: { classifier: true } } }),
          chrome.storage.local.set({ pro: { key: 'e2e-key', service, plan: 'pro', checkedAt: 1, note: '' } }),
        ]),
      `https://${CLASSIFIER_HOST}`,
    );
    const settings = await publicBrowser.newPage();
    await settings.goto(`chrome-extension://${id}/options.html`, { waitUntil: 'load' });
    await wait(900);
    const seen = await settings.evaluate(() => ({
      sections: [...document.querySelectorAll('#app > section')].map((section) => section.id),
      link: document.querySelector('nav a[href="#pro"]') !== null,
      keyField: document.body.innerText.includes('Licence key'),
    }));
    check('public build: settings has no Pro section, link or key field', seen.sections.length === 9 && !seen.sections.includes('pro') && !seen.link && !seen.keyField, JSON.stringify(seen));

    const feed = await publicBrowser.newPage();
    await feed.goto('https://x.com/home', { waitUntil: 'load' });
    await wait(1800);
    check('public build: the free checks work', (await shown(feed, 't1')) === false && (await shown(feed, 't2')) === true);
    check('public build: nothing reaches a classifier, whatever is in storage', classifierHits === 0 && (await shown(feed, 't3')) === true, `requests=${classifierHits}`);
    await feed.close();

    if (storeShots) {
      // Images for the store listing, taken from the build that will be listed.
      mkdirSync(path.join(storeDir, 'screenshots'), { recursive: true });
      await worker.evaluate(() => Promise.all([chrome.storage.local.remove('pro'), chrome.storage.sync.set({ settings: { enabled: true, features: {} } })]));
      await settings.setViewport({ width: 1280, height: 800 });
      await settings.reload({ waitUntil: 'load' });
      await wait(900);
      const views = [
        ['01-what-to-hide.png', null],
        ['02-how-strict.png', 'strictness'],
        ['03-your-own-rules.png', 'sites'],
      ];
      for (const [file, anchor] of views) {
        if (anchor) await settings.evaluate((sectionId) => document.getElementById(sectionId)?.scrollIntoView(), anchor);
        await wait(300);
        await settings.screenshot({ path: path.join(storeDir, 'screenshots', file) });
      }
      const icon = readFileSync(path.join(root, 'static', 'icons', 'icon128.png')).toString('base64');
      const tile = await publicBrowser.newPage();
      await tile.setViewport({ width: 440, height: 280 });
      await tile.setContent(
        `<body style="margin:0;width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#18181b;color:#f1f1f3;font:600 30px system-ui,sans-serif"><img src="data:image/png;base64,${icon}" width="104" height="104" alt=""><div>Real Stuff</div></body>`,
      );
      await tile.screenshot({ path: path.join(storeDir, 'promo-small-440x280.png') });
      await tile.close();
      console.log('wrote store/screenshots/ and store/promo-small-440x280.png');
    }
    await settings.close();
  } catch (error) {
    check('public build run completed', false, String(error));
  } finally {
    await publicBrowser.close();
  }
}

/* ------------------- the same code with Pro (development build) ------------------ */

const browser = await launch(proDist, 'profile-pro');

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
    check('generic: a Show bar stands in for the hidden post', await p.evaluate(() => document.getElementById('a2')?.previousElementSibling?.getAttribute('data-rs-ui') === 'placeholder'));

    const reports = await storage(async () => {
      const out = [];
      for (const tab of await chrome.tabs.query({})) {
        try {
          out.push(await chrome.tabs.sendMessage(tab.id, { t: 'page-report' }, { frameId: 0 }));
        } catch {
          /* no content script in that tab */
        }
      }
      return out;
    });
    const report = reports.find((r) => r && r.site === 'generic');
    check(
      'page report describes what happened on the page',
      Boolean(report) && report.active === true && report.url === 'https://blog.example.org/' && Object.keys(report.hides).some((key) => key.startsWith('keyword/')) && report.classifier.on === false,
      JSON.stringify(report),
    );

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

    // The post was hidden three times by now. It is one post: statistics say one.
    await wait(2500);
    const total = await storage(async () => (await chrome.storage.local.get('stats')).stats?.total);
    check('switching off and on does not count the same post again', total === 1, `total=${total}`);
    await p.close();
  }

  /* YouTube */
  {
    const { p } = await open('https://www.youtube.com/');
    check('youtube: keyword card hidden', await hidden(p, 'v2'));
    check('youtube: ordinary card visible', !(await hidden(p, 'v1')));
    check('youtube: card from a listed channel hidden', await hidden(p, 'v3'), `handle=${realHandle}`);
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
    check('google: in-page switch present', await p.evaluate(() => document.getElementById('rs-google-switch') !== null));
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

  /* Excluded host, your own rules there, and a site that is off until switched on */
  {
    const { p } = await open('https://chatgpt.com/');
    check('excluded host: nothing hidden', !(await hidden(p, 'e1')) && !(await hidden(p, 'e2')));
    await storage(() => chrome.storage.local.set({ lists: { myRules: 'chatgpt.com###e2' } }));
    await wait(800);
    check('own rule applies even where filtering stands down', (await hidden(p, 'e2')) && !(await hidden(p, 'e1')));
    await storage(() => chrome.storage.local.remove('lists'));
    await wait(500);
    check('own rule removed: element back', !(await hidden(p, 'e2')));
    await p.close();

    const shop = await open('https://www.amazon.com/dp/1');
    check('amazon: assistant visible until its switch is on', !(await hidden(shop.p, 'nav-rufus-disco')));
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, features: { shopping: true } } }));
    await wait(900);
    check('amazon: assistant hidden with the switch on, no plan needed', await hidden(shop.p, 'nav-rufus-disco'));
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, features: {} } }));
    await shop.p.close();
  }

  /* Pro: a licence check from the settings page, then the classifier on a feed */
  {
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, features: { classifier: true } } }));
    await storage((service) => chrome.storage.local.set({ pro: { key: 'wrong-key', service, plan: 'free', checkedAt: 0, note: '' } }), `https://${CLASSIFIER_HOST}`);
    const options = await open(`chrome-extension://${extensionId}/options.html#pro`);
    const saveAndCheck = async () => {
      await options.p.evaluate(() => [...document.querySelectorAll('#pro button')].find((b) => b.textContent === 'Save and check')?.click());
      await wait(1500);
      return options.p.evaluate(() => document.querySelector('#pro .msg')?.textContent ?? '');
    };
    const refused = await saveAndCheck();
    check('pro: a wrong key is refused', /did not accept/.test(refused), refused);
    const before = await open('https://x.com/home');
    check('pro: nothing is sent without a confirmed plan', classifier.stats.items === 0 && !(await hidden(before.p, 't3')), JSON.stringify(classifier.stats));
    await before.p.close();

    await options.p.evaluate(() => {
      document.querySelector('#pro input[type="password"]').value = 'e2e-key';
    });
    const accepted = await saveAndCheck();
    check('pro: a good key turns the plan on', /Pro is active/.test(accepted), accepted);
    const feed = await open('https://x.com/home');
    await wait(900);
    check(
      'pro: long post rated as AI is hidden behind a Show bar',
      (await hidden(feed.p, 't3')) && (await feed.p.evaluate(() => document.getElementById('t3')?.previousElementSibling?.getAttribute('data-rs-ui') === 'placeholder')),
    );
    check('pro: long post by a person stays', !(await hidden(feed.p, 't4')));
    check('pro: short posts and keyword hits were not sent', classifier.stats.items === 2, JSON.stringify(classifier.stats));
    await feed.p.screenshot({ path: path.join(shots, 'pro-feed.png'), fullPage: true });
    await feed.p.close();
    await options.p.screenshot({ path: path.join(shots, 'options-pro.png'), fullPage: true });
    await options.p.close();
    await storage(() => chrome.storage.local.remove('pro'));
    await storage(() => chrome.storage.sync.set({ settings: { enabled: true, features: {} } }));
  }

  /* Extension pages */
  {
    const { p, errors } = await open(`chrome-extension://${extensionId}/options.html`);
    const sections = await p.evaluate(() => [...document.querySelectorAll('#app > section')].map((s) => s.id));
    check('settings page renders all sections', ['core', 'more', 'strictness', 'lists', 'sites', 'rules', 'schedule', 'pro', 'stats', 'data'].every((id) => sections.includes(id)), sections.join(','));
    check('settings page: Pro switch is locked on the free plan', await p.evaluate(() => document.querySelector('#pro .switch')?.disabled === true));
    check('settings page: no errors', errors.length === 0, errors.join('; '));
    const total = await p.evaluate(() => document.querySelector('#stats .stat:nth-child(4) .v')?.textContent ?? '');
    check('statistics recorded', Number(total.replace(/\D/g, '')) > 0, `all time="${total}"`);
    await p.setViewport({ width: 900, height: 1400 });
    await p.screenshot({ path: path.join(shots, 'options.png'), fullPage: true });
    await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await p.screenshot({ path: path.join(shots, 'options-dark.png'), fullPage: true });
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
        report: document.getElementById('copy-report') !== null,
      }));
      check('popup reports the active page', state.master === 'true' && state.count === '1' && state.host === 'blog.example.org' && state.site === 'true' && state.report, JSON.stringify(state));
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
