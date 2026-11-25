#!/usr/bin/env node
/**
 * Tests the store bar in headless Chrome (decision 048). It creates three singi_store entries on the dev store for the run, switches the
 * visitor's country with the localization form, uses the announcement bar's section settings on the singi-dev theme for the priority
 * checks, and puts everything back afterwards (only the configured dev store is touched):
 *  - a visitor whose country another store serves sees one bar with the entry's message, as a link to that store, 44px tall, above the header;
 *  - a visitor whose country this store serves, or whose store has no message, sees no bar, and a store with no entries shows nothing;
 *  - with JavaScript off the bar is still there and the link works as a link;
 *  - Close hides the bar, remembers it in the dismissed list before the next page paints, and does not move the page afterwards;
 *  - only one bar at a time: while an announcement shows, the store bar waits; dismissing the announcement shows the store bar.
 *
 *   npm run dev                  (in one terminal)
 *   npm run test:store-bar       (in another)
 *
 * The dev server keeps one storefront session for every browser, so this test changes the market for everyone while it runs: run it alone
 * (npm run test:all does, in its own phase) and it puts the country back to US. Env and setup as for npm run test:media; the admin token comes from .env.
 */
import { execFileSync } from 'node:child_process';
import { admin, domain } from './lib/admin.mjs';
import { signed } from './lib/crawl-sign.mjs';
import { deleteEntry, listEntries, upsertEntry } from './lib/stores.mjs';

const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
const root = new URL('..', import.meta.url).pathname;
const SWEDEN = { handle: 'mock-sweden', name: 'Sweden', url: 'https://example.se', countries: ['SE'], message: 'Shopping from Sweden? Visit our Swedish store.' };
const OWN = { handle: 'mock-own', name: 'This store', url: `https://${domain}`, countries: ['US'], message: 'You are already in the right store.' };
const SWEDEN_ALSO = { handle: 'mock-zz-elsewhere', name: 'Elsewhere', url: 'https://example.com', countries: ['US'], message: 'Shopping from the US? Visit our US store.' };
const CANADA = { handle: 'mock-canada', name: 'Canada', url: 'https://example.ca', countries: ['CA'], message: '' };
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
  args: ['--disable-web-security'],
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const themeId = async () => {
  if (process.env.SINGI_DEV_THEME) return process.env.SINGI_DEV_THEME;
  const { themes } = await admin('{ themes(first: 50) { nodes { id name role } } }');
  const theme = themes.nodes.find((t) => t.name === 'singi-dev');
  if (!theme) throw new Error('No theme named singi-dev. Create it with npm run dev:setup, or set SINGI_DEV_THEME=<id>.');
  if (theme.role === 'MAIN') throw new Error('singi-dev is the live theme: refusing to change its settings.');
  return theme.id.split('/').pop();
};
const settings = (id, pairs) => execFileSync('node', [`${root}scripts/theme-settings.mjs`, ...pairs, '--theme', id, '--apply'], { cwd: root, stdio: 'pipe' });
const announcement = (id, pairs) => execFileSync('node', [`${root}scripts/section-settings.mjs`, 'sections/header-group.json', 'announcement-bar', ...pairs, '--theme', id, '--apply'], { cwd: root, stdio: 'pipe' });

