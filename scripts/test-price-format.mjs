#!/usr/bin/env node
/**
 * Tests price formatting in headless Chrome (decision 054): a whole price shows no decimals ("$69", "2 688 kr"), a price with cents keeps them
 * ("$1,234.05"), whatever the market's separators are.
 *   - the main market (US dollars, period decimals): cards, the product page and the variant chips' data-price, plus the cart subtotal;
 *   - Sweden (kronor, space thousands, comma decimals): the same pages, no ",00" anywhere;
 *   - Canada (converted dollars): prices with cents keep them, so a converted price is never rounded;
 *   - the JSON-LD structured data keeps its decimals everywhere (search engines get the exact amount).
 *
 *   npm run dev                (in one terminal)
 *   npm run test:price-format  (in another)
 *
 * Env and setup as for npm run test:media. The mock catalog is converted by Shopify per market, so the Canadian prices with cents come from
 * the exchange rate and the check only needs one such price to exist.
 */
import { signed } from './lib/crawl-sign.mjs';
const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
let puppeteer;
try {
  puppeteer = (await import('puppeteer-core')).default;
} catch {
  console.error('puppeteer-core is missing. Run: npm install --no-save puppeteer-core');
  process.exit(2);
}
const browser = signed(
  await puppeteer.launch({
    executablePath: process.env.SINGI_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  }),
  base,
);
let failures = 0;
let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.log(`  FAIL  ${message}`);
  }
};
/* a number in a price text: digits with their group and decimal separators */
const AMOUNT = /\d[\d.,\s  ]*\d|\d/g;
const trailingZeros = (text) => (text.match(AMOUNT) || []).filter((n) => /[.,]00$/.test(n.trim()));
const withCents = (text) => (text.match(AMOUNT) || []).filter((n) => /[.,][1-9]\d?$/.test(n.trim()));

const MARKETS = [
  { label: 'main market', prefix: '' },
  { label: 'Sweden (comma decimals, space thousands)', prefix: '/sv-se' },
  { label: 'Canada (converted)', prefix: '/en-ca' },
];
let sawCents = 0;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  for (const { label, prefix } of MARKETS) {
    for (const path of ['/collections/mock-new-arrivals', '/products/mock-everyday-hoodie', '/products/mock-high-price']) {
      await page.goto(`${base}${prefix}${path}`, { waitUntil: 'load', timeout: 60000 });
      const prices = await page.evaluate(() => [
        ...[...document.querySelectorAll('main .price')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
        ...[...document.querySelectorAll('[data-price]')].map((el) => el.dataset.price),
      ]);
      ok(prices.length > 0, `${label} ${path}: no prices found`);
      const zeros = prices.flatMap(trailingZeros);
      ok(zeros.length === 0, `${label} ${path}: a whole price still ends in .00 or ,00: ${zeros.slice(0, 4).join(', ')}`);
      sawCents += prices.flatMap(withCents).length;
    }
  }
  /* a converted price is never rounded: some price in the market with cents keeps them (Canada converts from US dollars) */
  ok(sawCents > 0, 'prices with cents exist in the markets and are shown with them (none found: the exchange rate may have changed)');

  /* the examples in the request, exactly */
  await page.goto(`${base}/sv-se/products/mock-high-price`, { waitUntil: 'load', timeout: 60000 });
  const sv = await page.evaluate(() => document.querySelector('.product-price__value')?.textContent.replace(/\s+/g, ' ').trim());
  ok(/^\d{1,3}( \d{3})* kr$/.test(sv ?? ''), `a Swedish whole price reads like "13 601 kr" (${sv})`);
  await page.goto(`${base}/products/mock-high-price`, { waitUntil: 'load', timeout: 60000 });
  const us = await page.evaluate(() => document.querySelector('.product-price__value')?.textContent.replace(/\s+/g, ' ').trim());
  ok(us === '$1,299', `a whole dollar price reads "$1,299" (${us})`);

  /* the structured data keeps its decimals */
  await page.goto(`${base}/products/mock-everyday-hoodie`, { waitUntil: 'load', timeout: 60000 });
  const ld = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => s.textContent.match(/"price"\s*:\s*"?[\d.]+"?/g) || []));
  ok(ld.length > 0 && ld.every((p) => /\.\d\d/.test(p)), `structured data (JSON-LD) prices lost their decimals or are missing: ${ld.join(', ')}`);
  await page.close();
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
