#!/usr/bin/env node
/**
 * One-time move of the dev store's data from the singi-prefixed names to the plain ones (decision 053): copies every value, checks the copy and,
 * only when asked, deletes the old definitions. Nothing is written without --apply, and nothing is deleted without --delete-old.
 *
 *   npm run siblings -- define --apply; npm run alternates -- define --apply; npm run stores -- define --apply     (the new definitions first)
 *   npm run migrate:names                       plan: what would be copied
 *   npm run migrate:names -- --apply            copy the values and the store entries, then verify the copy
 *   npm run migrate:names -- --delete-old       delete the old definitions (and their values), only if the copy verifies
 *
 * It also moves the tag_page field alternates to hreflang_alternates (decision 053).
 */
import { admin, domain, userErrors } from './lib/admin.mjs';

const apply = process.argv.includes('--apply');
const deleteOld = process.argv.includes('--delete-old');

/* [owner type, old namespace, old key, new namespace, new key] */
const MOVES = [
  ['PRODUCT', 'singi', 'color_siblings', 'custom', 'color_siblings'],
  ['PRODUCT', 'singi', 'color', 'custom', 'swatch'],
  ['PRODUCT', 'singi', 'color_name', 'custom', 'swatch_name'],
  ['PRODUCT', 'singi', 'alternates', 'custom', 'hreflang_alternates'],
  ['PRODUCT', 'singi', 'primary_collection', 'custom', 'primary_collection'],
  ['COLLECTION', 'singi', 'alternates', 'custom', 'hreflang_alternates'],
  ['COLLECTION', 'singi', 'parent_collection', 'custom', 'parent_collection'],
  ['PAGE', 'singi', 'alternates', 'custom', 'hreflang_alternates'],
  ['ARTICLE', 'singi', 'alternates', 'custom', 'hreflang_alternates'],
  ['SHOP', 'singi', 'alternates', 'custom', 'hreflang_alternates'],
];
const CONNECTION = { PRODUCT: 'products', COLLECTION: 'collections', PAGE: 'pages', ARTICLE: 'articles' };

const fields = (owner) =>
  MOVES.filter((m) => m[0] === owner)
    .map((m, i) => `o${i}: metafield(namespace: "${m[1]}", key: "${m[2]}") { value type }\n    n${i}: metafield(namespace: "${m[3]}", key: "${m[4]}") { value type }`)
    .join('\n    ');

