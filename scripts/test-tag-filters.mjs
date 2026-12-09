#!/usr/bin/env node
/**
 * Tests the collection page's tag filters, labels and SEO text (decision 051), plain HTML, no browser. It gives mock-classic-tee the tags
 * Color:Black, Color:Off-white, Color:Moss, Size:S, Size:M, Size:L and Strap material:Leather, creates entries of the metaobject tag (color,
 * color-black, color-moss, color-off-white) and of tag_page (all products with Color:Black, translated into Swedish; all products with
 * Color:Black and Size:M, English only), and runs `sync` on them; afterwards it removes what it added.
 *  - one filter group per tag prefix (the text before the first colon, so "Strap material" is one group), a link per value to the tag's list;
 *    the label and the swatch come from the entry, and a value or group with no entry shows as typed; labels are escaped;
 *  - choosing a value of another group joins the tags with +, choosing another value of the same group replaces it, the chosen one removes itself;
 *    the chips of the chosen tags remove one tag and keep the others;
 *  - a tag page whose entry has an SEO title in this language is indexable, with that title, description, heading and its own canonical; any other
 *    tag page, the same tag in another collection and the same page in a language with no SEO text are noindex; the page with no tags is as before;
 *  - sync sets the entry's handle (the collection and the sorted tags) and its alternates, one address per language that has the title;
 *  - the Swedish page shows the translated labels, title and heading.
 *
 *   npm run dev                  (in one terminal)
 *   npm run test:tag-filters     (in another)
 *
 * Needs the mock products (npm run mock:apply), the app token in .env and the language Swedish on the dev store. Shopify's list of a
 * collection's tags lags about two minutes behind a tag change, so the test waits for it (up to seven minutes) and is slow after a change.
 * The dev store's own automatic hreflang stays on, so the test checks the alternates as data and cannot show that a language is left out of the head.
 */
import { admin } from './lib/admin.mjs';
import { PAGE_TYPE, TYPE, defineDefinition, deleteEntry, listEntries, pageHandle, syncPages, translateEntry, upsertEntry, upsertPage } from './lib/tags.mjs';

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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = async (path) => (await fetch(`${base}${path}`)).text();
const flat = (html) => html.replace(/\s+/g, ' ');
/* poll until the page satisfies a condition (the tag list and translations take a while to reach the storefront) */
const until = async (path, condition, seconds = 420) => {
  let html = '';
  for (let i = 0; i < seconds / 5; i += 1) {
    html = flat(await get(path));
    if (condition(html)) break;
    await sleep(5000);
  }
  return html;
};
const hrefs = (html, className) =>
  [
    ...html.matchAll(
      new RegExp(`<a class="${className}[^"]*" href="([^"]*)"( aria-current="true")?><(?:span class="facet__swatch"[^>]*></span><)?span>([^<]*)</span>`, 'g'),
    ),
  ].map(([, href, current, label]) => ({ href, current: Boolean(current), label }));
const chips = (html) => [...html.matchAll(/<a class="chip" data-facet-link href="([^"]*)">([^<]*?) &times;<\/a>/g)].map(([, href, text]) => ({ href, text }));
const head = (html) => ({
  title: html.match(/<title>(.*?)<\/title>/)?.[1] ?? '',
  description: html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '',
  robots: html.match(/<meta name="robots" content="([^"]*)"/)?.[1] ?? '',
  canonical: html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '',
  h1: html.match(/<h1>(.*?)<\/h1>/)?.[1] ?? '',
});

const HANDLE = 'mock-classic-tee';
const TAGS = ['Color:Black', 'Color:Off-white', 'Color:Moss', 'Size:S', 'Size:M', 'Size:L', 'Strap material:Leather'];
const ENTRIES = [
  { handle: 'color', label: 'Colour' },
  { handle: 'color-black', label: 'Black', swatch: '#1a1a1a' },
  { handle: 'color-moss', label: 'Moss', swatch: '#5a6b3c' },
  { handle: 'color-off-white', label: 'Off <white> & cream' },
];
const PAGES = [
  {
    collection: 'all',
    tags: ['Color:Black'],
    title: 'Black organic cotton tees',
    description: 'Black tees in 240 gsm organic cotton & pre-washed.',
  },
  /* the tags in another order than Shopify's: the handle and the address sort them */
  { collection: 'all', tags: ['Size:M', 'Color:Black'], title: 'Black medium organic cotton tees', description: 'Black tees in size M.' },
];
const QUERY = 'query SingiTagTee($handle: String!) { productByIdentifier(identifier: { handle: $handle }) { id tags } }';
const ADD = 'mutation($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }';
const REMOVE = 'mutation($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { userErrors { message } } }';