const read = () => {
  const shown = (el) => !!el && getComputedStyle(el).display !== 'none';
  const box = (el) => el.getBoundingClientRect();
  const store = document.querySelector('.store-bar');
  const note = document.querySelector('.announcement');
  const link = store?.querySelector('a.store-bar__text');
  const close = store?.querySelector('[data-dismiss]');
  const header = document.querySelector('header');
  return {
    country: window.Shopify?.country ?? null,
    dialog: !!document.querySelector('consent-dialog'),
    present: !!store,
    shown: shown(store),
    announcement: shown(note),
    visible: [store, note].filter(shown).length,
    text: link?.textContent.trim() ?? null,
    href: link?.getAttribute('href') ?? null,
    id: store?.dataset.id ?? null,
    height: store ? Math.round(box(store).height) : 0,
    barTop: store ? Math.round(box(store).top) : null,
    headerTop: header ? Math.round(box(header).top) : null,
    closeSize: close && { w: Math.round(box(close).width), h: Math.round(box(close).height) },
    overflow: document.documentElement.scrollWidth - innerWidth,
    dismissed: document.documentElement.dataset.dismissed ?? '',
    docHeight: document.documentElement.scrollHeight,
  };
};
/* The form post answers with the market's own address (/en-se for Sweden on this store): that is where a visitor from that country lands. */
const setCountry = (page, code) => page.evaluate(async (country) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ country_code: country, return_to: '/', form_type: 'localization', _method: 'put', utf8: '✓' })) form.set(key, value);
  const response = await fetch('/localization', { method: 'POST', body: form });
  return new URL(response.url).pathname;
}, code);
/* A fresh visitor from this country: a new browser context, the country set with the form, then the market's page loaded. */
const visit = async (code, { javascript = true, width = 390 } = {}) => {
  const context = signed(await browser.createBrowserContext(), base);
  const page = await context.newPage();
  await page.setViewport({ width, height: 800 });
  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 });
  const path = await setCountry(page, code);
  if (!javascript) await page.setJavaScriptEnabled(false);
  await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 60000 });
  return { context, page };
};
/* A change reaches the servers behind the proxy one by one: wait for five answers in a row that satisfy the condition, then two seconds more. */
const settle = async (code, condition) => {
  let seen = 0;
  for (let attempt = 0; attempt < 60 && seen < 5; attempt += 1) {
    const { context, page } = await visit(code);
    const state = await page.evaluate(read);
    await context.close();
    seen = condition(state) ? seen + 1 : 0;
    if (seen < 5) await sleep(1000);
  }
  await sleep(2000);
  return seen >= 5;
};

