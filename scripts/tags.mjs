#!/usr/bin/env node
/**
 * Maintains the tag labels (metaobject tag) and the SEO text of tag pages (metaobject tag_page) that the collection filters and tag pages
 * read, on the dev store with the custom app token from `.env`
 * (docs/decisions/051-tag-filters-group-by-the-colon-and-labels-come-from-metaobjects.md).
 * Needs the scopes read/write_metaobject_definitions, read/write_metaobjects, read_products and the translation scopes.
 *
 *   npm run tags -- define [--apply]      create both metaobject definitions
 *   npm run tags -- list                  show the entries of both types
 *   npm run tags -- check                 report entries that change nothing, double pages, or SEO text of a poor length (exit 1 on an error)
 *   npm run tags -- sync [--apply]       set every tag page entry's handle (collection id + sorted tags) and its alternates (the page's address in each
 *                                         language that has the title translated); run it after adding, changing or translating an entry
 *   npm run tags -- mock --apply          create the mock entries (Colour, Black with a swatch, and the SEO text of /collections/all/color-black)
 *   npm run tags -- clear --apply         delete every entry of both types
 *
 * The merchant creates real entries in the admin (Content > Metaobjects > Tag, Tag page).
 */
import { domain } from './lib/admin.mjs';
import { PAGE_TYPE, TYPE, checkEntries, defineDefinition, deleteEntry, listEntries, syncPages, upsertEntry, upsertPage } from './lib/tags.mjs';

const [command, ...rest] = process.argv.slice(2);
const apply = rest.includes('--apply');

const MOCK_TAGS = [
  { handle: 'color', label: 'Colour' },
  { handle: 'color-black', label: 'Black', swatch: '#1a1a1a' },
  { handle: 'color-moss', label: 'Moss', swatch: '#5a6b3c' },
];
const MOCK_PAGES = [
  {
    collection: 'all',
    tags: ['Color:Black'],
    title: 'Black organic cotton tees | Singi',
    description: 'Black tees in 240 gsm organic cotton, pre-washed and cut for a relaxed fit. Made to last the whole of the Kungsleden.',
  },
];

try {
  if (command === 'define') {
    for (const type of [TYPE, PAGE_TYPE]) {
      console.log(`${apply ? 'Defining' : 'Plan for'} ${type} on ${domain}${apply ? '' : ' (add --apply to create)'}: ${await defineDefinition({ apply, type })}`);
    }
  } else if (command === 'list') {
    const tags = await listEntries(TYPE);
    console.log(`${tags.length} tag entries on ${domain}:`);
    for (const e of tags) console.log(`  ${e.handle.padEnd(24)} ${(e.label ?? '').padEnd(14)} ${e.swatch ?? ''}`);
    const pages = await listEntries(PAGE_TYPE);
    console.log(`${pages.length} tag page entries:`);
    for (const e of pages) console.log(`  ${e.handle.padEnd(32)} ${e.tags.join(' + ').padEnd(28)} ${e.title ?? ''}`);
  } else if (command === 'check') {
    const findings = checkEntries(await listEntries(TYPE), await listEntries(PAGE_TYPE));
    for (const f of findings) console.log(`  ${f.level.padEnd(5)} ${f.handle}: ${f.message}`);
    const errors = findings.filter((f) => f.level === 'error').length;
    console.log(errors ? `\n${errors} error(s).` : '\nNo errors.');
    process.exit(errors ? 1 : 0);
  } else if (command === 'sync') {
    const changes = await syncPages({ apply });
    for (const c of changes) console.log(`  ${c.from} -> ${c.handle}  [${c.languages || 'no language'}]`);
    console.log(`${changes.length} ${apply ? 'updated' : 'to update (add --apply)'} on ${domain}.`);
  } else if (command === 'mock') {
    console.log(
      `${apply ? 'Creating' : 'Would create'} ${MOCK_TAGS.length} tag and ${MOCK_PAGES.length} tag page mock entries on ${domain}${apply ? '' : ' (add --apply)'}.`,
    );
    if (apply) {
      for (const entry of MOCK_TAGS) await upsertEntry(entry);
      for (const page of MOCK_PAGES) await upsertPage(page);
    }
  } else if (command === 'clear') {
    const entries = [...(await listEntries(TYPE)), ...(await listEntries(PAGE_TYPE))];
    console.log(`${apply ? 'Deleting' : 'Would delete'} ${entries.length} entries on ${domain}${apply ? '' : ' (add --apply)'}.`);
    if (apply) for (const e of entries) await deleteEntry(e.id);
  } else {
    console.log('Usage: npm run tags -- <define|list|check|sync|mock|clear> [--apply]\nSee the header of scripts/tags.mjs.');
    process.exit(command ? 2 : 0);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