let product;
let addedTags = [];
let kick;
let createdEntries = [];
let createdPages = [];
try {
  await defineDefinition({ apply: true, type: TYPE });
  await defineDefinition({ apply: true, type: PAGE_TYPE });
  ({ productByIdentifier: product } = await admin(QUERY, { handle: HANDLE }));
  addedTags = TAGS.filter((t) => !product.tags.includes(t));
  /* Shopify refreshes a collection's tag list when a tag that did not exist before appears, and otherwise can leave it stale for a long time (a group of
     tags that were all there already, removed and added again by another test, was missing for 16 minutes). A throwaway tag, new on every run and without a
     colon (so it is no filter group), starts the refresh; it is removed at the end. */
  kick = `kick-${Date.now()}`;
  await admin(ADD, { id: product.id, tags: [...addedTags, kick] });
  const existing = (await listEntries(TYPE)).map((e) => e.handle);
  createdEntries = ENTRIES.filter((e) => !existing.includes(e.handle)).map((e) => e.handle);
  for (const entry of ENTRIES) await upsertEntry(entry);
  const existingPages = (await listEntries(PAGE_TYPE)).map((e) => e.handle);
  for (const page of PAGES) {
    const handle = await upsertPage(page);
    if (!existingPages.includes(handle)) createdPages.push(handle);
  }
  const entries = Object.fromEntries((await listEntries(TYPE)).map((e) => [e.handle, e]));
  const pages = Object.fromEntries((await listEntries(PAGE_TYPE)).map((e) => [e.handle, e]));
  await translateEntry(entries.color.id, 'sv', { label: 'Färg' });
  await translateEntry(entries['color-black'].id, 'sv', { label: 'Svart' });
  await translateEntry(pages['all-color-black'].id, 'sv', {
    title: 'Svarta t-shirts i ekologisk bomull',
    description: 'Svarta t-shirts i 240 gsm ekologisk bomull.',
  });
  await syncPages({ apply: true });

  /* the filter groups of the collection, once the tag list has them */
  const all = await until('/collections/all', (h) => h.includes('facet-tag-strap-material') && h.includes('Off &lt;white&gt;') && h.includes('>Colour'));
  const groups = [...all.matchAll(/<details class="facet" name="facets" id="facet-tag-([^"]+)"><summary>\s*([^<]*?)\s*(?:<span|<\/summary>)/g)].map(([, id, label]) => ({
    id,
    label,
  }));
  const groupLabel = (id) => groups.find((g) => g.id === id)?.label;
  ok(groupLabel('color') === 'Colour', `Color is a group labelled by its entry: Colour (${groupLabel('color')})`);
  ok(groupLabel('size') === 'Size', `Size is a group with no entry, shown as typed (${groupLabel('size')})`);
  ok(groupLabel('strap-material') === 'Strap material', `a multi-word group is one group, split at the colon (${groupLabel('strap-material')})`);
  const colors = hrefs(all, 'facet__value facet__tag').filter((l) => /\/color-/.test(l.href));
  const byLabel = (list, label) => list.find((l) => l.label === label);
  ok(byLabel(colors, 'Black')?.href === '/collections/all/color-black', `Black links to its tag's list (${byLabel(colors, 'Black')?.href})`);
  ok(byLabel(colors, 'Moss')?.href === '/collections/all/color-moss', "Moss links to its tag's list");
  ok(
    colors.some((l) => l.label === 'Off &lt;white&gt; &amp; cream'),
    'a label from an entry is escaped',
  );
  ok(all.includes('class="facet__swatch" aria-hidden="true" style="background: #1a1a1a"'), 'the swatch of Black is a dot with its colour');
  ok(!all.includes('<span class="facet__swatch" aria-hidden="true" style="background: #5a6b3c"></span><span>Off'), 'a value with no swatch has no dot');
  ok(
    hrefs(all, 'facet__value facet__tag').some((l) => l.href === '/collections/all/strap-material-leather' && l.label === 'Leather'),
    'Leather links to /collections/all/strap-material-leather',
  );
  ok(!/<summary>\s*(Accessory|Premium|Snow)/.test(all) && !all.includes('facet-tag-new'), 'tags with no colon are not groups');
  ok(chips(all).length === 0, 'no chips without a chosen tag');

  /* one tag chosen */
  const black = await until('/collections/all/color-black', (h) => h.includes('facet-tag-size') && h.includes('<h1>Black organic cotton tees</h1>'));
  const links = hrefs(black, 'facet__value facet__tag');
  ok(byLabel(links, 'Black')?.current && byLabel(links, 'Black')?.href === '/collections/all', 'the chosen value is current and links to remove itself');
  ok(byLabel(links, 'Moss')?.href === '/collections/all/color-moss', 'another value of the same group replaces it');
  ok(byLabel(links, 'M')?.href === '/collections/all/color-black+size-m', 'a value of another group joins with +');
  ok(
    chips(black).some((c) => c.text === 'Colour: Black' && c.href === '/collections/all'),
    'the chip reads Colour: Black and removes it',
  );

  /* two tags chosen */
  const both = flat(await get('/collections/all/color-black+size-m'));
  const bothLinks = hrefs(both, 'facet__value facet__tag');
  ok(byLabel(bothLinks, 'Black')?.href === '/collections/all/size-m', 'with two chosen, removing one keeps the other');
  ok(
    byLabel(bothLinks, 'Moss')?.href === '/collections/all/size-m+color-moss' || byLabel(bothLinks, 'Moss')?.href === '/collections/all/color-moss+size-m',
    `replacing a value keeps the other group (${byLabel(bothLinks, 'Moss')?.href})`,
  );
  const bothChips = chips(both);
  ok(bothChips.length === 2 && bothChips.some((c) => c.text === 'Size: M' && c.href === '/collections/all/color-black'), 'two chips, each removes its own tag');

  /* the SEO of tag pages */
  const seo = head(black);
  ok(seo.title === 'Black organic cotton tees &ndash; Flapper', `an optimized tag page has the entry's title (${seo.title})`);
  ok(seo.description === 'Black tees in 240 gsm organic cotton &amp; pre-washed.', `and its description (${seo.description})`);
  ok(seo.h1 === 'Black organic cotton tees', `and its title as the heading (${seo.h1})`);
  ok(black.includes('<div class="prose muted">Black tees in 240 gsm organic cotton &amp; pre-washed.</div>'), 'and its description as the introduction');
  ok(seo.robots === '' && /\/collections\/all\/color-black$/.test(seo.canonical), `it is indexable and its own canonical (robots "${seo.robots}", ${seo.canonical})`);
  const moss = head(flat(await get('/collections/all/color-moss')));
  ok(
    moss.robots === 'noindex, follow' && moss.h1 === 'Products',
    `a tag page with no SEO title is noindex, follow, under the collection's heading (${moss.robots}, ${moss.h1})`,
  );
  /* the combination, optimized for English only: indexable with its own title, and one canonical whatever the order of the tags */
  const comboSeo = head(both);
  ok(
    comboSeo.robots === '' && comboSeo.h1 === 'Black medium organic cotton tees' && /\/collections\/all\/color-black\+size-m$/.test(comboSeo.canonical),
    `a combination with an entry is indexable, with its title and its canonical of the sorted tags (${comboSeo.h1}, ${comboSeo.canonical})`,
  );
  const reversed = await fetch(`${base}/collections/all/size-m+color-black`, { redirect: 'manual' });
  ok(
    reversed.status === 301 && reversed.headers.get('location')?.endsWith('/collections/all/color-black+size-m'),
    `Shopify sends the other order of the tags to the sorted one (${reversed.status})`,
  );
  const comboLarge = head(flat(await get('/collections/all/color-black+size-l')));
  ok(comboLarge.robots === 'noindex, follow', 'a combination with no entry is noindex, follow');
  const comboSv = head(flat(await get('/sv-se/collections/all/color-black+size-m')));
  ok(comboSv.robots === 'noindex, follow' && comboSv.h1 !== 'Black medium organic cotton tees', 'the same combination in a language with no SEO text is noindex, follow');
  /* the SEO text belongs to a collection and a tag: the same tag in another collection has none, so that page is not optimized by it */
  const other = head(flat(await get('/collections/mock-new-arrivals/color-black')));
  ok(
    other.robots === 'noindex, follow' && other.h1 === 'New Arrivals' && !other.title.includes('Black organic'),
    `the same tag in another collection is noindex under that collection's heading (${other.robots}, ${other.h1})`,
  );
  ok(head(all).robots === '' && head(all).h1 === 'Products', 'the collection with no tag is as before');

  /* sync: the handle and the addresses, one per language that has the title */
  const synced = Object.fromEntries((await listEntries(PAGE_TYPE)).map((e) => [e.handle, e]));
  const single = synced['all-color-black'];
  const alternateOf = (entry) => (entry?.hreflang_alternates ? JSON.parse(entry.hreflang_alternates) : []);
  ok(single && pageHandle(null, ['Color:Black']) === 'all-color-black', "the entry's handle is the collection and the sorted tags");
  ok(synced['all-color-black-size-m'], 'the tags of the second entry are sorted in its handle');
  const singleAlternates = alternateOf(single);
  ok(
    singleAlternates.some((a) => a.hreflang === 'sv-SE' && a.url.endsWith('/sv-se/collections/all/color-black')),
    'the alternates of the translated page include Swedish',
  );
  ok(singleAlternates.some((a) => a.hreflang === 'x-default') && singleAlternates.some((a) => a.hreflang === 'en'), 'and the default language and x-default');
  const comboAlternates = alternateOf(synced['all-color-black-size-m']);
  ok(
    comboAlternates.length > 0 && !comboAlternates.some((a) => a.hreflang === 'sv-SE' || a.hreflang === 'fr-CA'),
    'the alternates of the English-only page leave out the languages with no title',
  );

  /* the Swedish page */
  const sv = await until('/sv-se/collections/all/color-black', (h) => h.includes('Svarta t-shirts') && h.includes('Färg'), 180);
  const svLinks = hrefs(sv, 'facet__value facet__tag');
  ok(
    head(sv).title.startsWith('Svarta t-shirts i ekologisk bomull') && head(sv).h1 === 'Svarta t-shirts i ekologisk bomull',
    'the SEO title and heading are the translation',
  );
  ok(head(sv).description === 'Svarta t-shirts i 240 gsm ekologisk bomull.', 'the description is the translation');
  ok(sv.includes('<summary>Färg'), 'the group label is the translation');
  ok(
    head(sv).robots === '' && /\/sv-se\/collections\/all\/color-black$/.test(head(sv).canonical),
    `the translated page is indexable, with the Swedish address as its canonical (${head(sv).robots}, ${head(sv).canonical})`,
  );
  ok(
    byLabel(svLinks, 'Svart')?.href === '/sv-se/collections/all',
    `the value label is the translation, and the links keep the language path (${byLabel(svLinks, 'Svart')?.href})`,
  );
  ok(
    chips(sv).some((c) => c.text === 'Färg: Svart'),
    'the chip is the translation',
  );
} catch (error) {
  failures += 1;
  console.log(`  FAIL  ${error.message}`);
} finally {
  /* take away what the run added */
  try {
    if (product && (addedTags.length || kick)) await admin(REMOVE, { id: product.id, tags: [...addedTags, ...(kick ? [kick] : [])] });
    for (const e of await listEntries(TYPE)) if (createdEntries.includes(e.handle)) await deleteEntry(e.id);
    for (const e of await listEntries(PAGE_TYPE)) if (createdPages.includes(e.handle)) await deleteEntry(e.id);
  } catch (error) {
    console.log(`  note  the cleanup failed: ${error.message}`);
  }
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
