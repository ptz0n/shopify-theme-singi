# 053. Data names have no `singi` prefix: metafields live in `custom`, metaobject types are plain nouns

Status: accepted
Area: data model | tooling
Code: `scripts/lib/siblings.mjs`, `scripts/lib/alternates.mjs`, `scripts/lib/stores.mjs`, `scripts/migrate-data-names.mjs`, `snippets/meta-tags.liquid`, `snippets/breadcrumbs.liquid`, `blocks/_color-siblings.liquid`, `snippets/swatch-background.liquid`, `sections/store-bar.liquid`

## Context

The owner's rule: no `singi` prefix on metafields or metaobjects, ever (a merchant's admin should read like their own store, and a theme fork should not need renaming data). The data model already followed it for `badge`, `product_placeholder`, `tag` and `tag_page`, but the earlier work did not: the metafield namespace `singi` and the metaobject type `singi_store`. Each name was agreed with the owner.

## Decision

| Before | After | Notes |
| --- | --- | --- |
| `singi.color_siblings` | `custom.color_siblings` | the group of products linked as colors ([003](003-color-siblings-product-list.md)) |
| `singi.color` | `custom.swatch` | not `custom.color`: it would be confused with Shopify's standard `shopify.color-pattern` |
| `singi.color_name` | `custom.swatch_name` | the swatch's name, "Color: Moss" ([024](024-option-labels-name-the-chosen-value.md)) |
| `singi.alternates` | `custom.hreflang_alternates` | product, collection, page, article, shop; the key says what the JSON is ([032](032-hreflang-comes-from-explicit-alternates-per-resource.md)) |
| `singi.primary_collection`, `singi.parent_collection` | `custom.primary_collection`, `custom.parent_collection` | breadcrumbs; no definition is created by the theme |
| metaobject `singi_store` | `store` | the store bar ([048](048-the-store-bar-suggests-another-store-from-the-resolved-country.md)) |

- **The namespace is `custom`** (Shopify's merchant namespace): it needs no app ownership to read from Liquid, it appears in the admin and the theme editor's dynamic sources like the merchant's own metafields, and the rule above leaves no namespace of our own.
- **The fields of `tag` and `tag_page` were discussed one by one.** `label`, `swatch`, `collection`, `tags`, `title` and `description` stay (plain nouns, Shopify's own words, `swatch` as on products). `alternates` became `hreflang_alternates`, the name of the same data on the other resources. A metaobject field cannot be renamed either, so `migrate:names` adds the new field, copies the values and, with `--delete-old`, removes the old one.
- **Older decision records keep the names they were written with**; this record is the map from old to new.
- **A one-time migration**, `npm run migrate:names`: it copies every value to the new key (a metafield cannot be renamed in place), copies `store` entries, verifies that each old value has an equal new one, and only with `--delete-old` removes the old definitions with their values. Run the three `define --apply` commands first (`siblings`, `alternates`, `stores`). The theme is at 0.1.0, so no store but the dev store is expected to have the old names.

## Why

- **One rule, no exceptions to remember.** A plain name is also what a merchant would type if they created the field themselves.
- **`custom` is safe here:** the keys do not collide with the merchant's keys in the demo catalog (`fit_notes`, `material`, ...). A merchant who already has `custom.swatch` for another use would have to rename one of them; `npm run siblings -- check` and `define` report a definition with another type.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| A namespace of our own (`theme`, `app`) | Still a prefix, only a different one; the owner wants none. |
| Keep `singi.*` and only rename new data | Two conventions in one theme. |
| Rename in place | Shopify cannot rename a metafield definition's key or namespace. |

## Edge cases and dead ends

- **zsh does not split a variable into words**, so the first `perl -pi ... $FILES` got one argument and changed nothing; `xargs` did it. Check the diff after a bulk rename.
- **`singi.color` and `singi.color_siblings` share a prefix**; the rename order (longest first, `\b` after the key) keeps them apart.
- **The shop's `alternates` definition** is not found by the per-resource listing: delete it with the others (`--delete-old` handles it).
- **The dev store had no `singi_store` entries** at migration time (the store bar test creates and removes its own), so the entry copy was not exercised against real data; it follows `metaobjectCreate` with the same handle and fields.
- **A theme editor setting that points at a metafield by name** (a block's dynamic source) is not renamed by the migration: the theme uses none of these keys as dynamic sources.

## Trade-offs we accept

- A merchant with their own `custom.swatch`, `custom.swatch_name` or `custom.color_siblings` would collide; the names are specific enough that this is unlikely.
- The old records and a few comments in the tests mention the old names as history.

## How to verify

`npm run lint && npm run check`; `npm run test:all -- --only breadcrumbs,option-label,siblings,store-bar,hreflang` passed after the migration (breadcrumbs 8, option-label 5, siblings 374, store-bar 26, hreflang 9). Not run: the migration against a store that has `store` entries or a merchant's own `custom.swatch`.

## Revisit when

A merchant reports a key collision, or the FAQ and other new data need names (they follow this rule and are agreed first).
