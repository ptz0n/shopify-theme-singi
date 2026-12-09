/**
 * The look, translation and SEO of the tags a collection page filters by, as two metaobjects
 * (docs/decisions/051-tag-filters-group-by-the-colon-and-labels-come-from-metaobjects.md), both storefront public read and translatable:
 *
 *   tag        the look of one tag; the entry's handle is the tag's slug
 *     label        single_line_text_field   the name shown in the filter (translate it with Translate & Adapt)
 *     swatch       color                    a colour dot beside the label
 *
 *   tag_page   the SEO text of one page: a collection with one or more tags (/collections/bags/color-black+size-m)
 *     collection   collection_reference     the collection
 *     tags         list.single_line_text_field   the tags, as typed (Color:Black) or as slugs (color-black); their order does not matter
 *     title        single_line_text_field   the page title and heading; with it the page is indexable
 *     description  multi_line_text_field    the meta description and the introduction under the heading
 *     hreflang_alternates   json            written by `npm run tags -- sync`: the page's address in every language that has this text
 *
 * The tag_page entry's handle is the collection's id and the sorted tag slugs joined by hyphens (123456-color-black), which `sync` sets, so the
 * theme reads it with one lookup. A tag `Color:Black` is the group `Color` and the value `Black`; the entry `color` of the type tag labels the group, `color-black` the
 * value. No entry: the text as it was typed. Used by scripts/tags.mjs and scripts/test-tag-filters.mjs.
 */
import { admin, userErrors } from './admin.mjs';

export const TYPE = 'tag';
export const PAGE_TYPE = 'tag_page';

const BY_TYPE =
  'query SingiTagDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id type name displayNameKey capabilities { translatable { enabled } } fieldDefinitions { key } } }';
const DEFINE = `mutation SingiTagDefine($definition: MetaobjectDefinitionCreateInput!) {
  metaobjectDefinitionCreate(definition: $definition) { metaobjectDefinition { id type } userErrors { field message code } }
}`;
const UPDATE = `mutation SingiTagUpdate($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
  metaobjectDefinitionUpdate(id: $id, definition: $definition) { metaobjectDefinition { id } userErrors { field message code } }
}`;
const DEFINITION_DELETE = 'mutation SingiTagUndefine($id: ID!) { metaobjectDefinitionDelete(id: $id) { deletedId userErrors { field message code } } }';
const LIST = 'query SingiTags($type: String!) { metaobjects(type: $type, first: 250) { nodes { id handle fields { key value } } } }';
const UPSERT = `mutation SingiTagUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
  metaobjectUpsert(handle: $handle, metaobject: $metaobject) { metaobject { id handle } userErrors { field message code } }
}`;
const DELETE = 'mutation SingiTagDelete($id: ID!) { metaobjectDelete(id: $id) { deletedId userErrors { field message code } } }';
const CONTENT = 'query SingiTagContent($id: ID!) { translatableResource(resourceId: $id) { translatableContent { key digest } } }';
const REGISTER = `mutation SingiTagTranslate($id: ID!, $translations: [TranslationInput!]!) {
  translationsRegister(resourceId: $id, translations: $translations) { userErrors { field message } }
}`;
const COLLECTION = 'query SingiTagCollection($handle: String!) { collectionByIdentifier(identifier: { handle: $handle }) { id handle } }';

const fail = (payload, label) => {
  const errors = userErrors(payload);
  if (errors.length) throw new Error(`${label}: ${errors.join('; ')}`);
};

