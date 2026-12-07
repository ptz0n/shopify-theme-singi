#!/usr/bin/env node
/**
 * Tests price formatting (decision 054) from the server-rendered HTML, with no browser: every price is in the markup. A whole price shows no decimals ("$69", "2 688 kr"), a price with cents keeps them
 * ("$1,234.05"), whatever the market's separators are.
 *   - the main market (US dollars, period decimals): cards, the product page and the variant chips' data-price;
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
const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
let failures = 0;
let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.log(`  FAIL  ${message}`);
  }
};
const get = (path) => fetch(`${base}${path}`).then((response) => response.text());
const decode = (text) =>
  text
    .replace(/&nbsp;|\u00a0|\u202f/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
/* every displayed price of the page: the text of each .price element and each variant chip's data-price */
const pricesOf = (html) => [
  ...[...html.matchAll(/<(?:div|span)[^>]*class="price mono[^"]*"[^>]*>([\s\S]*?)<\/(?:div)>/g)].map((m) => decode(m[1].replace(/<[^>]*>/g, ' '))),
  ...[...html.matchAll(/data-price="([^"]*)"/g)].map((m) => decode(m[1])),
];
/* a number in a price text: digits with their group and decimal separators */
const AMOUNT = /\d[\d.,\s]*\d|\d/g;
const trailingZeros = (text) => (text.match(AMOUNT) || []).filter((n) => /[.,]00$/.test(n.trim()));
const withCents = (text) => (text.match(AMOUNT) || []).filter((n) => /[.,][1-9]\d?$/.test(n.trim()));

const MARKETS = [
  { label: 'main market', prefix: '' },
  { label: 'Sweden (comma decimals, space thousands)', prefix: '/sv-se' },
  { label: 'Canada (converted)', prefix: '/en-ca' },
];
let sawCents = 0;

try {
  for (const { label, prefix } of MARKETS) {
    for (const path of ['/collections/mock-new-arrivals', '/products/mock-everyday-hoodie', '/products/mock-high-price']) {
      const prices = pricesOf(await get(`${prefix}${path}`));
      ok(prices.length > 0, `${label} ${path}: no prices found`);
      const zeros = prices.flatMap(trailingZeros);
      ok(zeros.length === 0, `${label} ${path}: a whole price still ends in .00 or ,00: ${zeros.slice(0, 4).join(', ')}`);
      sawCents += prices.flatMap(withCents).length;
    }
  }
  /* a converted price is never rounded: some price in the markets with cents keeps them (Canada converts from US dollars) */
  ok(sawCents > 0, 'prices with cents exist in the markets and are shown with them (none found: the exchange rate may have changed)');

  /* the examples in the request, exactly */
  const sv = pricesOf(await get('/sv-se/products/mock-high-price'))[0];
  ok(/^\d{1,3}( \d{3})* kr$/.test(sv ?? ''), `a Swedish whole price reads like "13 601 kr" (${sv})`);
  const us = pricesOf(await get('/products/mock-high-price'))[0];
  ok(us === '$1,299', `a whole dollar price reads "$1,299" (${us})`);

  /* the structured data keeps its decimals */
  const html = await get('/products/mock-everyday-hoodie');
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => m[1].match(/"price"\s*:\s*"?[\d.]+"?/g) || []);
  ok(ld.length > 0 && ld.every((p) => /\.\d\d/.test(p)), `structured data (JSON-LD) prices lost their decimals or are missing: ${ld.join(', ')}`);
} catch (error) {
  failures += 1;
  console.log(`  FAIL  ${error.message}`);
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
