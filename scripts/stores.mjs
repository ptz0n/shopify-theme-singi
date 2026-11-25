#!/usr/bin/env node
/**
 * Maintains the stores of one business (the singi_store metaobject the store bar reads) on the dev store with the
 * custom app token from `.env` (docs/decisions/048-the-store-bar-suggests-another-store-from-the-resolved-country.md).
 * Needs the scopes read/write_metaobject_definitions and read/write_metaobjects.
 *
 *   npm run stores -- define [--apply]      create the metaobject definition singi_store
 *   npm run stores -- list                  show the entries
 *   npm run stores -- check                 report entries with missing fields, overlapping countries or odd values (exit 1 on an error)
 *   npm run stores -- clear --apply         delete every entry
 *
 * The merchant creates real entries in the admin (Content > Metaobjects > Store), one per store, this one included.
 * Run `define` once on every store of the business, then add the same entries on each.
 */
import { domain } from './lib/admin.mjs';
import { checkEntries, defineDefinition, deleteEntry, listEntries } from './lib/stores.mjs';

const [command, ...rest] = process.argv.slice(2);
const apply = rest.includes('--apply');

try {
  if (command === 'define') {
    console.log(`${apply ? 'Defining' : 'Plan for'} singi_store on ${domain}${apply ? '' : ' (add --apply to create)'}: ${await defineDefinition({ apply })}`);
  } else if (command === 'list') {
    const entries = await listEntries();
    console.log(`${entries.length} entries on ${domain}:`);
    for (const e of entries) console.log(`  ${e.handle.padEnd(14)} ${(e.name ?? '(no name)').padEnd(14)} ${(e.url ?? '(no address)').padEnd(28)} ${e.countries.join(',').padEnd(12)} ${e.message ? 'message ok' : 'NO MESSAGE'}${e.x_default === 'true' ? '  x-default' : ''}`);
  } else if (command === 'check') {
    const findings = checkEntries(await listEntries());
    for (const f of findings) console.log(`  ${f.level.padEnd(5)} ${f.handle}: ${f.message}`);
    const errors = findings.filter((f) => f.level === 'error').length;
    console.log(errors ? `\n${errors} error(s).` : '\nNo errors.');
    process.exit(errors ? 1 : 0);
  } else if (command === 'clear') {
    const entries = await listEntries();
    console.log(`${apply ? 'Deleting' : 'Would delete'} ${entries.length} entries on ${domain}${apply ? '' : ' (add --apply)'}.`);
    if (apply) for (const e of entries) await deleteEntry(e.id);
  } else {
    console.log('Usage: npm run stores -- <define|list|check|clear> [--apply]\nSee the header of scripts/stores.mjs.');
    process.exit(command ? 2 : 0);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
