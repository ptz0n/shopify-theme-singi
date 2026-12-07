#!/usr/bin/env node
/**
 * Tests the option rows of the product meta block (decision 050), plain HTML, no browser:
 *  - an option whose selected value is also a product tag (<option>-<value>, e.g. color-black) is a row showing the value as a link to
 *    /collections/all/<tag>; an option whose value has no tag has no row;
 *  - the row follows the selected variant (?variant=);
 *  - the tag list answers, lists the product, its canonical is itself, and tags joined with + (color-black+size-m) narrow it;
 *  - a product without the tag has no row.
 *
 *   npm run dev                  (in one terminal)
 *   npm run test:option-links    (in another)
 *
 * Needs the mock products (npm run mock:apply) and the app token in .env. mock-classic-tee carries the tags Color:Black, Color:Off-white,
 * Color:Moss, Size:S, Size:M and Size:L (mock-data.mjs); the test adds any that are missing for the run and removes only those it added.
 */
import { admin } from './lib/admin.mjs';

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
const get = async (path) => (await fetch(`${base}${path}`)).text();
const rows = (html) => {
  const meta = html.replace(/\s+/g, ' ').match(/<dl class="meta mono" data-swap="meta"[^>]*>(.*?)<\/dl>/)?.[1] ?? '';
  return [...meta.matchAll(/<dt>(.*?)<\/dt>\s*<dd>(.*?)<\/dd>/g)].map(([, label, value]) => ({ label, value }));
};
const link = (row) => row?.value.match(/<a href="([^"]*)">([^<]*)<\/a>/);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/* a tag list is built from the search index, which can lag a few seconds behind a tag change */
const listed = async (path, handle, wanted = true) => {
  let html = '';
  for (let i = 0; i < 20; i += 1) {
    html = await get(path);
    if (html.includes(`href="/products/${handle}`) === wanted) break;
    await sleep(2000);
  }
  return html;
};

const HANDLE = 'mock-classic-tee';
const TAGS = ['Color:Black', 'Color:Off-white', 'Color:Moss', 'Size:S', 'Size:M', 'Size:L'];
const QUERY = `query SingiOptions($handle: String!) {
  productByIdentifier(identifier: { handle: $handle }) {
    id
    tags
    variants(first: 20) { nodes { legacyResourceId selectedOptions { name value } } }
  }
}`;
const ADD = `mutation($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }`;
const REMOVE = `mutation($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { userErrors { message } } }`;

let product;
let added = [];
try {
  ({ productByIdentifier: product } = await admin(QUERY, { handle: HANDLE }));
  added = TAGS.filter((t) => !product.tags.includes(t));
  if (added.length) await admin(ADD, { id: product.id, tags: added });

  /* each option whose value is a tag is a row with a link to that tag's list */
  let first;
  for (let i = 0; i < 10; i += 1) {
    first = rows(await get(`/products/${HANDLE}`));
    if (first.some((r) => r.label === 'Color')) break;
    await sleep(2000);
  }
  const color = link(first.find((r) => r.label === 'Color'));
  const size = link(first.find((r) => r.label === 'Size'));
  ok(Boolean(color) && Boolean(size), 'Color and Size are rows with a link');
  ok(color?.[1] === `/collections/all/color-${color?.[2].toLowerCase()}`, `Color links to the tag's list (${color?.[1]})`);
  ok(size?.[1] === `/collections/all/size-${size?.[2].toLowerCase()}`, `Size links to the tag's list (${size?.[1]})`);
  ok(first.map((r) => r.label).join() === 'SKU,Type,Color,Size,Availability', `the rows are in order: ${first.map((r) => r.label).join()}`);

  /* the row follows the selected variant */
  const other = product.variants.nodes.find((v) => v.selectedOptions.find((o) => o.name === 'Color')?.value !== color?.[2]);
  const want = other.selectedOptions.find((o) => o.name === 'Color').value;
  const swapped = link(rows(await get(`/products/${HANDLE}?variant=${other.legacyResourceId}`)).find((r) => r.label === 'Color'));
  ok(
    swapped?.[2] === want && swapped?.[1] === `/collections/all/color-${want.toLowerCase().replace(/\s+/g, '-')}`,
    `Color follows the selected variant (${swapped?.[2]} against ${want})`,
  );

  /* a value without its tag has no row */
  await admin(REMOVE, { id: product.id, tags: ['Size:S', 'Size:M', 'Size:L'] });
  let noSize = [];
  for (let i = 0; i < 10; i += 1) {
    noSize = rows(await get(`/products/${HANDLE}`));
    if (!noSize.some((r) => r.label === 'Size')) break;
    await sleep(2000);
  }
  ok(!noSize.some((r) => r.label === 'Size') && noSize.some((r) => r.label === 'Color'), 'Size has no tag, so no row; Color keeps its row');
  await admin(ADD, { id: product.id, tags: ['Size:S', 'Size:M', 'Size:L'] });

  /* the lists */
  const one = await listed(color[1], HANDLE);
  ok(one.includes(`href="/products/${HANDLE}`), 'the tag list contains the product');
  ok(
    one.includes(`<link rel="canonical" href="https://`) && new RegExp(`<link rel="canonical" href="[^"]*${color[1]}">`).test(one),
    'the tag list is its own canonical (a real landing page)',
  );
  const both = await listed(`${color[1]}+size-m`, HANDLE);
  ok(both.includes(`href="/products/${HANDLE}`), 'tags joined with + (color + size-m) list the product');
  /* a combination that does not exist is not a page: Shopify redirects it to the unfiltered list */
  const missing = await fetch(`${base}${color[1]}+size-xl`, { redirect: 'manual' });
  ok(missing.status >= 300 && missing.status < 400, `a combination the product does not have redirects instead of listing it (${missing.status})`);

  /* a tag written in the hyphen form (color-black) is the same tag path as Color:Black: Shopify slugifies the colon to a hyphen */
  const shown = color[2];
  const written = `color-${shown.toLowerCase().replace(/\s+/g, '-')}`;
  const slug = written;
  const colonForm = `Color:${shown}`;
  await admin(REMOVE, { id: product.id, tags: [colonForm] });
  await admin(ADD, { id: product.id, tags: [written] });
  try {
    let colon;
    for (let i = 0; i < 10; i += 1) {
      colon = link(rows(await get(`/products/${HANDLE}`)).find((r) => r.label === 'Color'));
      if (colon) break;
      await sleep(2000);
    }
    ok(colon?.[1] === `/collections/all/${slug}`, `the tag ${written} gives the row and the address ${slug} (${colon?.[1]})`);
    const colonList = await listed(`/collections/all/${slug}`, HANDLE);
    ok(colonList.includes(`href="/products/${HANDLE}`), `/collections/all/${slug} lists the product tagged ${written}`);
  } finally {
    await admin(REMOVE, { id: product.id, tags: [written] });
    await admin(ADD, { id: product.id, tags: [colonForm] });
  }

  /* a product without the tags has no row */
  const hoodie = rows(await get('/products/mock-everyday-hoodie'));
  ok(!hoodie.some((r) => ['Color', 'Size'].includes(r.label)), 'a product without those tags has no option rows');
} catch (error) {
  failures += 1;
  console.log(`  FAIL  ${error.message}`);
} finally {
  /* put the tags back as they were */
  if (product && added.length) await admin(REMOVE, { id: product.id, tags: added }).catch(() => {});
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
