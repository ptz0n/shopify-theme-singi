#!/usr/bin/env node
/**
 * Runs scripts/tests/media.browser.js against the mock media pages of a storefront,
 * in headless Chrome, and fails if any assertion fails.
 *
 *   npm run dev            (in one terminal)
 *   npm run test:media     (in another)
 *   SINGI_URL=https://your-store.myshopify.com SINGI_PASSWORD=... npm run test:media   (a live storefront)
 *
 * Env: SINGI_URL (default http://127.0.0.1:9292, the `npm run dev` server, which signs in to a
 * password protected store for you), SINGI_PASSWORD (only when SINGI_URL is the storefront itself),
 * SINGI_THEME_ID (preview an unpublished theme), SINGI_CHROME (path to Chrome; default: the
 * macOS app). Needs puppeteer-core, which is not a dependency of the theme:
 *   npm install --no-save puppeteer-core
 * The mock products come from `npm run mock:apply`. Without a browser at hand, paste
 * scripts/tests/media.browser.js into the console of each page instead.
 */
import { readFileSync } from 'node:fs';
import { signed } from './lib/crawl-sign.mjs';

/* Default: the local `npm run dev` server, which already handles the storefront password. */
const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
let puppeteer;
try {
  puppeteer = (await import('puppeteer-core')).default;
} catch {
  console.error('puppeteer-core is missing. Run: npm install --no-save puppeteer-core');
  process.exit(2);
}

const PAGES = [
  '/collections/mock-media',
  '/products/mock-gallery-24',
  '/products/mock-color-images',
  '/products/mock-partial-variant-images',
  '/products/mock-variant-images-only',
  '/products/mock-mixed-ratios',
  '/products/mock-video-gallery',
];
const script = readFileSync(new URL('./tests/media.browser.js', import.meta.url), 'utf8');
const preview = process.env.SINGI_THEME_ID ? `?preview_theme_id=${process.env.SINGI_THEME_ID}` : '';

const browser = signed(await puppeteer.launch({
  executablePath: process.env.SINGI_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
    args: ['--disable-features=BackForwardCache'],
}), base);

let failures = 0;
for (const path of PAGES) {
  /* A new page for each URL: the checks load every image of a gallery eagerly, and the page after such a page took 38 s to run its checks when the same page object was reused (3 s in a new one). */
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  /* DOMContentLoaded and then a bounded wait for the load event: a page with an embed (mock-mixed-ratios) never fires it, and the 30 second default timeout of goto was
     spent on that page every run while the test passed. The checks below wait for what they need themselves. */
  await page.goto(`${base}${path}${preview}`, { waitUntil: 'domcontentloaded' }).catch((error) => console.log(`       (${path}: ${error.message})`));
  await page.waitForFunction(() => document.readyState === 'complete', { timeout: 5000 }).catch(() => {});
  if (page.url().includes('/password')) {
    if (!process.env.SINGI_PASSWORD) {
      console.error('The store is password protected. Set SINGI_PASSWORD.');
      await browser.close();
      process.exit(2);
    }
    await page.type('input[type=password]', process.env.SINGI_PASSWORD);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
    await page.goto(`${base}${path}${preview}`, { waitUntil: 'load' });
  }
  await new Promise((resolve) => setTimeout(resolve, 800)); /* let lazy images and the deferred modules settle; embeds never go network idle */
  /* a page that navigates once more after DOMContentLoaded (the dev server's live reload, a late redirect) destroys the context: wait for the new document and run again */
  let result;
  for (let attempt = 0; attempt < 3 && !result; attempt += 1) {
    result = await page.evaluate(script).catch(async (error) => {
      if (!/context was destroyed|navigation/i.test(error.message) || attempt === 2) throw error;
      await page.waitForFunction(() => document.readyState === 'complete', { timeout: 15000 }).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 800));
      return null;
    });
  }
  failures += result.failed.length;
  console.log(`${result.failed.length ? 'FAIL' : 'ok  '} ${path}  ${result.passed} passed${result.failed.length ? `, ${result.failed.length} failed` : ''}`);
  for (const message of result.failed) console.log(`       - ${message}`);
  await page.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