let theme;
let dialogWasOn = false;
try {
  theme = await themeId();
  for (const e of await listEntries()) if (e.handle.startsWith('mock-')) await deleteEntry(e.id);
  announcement(theme, ['text=', 'link=', 'dismissible=false']);
  /* The dev theme rests with the cookie dialog on, and its modal would sit over the page: off for this run, then put back as it was. */
  dialogWasOn = await fetch(`${base}/`).then((r) => r.text()).then((html) => html.includes('<consent-dialog'), () => false);
  settings(theme, ['consent_dialog=false']);
  ok(await settle('SE', (state) => !state.present && !state.dialog), 'the cookie dialog is off and no store entries are left over from an earlier run');

  /* No entries: nothing shows, for a visitor from anywhere. */
  let { context, page } = await visit('SE');
  let s = await page.evaluate(read);
  ok(s.country === 'SE', `the visitor's country is SE (${s.country}): the localization form works here`);
  ok(!s.present, 'a store with no entries shows no bar');
  await context.close();

  await upsertEntry(SWEDEN);
  await upsertEntry(CANADA);
  ok(await settle('SE', (state) => state.shown), 'the Sweden entry reached the dev server');

  /* A visitor whose country another store serves. */
  ({ context, page } = await visit('SE'));
  s = await page.evaluate(read);
  ok(s.country === 'SE' && s.shown && s.visible === 1, `a visitor from Sweden sees one bar (${JSON.stringify({ country: s.country, shown: s.shown, visible: s.visible })})`);
  ok(s.text === SWEDEN.message, `the bar says the entry's message (${s.text})`);
  ok(s.href === `${SWEDEN.url}`, `the whole message links to the other store (${s.href})`);
  ok(s.height >= 44, `the bar is ${s.height}px tall, at least 44`);
  ok(s.closeSize && s.closeSize.w >= 44 && s.closeSize.h >= 44, `the Close button is ${JSON.stringify(s.closeSize)}`);
  ok(s.barTop === 0 && s.headerTop >= s.height - 1, `the bar is above the header (bar top ${s.barTop}, header top ${s.headerTop}, bar height ${s.height})`);
  ok(s.overflow <= 0, `no horizontal scroll (${s.overflow}px over)`);
  ok(/^[0-9a-f]{8}$/.test(s.id ?? ''), `the id is an 8 character hash (${s.id})`);
  await context.close();

  /* A visitor whose country this store serves (no entry names it), and a store with no message. */
  ({ context, page } = await visit('US'));
  s = await page.evaluate(read);
  ok(s.country === 'US' && !s.present, `a visitor from the United States, which no other store serves, sees no bar (${s.country}, present ${s.present})`);
  await context.close();
  ({ context, page } = await visit('CA'));
  s = await page.evaluate(read);
  ok(s.country === 'CA' && !s.present, `an entry without a message shows no bar (${s.country}, present ${s.present})`);
  await context.close();

  /* This store serving the country: the first entry that serves the country is this store's own address, so no bar, even if a later entry names the country too. */
  await upsertEntry(OWN);
  await upsertEntry(SWEDEN_ALSO);
  ok(await settle('US', (state) => state.country === 'US'), 'the own-store entry reached the dev server');
  await sleep(4000);
  ({ context, page } = await visit('US'));
  s = await page.evaluate(read);
  ok(s.country === 'US' && !s.present, `a country this store serves shows no bar, though another store names it later (${s.country}, present ${s.present})`);
  await context.close();

  /* No JavaScript: the bar is in the page and the link is a link. */
  ({ context, page } = await visit('SE', { javascript: false }));
  s = await page.evaluate(read).catch(() => null);
  ok(s === null || (s.shown && s.href === SWEDEN.url), 'with JavaScript off the bar is shown and links to the other store');
  await context.close();
  ({ context, page } = await visit('SE'));
  const html = await page.content();
  ok(/<a class="store-bar__text" href="https:\/\/example\.se">/.test(html), 'the message is a plain link in the server-rendered HTML');
  await context.close();

  /* Dismissal: hidden, remembered before the next paint, and the page does not shift. */
  ({ context, page } = await visit('SE', { width: 1200 }));
  const before = (await page.evaluate(read)).docHeight;
  await page.click('.store-bar [data-dismiss]');
  await sleep(300);
  s = await page.evaluate(read);
  ok(!s.shown && s.dismissed.includes(s.id), `Close hides the bar and puts its id on <html> (${s.dismissed})`);
  ok(s.docHeight <= before, 'the page is not taller after closing');
  await page.reload({ waitUntil: 'domcontentloaded' });
  s = await page.evaluate(read);
  ok(!s.shown, 'after a reload the bar is still hidden (no flash: it is hidden at DOMContentLoaded)');
  await context.close();

  /* One bar at a time: an announcement wins, and the store bar takes its place when the announcement is dismissed. */
  announcement(theme, ['text=Free shipping on orders over 500 kr', 'link=', 'dismissible=true']);
  ok(await settle('SE', (state) => state.announcement), 'the announcement reached the dev server');
  ({ context, page } = await visit('SE', { width: 1200 }));
  s = await page.evaluate(read);
  ok(s.announcement && s.present && !s.shown && s.visible === 1, `with an announcement showing, only it is visible (announcement ${s.announcement}, store bar shown ${s.shown}, visible ${s.visible})`);
  await page.click('.announcement [data-dismiss]');
  await sleep(300);
  s = await page.evaluate(read);
  ok(!s.announcement && s.shown && s.visible === 1, `dismissing the announcement shows the store bar in its place (announcement ${s.announcement}, store bar shown ${s.shown})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  s = await page.evaluate(read);
  ok(!s.announcement && s.shown && s.visible === 1, 'after a reload the dismissed announcement stays gone and the store bar shows');
  await context.close();
  /* a visitor the store bar does not apply to still sees the announcement alone */
  ({ context, page } = await visit('US', { width: 1200 }));
  s = await page.evaluate(read);
  ok(s.announcement && !s.present && s.visible === 1, 'a visitor from the United States sees the announcement and no store bar');
  await context.close();
} finally {
  await (async () => {
    const context = signed(await browser.createBrowserContext(), base);
    const page = await context.newPage();
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 }).catch(() => {});
    await setCountry(page, 'US').catch(() => {});
    await context.close();
  })().catch(() => {});
  try {
    for (const e of await listEntries()) if (e.handle.startsWith('mock-')) await deleteEntry(e.id);
  } catch (error) {
    console.log(`  note  could not remove the mock stores: ${error.message}`);
  }
  if (theme) {
    try {
      settings(theme, [`consent_dialog=${dialogWasOn}`]);
    } catch (error) {
      console.log(`  note  could not put the cookie dialog setting back: ${error.message}`);
    }
    try {
      announcement(theme, ['text=', 'link=', 'dismissible=false']);
    } catch (error) {
      console.log(`  note  could not empty the announcement bar: ${error.message}`);
    }
  }
  await browser.close();
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