/* every resource of a type, with the old and the new value of each of its moves */
const readOwner = async (owner) => {
  const moves = MOVES.filter((m) => m[0] === owner);
  if (owner === 'SHOP') {
    const { shop } = await admin(`{ shop { id ${fields(owner)} } }`);
    return [{ id: shop.id, label: 'the shop', values: shop }];
  }
  const rows = [];
  let after = null;
  do {
    const data = await admin(
      `query($after: String) { ${CONNECTION[owner]}(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id ${owner === 'PRODUCT' || owner === 'COLLECTION' ? 'handle' : 'title'} ${fields(owner)} } } }`,
      { after },
    );
    const page = data[CONNECTION[owner]];
    for (const node of page.nodes) rows.push({ id: node.id, label: node.handle ?? node.title, values: node });
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return rows.map((row) => ({ ...row, moves }));
};

const SET = 'mutation($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { field message code } } }';
let problems = 0;
let copied = 0;
let toCopy = 0;
console.log(`${apply ? 'Copying' : 'Plan for copying'} on ${domain}${apply ? '' : ' (add --apply to write)'}:`);

for (const owner of [...new Set(MOVES.map((m) => m[0]))]) {
  const moves = MOVES.filter((m) => m[0] === owner);
  const rows = await readOwner(owner);
  const writes = [];
  for (const row of rows) {
    moves.forEach((move, i) => {
      const old = row.values[`o${i}`];
      const current = row.values[`n${i}`];
      if (!old) return;
      if (current && current.value === old.value) return;
      writes.push({ ownerId: row.id, namespace: move[3], key: move[4], type: old.type, value: old.value, label: `${owner} ${row.label} ${move[1]}.${move[2]}` });
    });
  }
  toCopy += writes.length;
  console.log(`  ${owner.padEnd(10)} ${writes.length} value(s) to copy`);
  if (!apply) continue;
  for (let i = 0; i < writes.length; i += 25) {
    const batch = writes.slice(i, i + 25);
    const { metafieldsSet } = await admin(SET, { metafields: batch.map(({ ownerId, namespace, key, type, value }) => ({ ownerId, namespace, key, type, value })) });
    const errors = metafieldsSet.userErrors;
    if (errors.length) {
      problems += errors.length;
      for (const error of errors) console.log(`    error  ${error.message} (${error.code})`);
    } else copied += batch.length;
  }
}

/* the store entries: the old type singi_store to the type store, same handle and fields */
const OLD_TYPE = 'singi_store';
const NEW_TYPE = 'store';
const ENTRIES = `query($type: String!) { metaobjects(type: $type, first: 100) { nodes { id handle fields { key value } } } }`;
const oldEntries = (await admin(ENTRIES, { type: OLD_TYPE }).catch(() => ({ metaobjects: { nodes: [] } }))).metaobjects.nodes;
const newEntries = (await admin(ENTRIES, { type: NEW_TYPE }).catch(() => ({ metaobjects: { nodes: [] } }))).metaobjects.nodes;
const missing = oldEntries.filter((old) => !newEntries.some((entry) => entry.handle === old.handle));
console.log(
  `  ${'STORE'.padEnd(10)} ${missing.length} entr${missing.length === 1 ? 'y' : 'ies'} to copy (${oldEntries.length} of type ${OLD_TYPE}, ${newEntries.length} of type ${NEW_TYPE})`,
);
if (apply) {
  for (const old of missing) {
    const payload = await admin(
      'mutation($metaobject: MetaobjectCreateInput!) { metaobjectCreate(metaobject: $metaobject) { metaobject { id } userErrors { field message code } } }',
      { metaobject: { type: NEW_TYPE, handle: old.handle, fields: old.fields.filter((f) => f.value !== null).map((f) => ({ key: f.key, value: f.value })) } },
    );
    const errors = payload.metaobjectCreate.userErrors;
    if (errors.length) {
      problems += errors.length;
      for (const error of errors) console.log(`    error  ${old.handle}: ${error.message} (${error.code})`);
    } else copied += 1;
  }
}

/* the tag_page field alternates to hreflang_alternates: a metaobject field cannot be renamed, so the new field is added, the values copied and (with --delete-old) the old field removed */
const PAGE_TYPE = 'tag_page';
const PAGE_DEFINITION = 'query($type: String!) { metaobjectDefinitionByType(type: $type) { id fieldDefinitions { key } } }';
const pageDefinition = (await admin(PAGE_DEFINITION, { type: PAGE_TYPE })).metaobjectDefinitionByType;
const hasOldField = pageDefinition?.fieldDefinitions.some((f) => f.key === 'alternates');
const hasNewField = pageDefinition?.fieldDefinitions.some((f) => f.key === 'hreflang_alternates');
const PAGES = `query { metaobjects(type: "${PAGE_TYPE}", first: 250) { nodes { id handle old: field(key: "alternates") { value } current: field(key: "hreflang_alternates") { value } } } }`;
const pageValues = async () => (hasOldField ? (await admin(PAGES)).metaobjects.nodes : []);
console.log(`  ${'TAG PAGE'.padEnd(10)} field alternates: ${hasOldField ? 'present' : 'gone'}, hreflang_alternates: ${hasNewField ? 'present' : 'missing'}`);
if (apply && hasOldField && !hasNewField) {
  const payload = await admin(
    'mutation($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) { metaobjectDefinitionUpdate(id: $id, definition: $definition) { userErrors { message code } } }',
    {
      id: pageDefinition.id,
      definition: {
        fieldDefinitions: [
          {
            create: {
              key: 'hreflang_alternates',
              name: 'Hreflang alternates',
              type: 'json',
              description:
                'Written by npm run tags -- sync, do not edit: the address of this page in every language that has the title translated. Only those pages are indexable, and they are the hreflang of each other.',
            },
          },
        ],
      },
    },
  );
  const errors = payload.metaobjectDefinitionUpdate.userErrors;
  problems += errors.length;
  for (const error of errors) console.log(`    error  ${error.message} (${error.code})`);
}
if (apply && hasOldField) {
  for (const node of await pageValues()) {
    if (!node.old || node.current?.value === node.old.value) continue;
    const payload = await admin(
      'mutation($id: ID!, $metaobject: MetaobjectUpdateInput!) { metaobjectUpdate(id: $id, metaobject: $metaobject) { userErrors { message code } } }',
      { id: node.id, metaobject: { fields: [{ key: 'hreflang_alternates', value: node.old.value }] } },
    );
    const errors = payload.metaobjectUpdate.userErrors;
    problems += errors.length;
    for (const error of errors) console.log(`    error  ${node.handle}: ${error.message} (${error.code})`);
    if (!errors.length) copied += 1;
  }
}

/* verify: every old value has an equal new one, and every old entry a new one with the same fields */
let unverified = 0;
for (const owner of [...new Set(MOVES.map((m) => m[0]))]) {
  const moves = MOVES.filter((m) => m[0] === owner);
  for (const row of await readOwner(owner)) {
    moves.forEach((move, i) => {
      const old = row.values[`o${i}`];
      const current = row.values[`n${i}`];
      if (old && (!current || current.value !== old.value)) unverified += 1;
    });
  }
}
for (const node of await pageValues()) if (node.old && node.current?.value !== node.old.value) unverified += 1;
const verifiedEntries = (await admin(ENTRIES, { type: NEW_TYPE }).catch(() => ({ metaobjects: { nodes: [] } }))).metaobjects.nodes;
for (const old of oldEntries) {
  const entry = verifiedEntries.find((e) => e.handle === old.handle);
  const same = entry && old.fields.every((f) => (entry.fields.find((g) => g.key === f.key)?.value ?? null) === f.value);
  if (!same) unverified += 1;
}
console.log(unverified ? `${unverified} value(s) or entr${unverified === 1 ? 'y' : 'ies'} not copied yet.` : 'Every old value and entry has an equal new one.');
if (apply) console.log(`Copied ${copied} of ${toCopy} value(s) and ${missing.length} entr${missing.length === 1 ? 'y' : 'ies'}; ${problems} error(s).`);

if (deleteOld) {
  if (unverified || problems) {
    console.log('Not deleting the old definitions: the copy does not verify.');
    process.exit(1);
  }
  const DEFINITIONS = 'query($owner: MetafieldOwnerType!) { metafieldDefinitions(ownerType: $owner, namespace: "singi", first: 50) { nodes { id key } } }';
  const DELETE = 'mutation($id: ID!) { metafieldDefinitionDelete(id: $id, deleteAllAssociatedMetafields: true) { deletedDefinitionId userErrors { field message } } }';
  for (const owner of [...new Set(MOVES.map((m) => m[0]))]) {
    for (const definition of (await admin(DEFINITIONS, { owner })).metafieldDefinitions.nodes) {
      const errors = userErrors(await admin(DELETE, { id: definition.id })).join('; ');
      console.log(`  ${errors ? 'error' : 'deleted'}  ${owner} singi.${definition.key}${errors ? ` ${errors}` : ''}`);
    }
  }
  if (hasOldField) {
    const payload = await admin(
      'mutation($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) { metaobjectDefinitionUpdate(id: $id, definition: $definition) { userErrors { message code } } }',
      { id: pageDefinition.id, definition: { fieldDefinitions: [{ delete: { key: 'alternates' } }] } },
    );
    console.log(`  ${payload.metaobjectDefinitionUpdate.userErrors.length ? 'error' : 'deleted'}  tag_page field alternates`);
  }
  const { metaobjectDefinitionByType: old } = await admin('query($type: String!) { metaobjectDefinitionByType(type: $type) { id } }', { type: OLD_TYPE });
  if (old) {
    const payload = await admin('mutation($id: ID!) { metaobjectDefinitionDelete(id: $id) { deletedId userErrors { message } } }', { id: old.id });
    console.log(`  ${payload.metaobjectDefinitionDelete.userErrors.length ? 'error' : 'deleted'}  metaobject type ${OLD_TYPE}`);
  }
}
process.exit(unverified && apply ? 1 : 0);
