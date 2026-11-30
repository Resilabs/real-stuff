// Draws the link-preview image for the website (site/og-image.png, 1200 by 630)
// in Chrome, with the site's own fonts and icon.
//   npm run site:images
// Uses CHROME_PATH, or /usr/bin/google-chrome.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const b64 = (file) => readFileSync(path.join(site, file)).toString('base64');
const icon = b64('icon-512.png');
const display = b64('fonts/libre-caslon-display-latin-400-normal.woff2');
const text = b64('fonts/schibsted-grotesk-latin-400-normal.woff2');

const html = `<!doctype html><html><head><style>
@font-face { font-family: D; src: url(data:font/woff2;base64,${display}) format("woff2"); }
@font-face { font-family: T; src: url(data:font/woff2;base64,${text}) format("woff2"); }
body { margin: 0; }
.card { width: 1200px; height: 630px; box-sizing: border-box; padding: 76px 92px; display: flex; flex-direction: column; justify-content: space-between; background: #fcfcfa; color: #1d2340; font-family: T, sans-serif; }
.brand { display: flex; align-items: center; gap: 18px; font-size: 34px; font-weight: 700; }
h1 { margin: 0; font: 400 96px/1 D, serif; letter-spacing: -0.01em; }
.slop { position: relative; display: inline-block; }
.slop svg { position: absolute; left: -3%; width: 106%; top: 52%; height: 24px; transform: translateY(-50%); overflow: visible; }
.slop path { fill: none; stroke: #e8590c; stroke-width: 7; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.foot { display: flex; justify-content: space-between; font-size: 28px; color: #545a75; }
</style></head><body><div class="card">
  <div class="brand"><img src="data:image/png;base64,${icon}" width="72" height="72" alt="">Real Stuff</div>
  <h1>Hide the <span class="slop">AI slop<svg viewBox="0 0 100 12" preserveAspectRatio="none"><path d="M1 7.5 C 16 5.5, 31 8.5, 48 6.4 S 80 5.2, 99 6.8"/></svg></span>.<br>Keep the real stuff.</h1>
  <div class="foot"><span>A free browser extension for Chrome</span><span>realstuff.online</span></div>
</div></body></html>`;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 630 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(site, 'og-image.png') });
  console.log('site/og-image.png');
} finally {
  await browser.close();
}