const DEFINITIONS = {
  [TYPE]: {
    name: 'Tag',
    displayNameKey: 'label',
    description:
      "The look and translation of a product tag that a collection page filters by. The entry's handle is the tag's slug: color labels the group of the tags Color:Black and Color:Moss, color-black labels the tag Color:Black.",
    fields: [
      {
        key: 'label',
        name: 'Label',
        type: 'single_line_text_field',
        description: 'The name shown in the filter and on the page. Empty shows the tag as it was typed.',
      },
      { key: 'swatch', name: 'Swatch', type: 'color', description: 'A colour dot beside the label.' },
    ],
  },
  [PAGE_TYPE]: {
    name: 'Tag page',
    displayNameKey: 'title',
    description:
      'The SEO text of one page of a collection that is filtered by tags, for example Bags with Color:Black. With a title the page can be indexed by search engines; without an entry it is noindex.',
    fields: [
      {
        key: 'collection',
        name: 'Collection',
        type: 'collection_reference',
        description: 'The collection of the page. Empty means all products (/collections/all).',
      },
      {
        key: 'tags',
        name: 'Tags',
        type: 'list.single_line_text_field',
        required: true,
        description: 'The tags of the page, as typed (Color:Black) or as slugs (color-black). The order does not matter; two tags make the page of both.',
      },
      {
        key: 'title',
        name: 'SEO title',
        type: 'single_line_text_field',
        required: true,
        description: 'The page title and the heading of the page, for example Black bags. Up to about 60 characters.',
      },
      {
        key: 'description',
        name: 'SEO description',
        type: 'multi_line_text_field',
        description: 'The meta description, and the introduction under the heading. Up to about 155 characters.',
      },
      {
        key: 'hreflang_alternates',
        name: 'Hreflang alternates',
        type: 'json',
        description:
          'Written by npm run tags -- sync, do not edit: the address of this page in every language that has the title translated. Only those pages are indexable, and they are the hreflang of each other.',
      },
    ],
  },
};

/** Creates (or checks) one of the two definitions; both are translatable and readable from the storefront. */
export const defineDefinition = async ({ apply, type = TYPE }) => {
  const wanted = DEFINITIONS[type];
  const { metaobjectDefinitionByType: existing } = await admin(BY_TYPE, { type });
  if (existing) {
    const missing = wanted.fields.map((f) => f.key).filter((key) => !existing.fieldDefinitions.some((f) => f.key === key));
    if (missing.length) return `exists, but is not this definition (no field ${missing.join(', ')}): another app or theme owns the type ${type}`;
    if (existing.capabilities?.translatable?.enabled) return 'exists';
    if (!apply) return 'exists, would turn translation on';
    fail(await admin(UPDATE, { id: existing.id, definition: { capabilities: { translatable: { enabled: true } } } }), 'translatable');
    return 'exists, translation turned on';
  }
  if (!apply) return 'would create';
  fail(
    await admin(DEFINE, {
      definition: {
        type,
        name: wanted.name,
        displayNameKey: wanted.displayNameKey,
        description: wanted.description,
        access: { storefront: 'PUBLIC_READ' },
        /* without this the entries cannot be translated in Translate & Adapt, and their fields stay in one language */
        capabilities: { translatable: { enabled: true } },
        fieldDefinitions: wanted.fields,
      },
    }),
    'define',
  );
  return 'created';
};

/** Deletes a definition and all its entries (a rename of the type, or a clean dev store). */
export const removeDefinition = async (type) => {
  const { metaobjectDefinitionByType: existing } = await admin(BY_TYPE, { type });
  if (existing) fail(await admin(DEFINITION_DELETE, { id: existing.id }), `delete ${type}`);
  return Boolean(existing);
};

export const listEntries = async (type = TYPE) => {
  const { metaobjects } = await admin(LIST, { type });
  return metaobjects.nodes.map((n) => {
    const entry = { id: n.id, handle: n.handle, ...Object.fromEntries(n.fields.map((f) => [f.key, f.value])) };
    /* a list field comes back as a JSON string */
    if (type === PAGE_TYPE) entry.tags = entry.tags ? JSON.parse(entry.tags) : [];
    return entry;
  });
};

export const upsertEntry = async ({ handle, label, swatch }) => {
  const fields = [];
  for (const [key, value] of Object.entries({ label, swatch })) if (value !== undefined) fields.push({ key, value });
  fail(await admin(UPSERT, { handle: { type: TYPE, handle }, metaobject: { fields } }), `entry ${handle}`);
};

