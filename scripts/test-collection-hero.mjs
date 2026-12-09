#!/usr/bin/env node
/**
 * Tests the collection page's hero in headless Chrome (decision 047). It gives the dev store's "mock-outdoor" collection an
 * image through the Admin API for the run and takes it away again afterwards (only the configured dev store is touched):
 *  - a collection with an image opens on it: one h1 (the title, inside the hero), the image is the LCP candidate (eager,
 *    high priority), the description stays below the hero, and on a phone the product list starts in the first screen;
 *  - a collection without an image is exactly as before: no hero, the h1 in the page head;
 *  - no horizontal scroll, on a phone and a desktop.
 *
 *   npm run dev                     (in one terminal)
 *   npm run test:collection-hero    (in another)
 *
 * Env and setup as for npm run test:media; the admin token comes from .env.
 */
import { signed } from './lib/crawl-sign.mjs';
import { clearCollectionImage, setCollectionImage } from './lib/collection-image.mjs';

const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
const WITH = '/collections/mock-outdoor';
const WITHOUT = '/collections/mock-new-arrivals';
let puppeteer;
try {
  puppeteer = (await import('puppeteer-core')).default;
} catch {
  console.error('puppeteer-core is missing. Run: npm install --no-save puppeteer-core');
  process.exit(2);
}
const browser = signed(await puppeteer.launch({
  executablePath: process.env.SINGI_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
    args: ['--disable-features=BackForwardCache'],
}), base);
let failures = 0;
let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.log(`  FAIL  ${message}`);
  }
};

const read = (page) => page.evaluate(() => {
  const hero = document.querySelector('.collection-hero');
  const img = hero?.querySelector('img');
  const first = document.querySelector('.product-card');
  return {
    hero: !!hero,
    h1: [...document.querySelectorAll('main h1')].map((h) => ({ text: h.textContent.trim(), inHero: !!h.closest('.collection-hero'), inHead: !!h.closest('.collection__head') })),
    eager: img ? img.getAttribute('loading') !== 'lazy' && img.getAttribute('fetchpriority') === 'high' : null,
    heroHeight: hero ? hero.getBoundingClientRect().height : 0,
    color: hero ? getComputedStyle(hero.querySelector('h1')).color : '',
    descriptionBelow: (() => { const d = document.querySelector('.collection__head .prose'); return hero && d ? d.getBoundingClientRect().top >= hero.getBoundingClientRect().bottom : null; })(),
    firstCardTop: first ? first.getBoundingClientRect().top : null,
    viewport: innerHeight,
    scrolls: document.documentElement.scrollWidth > innerWidth,
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
  };
});
const open = async (path, width) => {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 800 });
  await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 60000 });
  return page;
};

try {
  await setCollectionImage('mock-outdoor');
  /* The new image reaches the servers behind the proxy one by one: wait for five answers in a row that show it, then two seconds more. */
  let state;
  let seen = 0;
  for (let attempt = 0; attempt < 60 && seen < 5; attempt += 1) {
    const page = await open(WITH, 390);
    state = await read(page);
    await page.close();
    seen = state.hero ? seen + 1 : 0;
    if (seen < 5) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
  ok(state.hero, 'a collection with an image shows the hero');

  for (const [name, width] of [['phone', 390], ['desktop', 1200]]) {
    const page = await open(WITH, width);
    const s = await read(page);
    ok(s.h1.length === 1 && s.h1[0].inHero && s.h1[0].text.length > 0, `${name}: one h1, the collection's title, inside the hero (${JSON.stringify(s.h1)})`);
    ok(s.eager === true, `${name}: the image is the LCP candidate (eager, high priority)`);
    ok(s.heroHeight <= 20 * s.rem + 1 && s.heroHeight >= 12 * s.rem - 1, `${name}: the hero is between 12rem and 20rem tall (${Math.round(s.heroHeight)}px)`);
    ok(s.color === 'rgb(255, 255, 255)', `${name}: the title is white on the image overlay (${s.color})`);
    ok(s.descriptionBelow !== false, `${name}: the description is below the hero, not over it`);
    ok(!s.scrolls, `${name}: no horizontal scroll`);
    if (width === 390) ok(s.firstCardTop !== null && s.firstCardTop < s.viewport, `phone: the product list starts in the first screen (first card at ${Math.round(s.firstCardTop)}px of ${s.viewport})`);
    await page.close();
  }

  const page = await open(WITHOUT, 390);
  const plain = await read(page);
  ok(!plain.hero && plain.h1.length === 1 && plain.h1[0].inHead, `without an image: no hero, the h1 stays in the page head (${JSON.stringify(plain.h1)})`);
  await page.close();
} finally {
  await clearCollectionImage('mock-outdoor').catch((error) => console.log(`  note  could not remove the image from mock-outdoor: ${error.message}`));
  await browser.close();
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
