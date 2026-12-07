# 050. Option rows in the product meta link to the all-products list of the option's tag

Status: accepted
Area: product page | merchandising | SEO
Code: `blocks/_product-meta.liquid`, `scripts/test-option-links.mjs`, `scripts/mock-data.mjs` (the tee's tags)

## Context

The details table (the product meta block, `.meta`) already links the product type to its list and makes the whole row tappable. A shopper who likes Black on one product should be able to see the other black products in one press. Two ways exist in Shopify: the filter parameter (`/collections/all?filter.v.option.color=Black`, needs a Product option filter in the Search & Discovery app, no API to set it) and the tag path (`/collections/all/color-black`, Shopify's own tag filtering). The first version of this item used filters; the owner asked for tags, as danielwellington.com does.

Research on the dev store (2026-11-25):

- **A tag path is a page of its own:** `/collections/all/color-black` lists the tagged products, and its canonical is itself, so it is an indexable landing page with a readable address.
- **Tags combine with `+`,** `/collections/all/color-black+size-m` lists products that have both; Shopify does this itself, the theme adds nothing.
- **A tag that no product has redirects (301) to the unfiltered list,** so a link to a missing combination is never an empty page, but it is a wasted click.
- **`product.tags` is readable on the product page;** `collections.all.filters` is too, but filters are a setting nobody can script.
- **`handleize` of a tag is the tag's address:** `Color-Off-white`, `color-off-white` and `Color:Off-white` are the same tag path (Shopify slugifies the colon to a hyphen), so the lookup handleizes every product tag.

## Decision

- **An option whose selected value is also a product tag is a row of the product meta block**, between Type and Availability: the option's name as the label, the selected variant's value as one link to `routes.all_products_collection_url` + `/<option>-<value>` (handleized), for example `/collections/all/color-off-white`. The tag convention is `<option name>-<value>` or the admin's `<option name>:<value>` form (`Color:Black`), any case: both slugify to the same address, `color-black`.
- **A value without its tag has no row,** so no link leads to a list the product is not on (the redirect case).
- **The target is the store-wide list (`/collections/all/<tag>`),** because the product may belong to no collection, or to many.
- **Combinations are Shopify's:** the theme links one tag per row; `color-black+size-m` works on the list page when a merchant or a menu links it. The theme does not build combined links.
- **No `nofollow`:** a tag list is its own canonical and meant to be found (this is what the merchant gets the readable URLs for). `nofollow` would work against that.
- **Text only, one value per row, the selected variant's:** the variant picker already lists every value, and one link per row keeps the full-row tap target. The row follows the variant because the meta block already swaps with it.
- **No new string, no JavaScript, no setting.** The label is the option's own name; the tags are product data.

## Why

- **Readable, shareable, indexable addresses** (`/collections/all/color-black`) instead of a query string, and nothing to enable in an app.
- **No dead ends:** the row exists only when the tag does.
- **Cost:** one loop over `product.tags` to build a lookup string and a lookup per option (at most three); no nested loops.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| The Search & Discovery filter parameter (the first version) | A setting with no API (it cannot be set up by script), a query string, a non-canonical page that needs `nofollow` and gives no landing page. Kept as the way to revisit if a store cannot tag. |
| Every value of every option as links | Duplicates the variant picker, and several links break the full-row tap target. |
| A row for every option, whether tagged or not | A link to a missing tag redirects to the unfiltered list. |
| Building tags from the data in the theme | Tags are product data; the theme cannot write them. |
| A setting for the tag pattern | One convention (`<option>-<value>`) is simpler to document and to automate. |

## Edge cases and dead ends

- **The merchant must tag the products.** A row appears only for a tagged value. That is the cost of the readable addresses: for a store with many products it means a bulk edit, Shopify Flow or an import column, and it must follow new colors. Without the tags the block looks as before.
- **Tag naming is exact after slugifying:** `<option name>-<value>` or `<option name>:<value>` (`Color` and `Off-white` give `color-off-white`; a value with spaces gives hyphens). A different convention (`colour_red`, `red`) shows no row.
- **A tag list redirects when empty,** also for a combination nobody has (`color-moss+size-xl`); `fetch` follows it, so the test checks the status with `redirect: 'manual'`.
- **The tag list is built from the search index** and can lag a few seconds behind a tag change (the test polls).
- **Tags are shared with the badges** (`badge-<handle>`, `new`, decision 045): the theme only reads the tags it needs and ignores the rest.

## Trade-offs we accept

- **One link per option,** the selected variant's value, not every value, and no combined link.
- **A tag per option value per product** is data work for the merchant.

## How to verify

`npm run dev`, then `npm run test:option-links` (13 checks: the rows and their addresses, the order, the variant, a value without a tag, the tag list and its canonical, a `+` combination, a missing combination redirecting, and a tag written `Color:Black`, and a product without the tags). `mock-classic-tee` carries the tags in `mock-data.mjs`. Not measured: a real store's bulk tagging, and how a tag list ranks.

## Revisit when

A store cannot tag (fall back to the filter parameter for options with a Search & Discovery filter), wants every value linked, or wants combined links built from the product's own options.