const slug = (tag) =>
  tag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const sortedSlugs = (tags) => tags.map(slug).sort();
const numericId = (gid) => gid.split('/').pop();
/** The handle the theme reads (snippets/tag-page.liquid): the collection's id ("all" for all products), then the sorted tag slugs. */
export const pageHandle = (collectionId, tags) => [collectionId ? numericId(collectionId) : 'all', ...sortedSlugs(tags)].join('-');

/** A page: upsertPage({ collection: 'bags', tags: ['Color:Black'], title, description }). Run `sync` afterwards for the alternates. */
export const upsertPage = async ({ collection, tags, title, description }) => {
  /* "all" is no collection that can be referenced: the field stays empty for the page of all products */
  const found = collection === 'all' ? null : (await admin(COLLECTION, { handle: collection })).collectionByIdentifier;
  if (collection !== 'all' && !found) throw new Error(`there is no collection ${collection}`);
  const handle = pageHandle(found?.id, tags);
  const fields = [...(found ? [{ key: 'collection', value: found.id }] : []), { key: 'tags', value: JSON.stringify(tags) }, { key: 'title', value: title }];
  if (description !== undefined) fields.push({ key: 'description', value: description });
  fail(await admin(UPSERT, { handle: { type: PAGE_TYPE, handle }, metaobject: { fields } }), `page ${handle}`);
  return handle;
};

const PRESENCES =
  'query SingiTagPresences { webPresences(first: 50) { nodes { subfolderSuffix defaultLocale { locale } rootUrls { locale url } } } shopLocales { locale primary } }';
const COLLECTION_HANDLES = `query SingiTagCollectionHandle($id: ID!) {
  collection(id: $id) { handle }
  translatableResource(resourceId: $id) { translations(locale: "__LOCALE__") { key value } }
}`;
const TITLE_TRANSLATION = 'query SingiTagTitle($id: ID!, $locale: String!) { translatableResource(resourceId: $id) { translations(locale: $locale) { key value } } }';
const COLLECTION_TRANSLATION =
  'query SingiTagCollectionTranslation($id: ID!, $locale: String!) { translatableResource(resourceId: $id) { translations(locale: $locale) { key value } } }';
const UPDATE_ENTRY = `mutation SingiTagUpdateEntry($id: ID!, $metaobject: MetaobjectUpdateInput!) {
  metaobjectUpdate(id: $id, metaobject: $metaobject) { metaobject { id handle } userErrors { field message code } }
}`;
void COLLECTION_HANDLES;

/**
 * The addresses of one page in every language that has its title: for each root address of each market (sv-se, en-ca, ...), the page
 * under the collection's handle in that language, with the tags sorted. The default language always counts; another language counts when the
 * entry's title is translated into it. `x-default` is the page at the shop's primary address.
 */
export const computeAlternates = async (entry) => {
  const { webPresences, shopLocales } = await admin(PRESENCES);
  const primary = shopLocales.find((l) => l.primary)?.locale;
  const path = sortedSlugs(entry.tags).join('+');
  const collectionHandle = async (locale) => {
    if (!entry.collection) return 'all';
    const data = await admin('query($id: ID!) { collection(id: $id) { handle } }', { id: entry.collection });
    const own = data.collection.handle;
    if (locale === primary) return own;
    const { translatableResource } = await admin(COLLECTION_TRANSLATION, { id: entry.collection, locale });
    return translatableResource.translations.find((t) => t.key === 'handle')?.value || own;
  };
  const titled = new Map();
  const hasTitle = async (locale) => {
    if (locale === primary) return Boolean(entry.title);
    if (!titled.has(locale)) {
      const { translatableResource } = await admin(TITLE_TRANSLATION, { id: entry.id, locale });
      titled.set(locale, Boolean(translatableResource.translations.find((t) => t.key === 'title')?.value));
    }
    return titled.get(locale);
  };
  const alternates = [];
  for (const presence of webPresences.nodes) {
    for (const root of presence.rootUrls) {
      if (!(await hasTitle(root.locale))) continue;
      const handle = await collectionHandle(root.locale);
      const url = `${root.url.replace(/\/$/, '')}/collections/${handle}/${path}`;
      const suffix = presence.subfolderSuffix;
      alternates.push({ hreflang: suffix ? `${root.locale}-${suffix.toUpperCase()}` : root.locale, url });
      if (!suffix && root.locale === primary) alternates.push({ hreflang: 'x-default', url });
    }
  }
  return alternates;
};

