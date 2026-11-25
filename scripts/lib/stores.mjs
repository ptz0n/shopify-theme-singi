/**
 * The stores of one business as a metaobject, for the cross-store suggestion bar
 * (docs/decisions/048-the-store-bar-suggests-another-store-from-the-resolved-country.md):
 *
 *   metaobject type singi_store (storefront public read), one entry per store, this one included
 *     name       single_line_text_field   required, "Sweden" (translate it with Translate & Adapt)
 *     url        url                      required, the store's base address, https://example.se
 *     countries  list.single_line_text_field   required, the ISO 3166-1 alpha-2 codes the store serves (SE, NO)
 *     message    single_line_text_field   the suggestion, written for that store's visitors; no message, no bar
 *     x_default  boolean                  the store hreflang x-default points to (at most one)
 *
 * Used by scripts/stores.mjs and scripts/test-store-bar.mjs. The GraphQL follows scripts/lib/badges.mjs.
 */
import { admin, userErrors } from './admin.mjs';

export const TYPE = 'singi_store';
const FIELDS = ['name', 'url', 'countries', 'message', 'x_default'];

const BY_TYPE = 'query SingiStoreDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id type name displayNameKey fieldDefinitions { key } } }';
const DEFINE = `mutation SingiStoreDefine($definition: MetaobjectDefinitionCreateInput!) {
  metaobjectDefinitionCreate(definition: $definition) { metaobjectDefinition { id type } userErrors { field message code } }
}`;
const UPDATE = `mutation SingiStoreUpdate($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
  metaobjectDefinitionUpdate(id: $id, definition: $definition) { metaobjectDefinition { id displayNameKey } userErrors { field message code } }
}`;
const LIST = 'query SingiStores($type: String!) { metaobjects(type: $type, first: 100) { nodes { id handle fields { key value } } } }';
const UPSERT = `mutation SingiStoreUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
  metaobjectUpsert(handle: $handle, metaobject: $metaobject) { metaobject { id handle } userErrors { field message code } }
}`;
const DELETE = 'mutation SingiStoreDelete($id: ID!) { metaobjectDelete(id: $id) { deletedId userErrors { field message code } } }';

const fail = (payload, label) => {
  const errors = userErrors(payload);
  if (errors.length) throw new Error(`${label}: ${errors.join('; ')}`);
};

export const defineDefinition = async ({ apply }) => {
  const { metaobjectDefinitionByType: existing } = await admin(BY_TYPE, { type: TYPE });
  if (existing) {
    const have = existing.fieldDefinitions.map((f) => f.key);
    const missing = FIELDS.filter((key) => !have.includes(key));
    if (missing.length) return `exists, but is not this definition (no field ${missing.join(', ')}): another app or theme owns the type ${TYPE}`;
    if (existing.displayNameKey === 'name') return 'exists';
    if (!apply) return 'exists, would set the display name to the name';
    fail(await admin(UPDATE, { id: existing.id, definition: { displayNameKey: 'name' } }), 'display name');
    return 'exists, display name set to the name';
  }
  if (!apply) return 'would create';
  fail(
    await admin(DEFINE, {
      definition: {
        type: TYPE,
        name: 'Store',
        displayNameKey: 'name',
        description:
          'The stores of this business and the countries each one serves. A visitor whose country belongs to another store sees a bar that suggests it. Add one entry per store, this store included.',
        access: { storefront: 'PUBLIC_READ' },
        fieldDefinitions: [
          { key: 'name', name: 'Name', type: 'single_line_text_field', required: true, description: 'The store, as a visitor knows it: Sweden.' },
          { key: 'url', name: 'Address', type: 'url', required: true, description: "The store's base address: https://example.se" },
          {
            key: 'countries',
            name: 'Countries',
            type: 'list.single_line_text_field',
            required: true,
            description: 'Two-letter country codes this store serves, for example SE and NO.',
          },
          {
            key: 'message',
            name: 'Message',
            type: 'single_line_text_field',
            description: 'One short sentence for visitors from these countries, for example: Shopping from Sweden? Visit our Swedish store. No message, no bar.',
          },
          { key: 'x_default', name: 'Default store', type: 'boolean', description: 'The store hreflang x-default points to. At most one.' },
        ],
      },
    }),
    'define',
  );
  return 'created';
};

export const listEntries = async () => {
  const { metaobjects } = await admin(LIST, { type: TYPE });
  return metaobjects.nodes.map((n) => {
    const entry = { id: n.id, handle: n.handle, ...Object.fromEntries(n.fields.map((f) => [f.key, f.value])) };
    /* a list field comes back as a JSON string */
    entry.countries = entry.countries ? JSON.parse(entry.countries) : [];
    return entry;
  });
};

export const upsertEntry = async ({ handle, name, url, countries, message, xDefault }) => {
  const fields = [
    { key: 'name', value: name },
    { key: 'url', value: url },
    { key: 'countries', value: JSON.stringify(countries) },
  ];
  if (message !== undefined) fields.push({ key: 'message', value: message });
  if (xDefault !== undefined) fields.push({ key: 'x_default', value: String(xDefault) });
  fail(await admin(UPSERT, { handle: { type: TYPE, handle }, metaobject: { fields } }), `entry ${handle}`);
};

export const deleteEntry = async (id) => fail(await admin(DELETE, { id }), 'delete');

/** Findings about the entries (the theme tolerates all of them). */
export const checkEntries = (entries) => {
  const findings = [];
  const owner = new Map();
  let defaults = 0;
  for (const e of entries) {
    if (!e.name) findings.push({ level: 'error', handle: e.handle, message: 'has no name' });
    if (!/^https:\/\/[^/\s]+\/?$/.test(e.url ?? '')) findings.push({ level: 'error', handle: e.handle, message: `has an address that is not a base https address (${e.url ?? 'none'})` });
    if (!e.countries.length) findings.push({ level: 'error', handle: e.handle, message: 'serves no country' });
    for (const code of e.countries) {
      if (!/^[A-Z]{2}$/.test(code)) findings.push({ level: 'error', handle: e.handle, message: `has "${code}", which is not a two-letter upper case country code` });
      else if (owner.has(code)) findings.push({ level: 'warn', handle: e.handle, message: `serves ${code}, which ${owner.get(code)} serves too (the first entry wins)` });
      else owner.set(code, e.handle);
    }
    if (!e.message) findings.push({ level: 'warn', handle: e.handle, message: 'has no message, so no bar is shown for it' });
    else if (e.message.length > 120) findings.push({ level: 'warn', handle: e.handle, message: 'has a message over 120 characters; the bar is one line on a phone, keep it to a sentence' });
    if (e.x_default === 'true') defaults += 1;
  }
  if (defaults > 1) findings.push({ level: 'error', handle: '(all)', message: `${defaults} entries are the default store; hreflang allows one x-default` });
  return findings;
};
