// Draws the link-preview image for the website (site/og-image.png, 1200 by 630)
// in Chrome, from the site's icon.
//   npm run site:images
// Uses CHROME_PATH, or /usr/bin/google-chrome.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const icon = readFileSync(path.join(site, 'icon-512.png')).toString('base64');

const html = `<!doctype html><html><body style="margin:0">
<div style="width:1200px;height:630px;box-sizing:border-box;padding:84px 96px;display:flex;flex-direction:column;justify-content:space-between;background:#17171a;color:#f1f1f3;font-family:system-ui,sans-serif">
  <div style="display:flex;align-items:center;gap:22px;font-size:40px;font-weight:700">
    <img src="data:image/png;base64,${icon}" width="84" height="84" alt="">Real Stuff
  </div>
  <div style="font-size:76px;line-height:1.06;font-weight:700;letter-spacing:-0.02em">
    Hide the AI slop.<br>Keep the <span style="color:#fb923c">real stuff</span>.
  </div>
  <div style="display:flex;justify-content:space-between;font-size:28px;color:#a3a3ad">
    <span>AI Overviews, AI videos, AI music, gone.</span><span>realstuff.online</span>
  </div>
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
  await page.screenshot({ path: path.join(site, 'og-image.png') });
  console.log('site/og-image.png');
} finally {
  await browser.close();
}