/** Sets every tag_page entry's handle and alternates (what the theme reads); returns what changed. */
export const syncPages = async ({ apply }) => {
  const changes = [];
  for (const entry of await listEntries(PAGE_TYPE)) {
    const handle = pageHandle(entry.collection, entry.tags);
    const alternates = await computeAlternates(entry);
    const current = entry.hreflang_alternates ? JSON.stringify(JSON.parse(entry.hreflang_alternates)) : '';
    const next = JSON.stringify(alternates);
    if (entry.handle === handle && current === next) continue;
    changes.push({ from: entry.handle, handle, languages: alternates.map((a) => a.hreflang).join(', ') });
    if (apply) {
      fail(await admin(UPDATE_ENTRY, { id: entry.id, metaobject: { handle, fields: [{ key: 'hreflang_alternates', value: next }] } }), `sync ${entry.handle}`);
    }
  }
  return changes;
};

export const deleteEntry = async (id) => fail(await admin(DELETE, { id }), 'delete');

/** Registers a translation of one entry's fields: translateEntry(id, 'sv', { label: 'Färg' }). */
export const translateEntry = async (id, locale, values) => {
  const { translatableResource } = await admin(CONTENT, { id });
  const translations = translatableResource.translatableContent
    .filter((c) => c.key in values)
    .map((c) => ({ locale, key: c.key, value: values[c.key], translatableContentDigest: c.digest }));
  fail(await admin(REGISTER, { id, translations }), `translate ${id}`);
};

/** Findings about the entries of both types (the theme tolerates all of them). */
export const checkEntries = (tagEntries, pageEntries = []) => {
  const findings = [];
  for (const e of tagEntries) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.handle))
      findings.push({
        level: 'error',
        handle: e.handle,
        message: 'is not a slug (lower case letters, digits and hyphens): no tag can match it',
      });
    if (!e.label && !e.swatch) findings.push({ level: 'warn', handle: e.handle, message: 'has neither a label nor a swatch, so it changes nothing' });
  }
  const seen = new Map();
  for (const e of pageEntries) {
    const key = `${e.collection ?? 'all'}|${e.tags
      .map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
      .sort()
      .join('+')}`;
    if (seen.has(key)) findings.push({ level: 'warn', handle: e.handle, message: `is for the same page as ${seen.get(key)} (the first one wins)` });
    else seen.set(key, e.handle);
    if (e.handle !== pageHandle(e.collection, e.tags))
      findings.push({
        level: 'error',
        handle: e.handle,
        message: `has the handle ${e.handle}, not ${pageHandle(e.collection, e.tags)}: the theme cannot find it (run npm run tags -- sync --apply)`,
      });
    if (!e.hreflang_alternates)
      findings.push({
        level: 'warn',
        handle: e.handle,
        message: 'has no alternates, so it is not indexable in any language (run npm run tags -- sync --apply)',
      });
    if (!e.tags.length) findings.push({ level: 'error', handle: e.handle, message: 'has no tags, so it matches no page' });
    if (!e.description)
      findings.push({
        level: 'warn',
        handle: e.handle,
        message: "has no description: the page is indexed with Shopify's default description",
      });
    if (e.title && e.title.length > 70)
      findings.push({
        level: 'warn',
        handle: e.handle,
        message: `has a title of ${e.title.length} characters; search engines cut it near 60`,
      });
    if (e.description && e.description.length > 160)
      findings.push({
        level: 'warn',
        handle: e.handle,
        message: `has a description of ${e.description.length} characters; search engines cut it near 155`,
      });
  }
  return findings;
};
