# 051. Tag filters group by the colon; labels come from the metaobject tag and SEO text from tag_page

Status: accepted
Area: collection page | merchandising | SEO | internationalization
Code: `snippets/tag-facets.liquid`, `snippets/tag-chips.liquid`, `snippets/tag-page.liquid`, `snippets/facets.liquid`, `sections/main-collection.liquid`, `snippets/meta-tags.liquid`, `scripts/lib/tags.mjs`, `scripts/tags.mjs`, `scripts/test-tag-filters.mjs`

## Context

[Decision 050](050-option-rows-in-the-product-meta-link-to-the-products-tag-list.md) links a product's option values to tag lists (`/collections/all/color-black`). The collection page had no way to show those tags as filters, to name them in a visitor's language, or to give a tag list the title, heading and description an optimized landing page needs. Tags cannot be translated and their slug is the same in every language; collection handles can be, and a translated collection answers to its own handle (`/sv-se/collections/nya-produkter/color-black`).

Research on the dev store (2026-11-25 and 26):

- **`current_tags` holds the tag as it was typed** (`Strap material:Leather`), not the slug, so the slug can be turned back into the original without parsing hyphens. **`collection.all_tags` lists the original texts too**, colons included, but lags about one to three minutes behind a tag change.
- **Tags in a path combine with `+`** (`color-black+size-m`, products with both), Shopify sorts the tags alphabetically (it 301-redirects `size-m+color-black`), and a tag no product has redirects to the unfiltered list.
- **A tag list is its own canonical** (`<link rel="canonical">` is the tag's address).
- **Metaobject entries are only translatable when the definition has the translatable capability on**; without it the Admin API lists no translatable content.
- **In Liquid a missing translation is the default language's text,** so a page cannot tell whether a language has SEO text of its own.
- **`collection.handle` and `collection.url` are the translated ones** on a translated page; `collection.id` is the same in every language. `all` has no id and cannot be referenced.
- **A metaobject is read directly by its handle** (`shop.metaobjects.tag_page[handle]`); finding one by its fields means looping over entries. A loop was built first; it was dropped as the lookup of a page that scales with the number of entries.

## Decision

- **Tags written `Group:Value` are filters.** The text before the first colon is the group, after it the value; a group may have several words (`Strap material:Leather`). The colon is the one separator that cannot be confused with a hyphen in a slug. Tags with no colon are not shown as filters. (`snippets/tag-facets.liquid`, inside the facets bar of the collection page only.)
- **Every value is a plain link to the tag's list,** with the tag added to those already chosen joined by `+`, or removed when it is the chosen one; **one value per group** (choosing another colour replaces the colour). Chips of the chosen tags remove one tag and keep the others. No JavaScript, it works on a plain request. The links are not a form because a tag lives in the path.
- **The metaobject `tag` is the look and the translation of a tag.** The entry's handle is the slug: `color` labels the group of `Color:Black` and `Color:Moss`, `color-black` labels the value and carries the swatch. Fields `label` (translatable) and `swatch` (a colour dot). No entry: the text as typed. The theme ships no copy.
- **The metaobject `tag_page` is the SEO text of one page:** a collection (empty means all products) with one or more tags. Fields `collection`, `tags` (as typed or as slugs, any order), `title`, `description` (both translatable) and `hreflang_alternates` (written by `sync`).
- **The theme reads a `tag_page` by its handle,** the collection's id (`all` for all products) and the sorted tag slugs joined by hyphens (`123456-color-black-size-m`). **`npm run tags -- sync` sets that handle** (and the companion app can do it on a metaobject webhook), so the merchant fills `collection` and `tags` and never types a handle. `check` reports a handle that does not match.
- **`sync` also writes `alternates`:** one address per root address of each market (`https://shop/sv-se/collections/nya-produkter/color-black`), for every language that has the entry's title (the default language always does), with the collection's translated handle for that language, the tags sorted, and an `x-default` for the primary address. The Admin API has what Liquid does not: the translations and the other languages' handles.
- **A tag page is indexable only when its own address is among its entry's alternates,** and it then has the entry's title (also the heading, with the description as the introduction), its description and a canonical of its own with the sorted tags. **Every other tag page is `noindex, follow`:** no entry, no title, the same tag in another collection, any combination with no entry, and a language the entry has no title for. Such a language is also not in the hreflang of the others.
- **The head prints the entry's alternates as hreflang** on an optimized page, after any explicit `custom.hreflang_alternates` ([decision 032](032-hreflang-comes-from-explicit-alternates-per-resource.md)). Shopify's automatic hreflang cannot be edited from the theme (it comes with `content_for_header`), so a store that uses this turns the automatic setting off, as decision 032 already says for explicit alternates.
- **A tag page never opens on the collection's image;** its heading is the entry's title or the collection's.
- **No new strings, no JavaScript.** Names, titles and descriptions are the merchant's.

## Why

- **Cheap and correct per language:** one lookup by handle, no loop; the data that Liquid cannot see (translated handles, which languages have text) is computed where it can be read and stored on the entry.
- **Indexing is a statement, not a guess:** a language without SEO text is neither indexed nor referenced, instead of being indexed with another language's text.
- **Structured and translatable:** entries are edited and translated in the admin, which is what merchants already use for badges and stores.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| A loop over the `tag_page` entries matching collection and tags | Cost grows with the entries and runs on every tag page; replaced by a handle lookup. |
| The entry's handle typed by the merchant | Easy to get wrong; `sync` keeps it. |
| The collection's handle in the key | It is translated per language, so the key would differ in each; the id does not. |
| One shop JSON index written by an app | A JSON metafield cannot be translated per language. |
| The theme guessing which languages have text | Liquid cannot tell a translation from the fallback. |
| Hyphens as the group separator (`color-black`) | Cannot be taken apart (`strap-material-leather`); such tags still work for the product row (decision 050) but have no group or label. |
| Tags as a filter form with checkboxes | A tag lives in the path (`/collections/all/color-black`); a GET form builds query strings. |
| `nofollow` on the tag links | An optimized tag page is a landing page meant to be found; the others are `noindex`. |

## Edge cases and dead ends

- **The tag list lags** behind a tag change by one to several minutes on the dev store, so a new tag appears in the filters late and the test waits for it (it failed when the wait was four minutes and Shopify was slower).
- **The translatable capability must be on** for `tag` and `tag_page`, or `Translate & Adapt` shows nothing to translate. `npm run tags -- define --apply` sets it (and turns it on for an existing definition).
- **Re-run `sync` after translating a title or a collection handle,** adding a market, or changing an entry; without it the alternates are stale and a language stays `noindex`.
- **Shopify sorts tags alphabetically** and redirects the other order; the sort in `snippets/tag-page.liquid` and `scripts/lib/tags.mjs` is the same for lower-case ASCII slugs. A tag with other characters may sort differently and is not tried.
- **A collection reference cannot be `all`,** so an entry for all products has an empty `collection`.
- **A handle with digits first** (`123456-color-black`) is accepted by Shopify.
- **The dev store keeps Shopify's automatic hreflang on,** so the test checks the alternates as data and cannot show a language missing from the head.
- **The dev proxy hides the cost of the old loop:** 101 entries took 0.65 s against 0.64 s with none, which says the proxy dominates, not that the loop was cheap.
- **A stale tag list is refreshed by a new tag** (decision 055): the test adds a throwaway tag per run instead of waiting for Shopify, which turned a 500 s test into 19 s.

## Trade-offs we accept

- **`sync` is a step.** A new entry is not indexable until it runs (a script now, the companion app later).
- **The combinations are explicit:** a combination of tags is `noindex` until an entry exists for it.
- **One value per group,** because Shopify's tag path only narrows.
- **Group order follows the tags' alphabetical order,** not a merchant's.

## How to verify

`npm run dev`, then `npm run test:tag-filters` (41 checks: groups, labels, swatch, escaping, links, chips, SEO, canonical, noindex, sync, the Swedish page; slow after a tag change). `npm run tags -- check`. Not measured: a store with thousands of tags (`all_tags` is capped), the cost on a real store, how the pages rank, a translated collection handle in a test (it was probed by hand and the alternates code reads it), Vimeo-style market mixes beyond `sv-se`, `en-ca` and `en-se`.

## Revisit when

A store wants checkbox-style multiple values of one group (the tag path cannot, so it would need Shopify's filters), group order or hidden groups, the ghost-collection work ([todo](../../todo.md)) lands, or the companion app takes over `sync`.
