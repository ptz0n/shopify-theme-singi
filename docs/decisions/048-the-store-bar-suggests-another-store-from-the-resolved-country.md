# 048. The store bar suggests another store from the resolved country, one bar at a time

Status: accepted
Area: header | internationalization | merchandising
Code: `sections/store-bar.liquid`, `sections/announcement-bar.liquid` (the priority rule), `sections/header-group.json`, `scripts/lib/stores.mjs`, `scripts/stores.mjs`, `scripts/test-store-bar.mjs`

## Context

[Decision 031](031-no-location-prompt-yet-shopify-resolves-the-buyers-country.md) left one real gap: a visitor whose resolved country belongs to *another store or domain* of the same business. Shopify's markets cover the countries of one store; they say nothing about a sister store with its own domain. The suggestion needs a small mapping (which store serves which country), proposed in [docs/multi-store.md](../multi-store.md), and a bar that reuses what the announcement bar already solved ([decision 027](027-announcement-bar-is-one-message-from-the-theme-settings.md)).

Research on the dev store (2026-11-25):

- **The country is already in Liquid.** `localization.country.iso_code` is what Shopify resolved for this request, so the bar needs no lookup of its own. A market with its own path (this dev store: `/en-se` for Sweden) is resolved by the URL, so a visitor on `/en-se` is a Swedish visitor.
- **Metaobjects are readable from Liquid** as `shop.metaobjects.<type>.values` when the definition has `access.storefront = PUBLIC_READ`, the way badges and placeholders already do. A `list.single_line_text_field` field answers `countries.value contains 'SE'`.
- **The dev token may write definitions.** `npm run stores -- define --apply` created `singi_store` on the dev store (the open question in the roadmap item).
- **`request.host` is the store's own host** in Liquid (here `flapper-5858.myshopify.com`), so the bar can tell its own entry from another store's by comparing hosts.
- **A visitor's country can be set in a test** with the localization form post; the answer's address is the market's page.

## Decision

- **One metaobject, `singi_store`, one entry per store, this one included.** Fields: `name` (the entry's display name in the admin), `url` (base address, https), `countries` (list of two-letter codes), `message` (written by the merchant for that store's visitors) and `x_default` (the store hreflang's `x-default` points to; the bar does not read it, it is there so the same entries can later feed hreflang, see Revisit). `npm run stores` defines, lists, checks and clears them.
- **The bar is a header group section, `store-bar`, between the announcement bar and the header.** It reads at most 24 entries. The **first entry that serves the visitor's country decides**: if its address is this store's own host (`www.` ignored) there is no bar; otherwise, with a message, the bar shows that message as one link to that store's address. No entry, no message, or no entry for the country: nothing is rendered, so a new store shows no bar and the theme ships no copy (the message is the merchant's, like the announcement and the newsletter note).
- **No redirect, no location lookup, no script of its own.** The bar is server-rendered and the link works without JavaScript. The close button reuses the `<announcement-bar>` element (`assets/announcement-bar.js`, about 250 bytes) and the `data-dismissed` list, so the JavaScript budget does not move.
- **Always dismissible, remembered per target.** The id is a hash of the address and the message, so a dismissed suggestion stays hidden for that visitor until either changes, and a suggestion for another store is a different id.
- **Only one bar at a time, by a fixed priority, not a setting.** The announcement bar (the merchant's offer or urgent message) comes first, the store suggestion second. The announcement bar's own `{% style %}` hides the store bar while the announcement is not dismissed (`html:not([data-dismissed~='ID']) .store-bar`), so the store bar takes its place the moment the announcement is dismissed, with no flash and no script. A future bar adds one line to the rule of the bar above it.
- **Same look family, quieter.** The announcement is the inverted band; the suggestion is the surface color with a border under it, 44px tall, the whole message a link, the close icon at the same offset as the header's buttons so it lines up with the cart icon.
- **No new strings.** The close button uses `general.close`; everything else is the merchant's message.

## Why

- **One source of truth:** Shopify resolves the country; the theme only compares it to a list the merchant keeps. A metaobject is typed, translatable and edited in the admin.
- **A suggestion, not a gate:** a visitor may want the other store (a gift, another shipping address), so the bar is dismissible and never redirects. Search engines are not affected: no redirect, same content.
- **Cost:** a section with no JavaScript of its own and an element that already exists.
- **Priority without machinery:** CSS from the higher bar is enough; a server-side slot would need the dismissed list, which only the browser has.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| A redirect or a dialog by country | Decision 031: no crawler exclusion, intrusive. |
| Settings in the section instead of a metaobject | The mapping is a list of stores; the same entries can serve hreflang later; an admin list is the right editor. |
| A separate dismiss script | The element already exists and the JavaScript budget is nearly full (28231 of 28300 bytes brotli). |
| Choosing the bar on the server | Dismissal lives in the browser; a dismissed announcement could never reveal the store bar. |
| A default message from a locale key | Sixty-two locales for a sentence the merchant should write for a specific store. |
| Linking to the equivalent page on the other store | Needs `singi.alternates` on every page; the base address is the dependable default (see Revisit). |

## Edge cases and dead ends

- **The dev server has one storefront session for every browser**, so a test that switches the country changes it for all of them: `test:store-bar` runs alone (phase 1b of `npm run test:all`) and puts the country back to US.
- **The cookie dialog hides the page's controls on the dev theme**, which rests with it on: the test turns it off for the run and puts the setting back as it found it. Its modal is also why a first try failed to click Close.
- **A market with its own path is the visitor's country.** A request to `/` stays in the first market whatever cookie was set; the test follows the localization form's answer to `/en-se`.
- **`header-group.json` must not reach the dev server before the section file does**: the first upload was refused ("Section type 'store-bar' does not refer to an existing section file") and `touch sections/header-group.json` synced it.
- **The first matching entry wins**, not the longest list or the most specific. `npm run stores -- check` warns when two entries serve the same country.
- **Entries are per store.** Every store of the business holds the same list; each store recognises its own entry by address, so a store that is not listed (a staging domain) suggests the entry that serves the visitor's country.
- **`request.host` on a custom domain** is that domain; the entry's address must use the host visitors see (`https://example.se`), not the `myshopify.com` one.

## Trade-offs we accept

- **While an announcement is showing and cannot be dismissed, the store suggestion never appears.** That is the priority the owner asked for: an offer or urgent message outranks the suggestion.
- **The link goes to the other store's front page,** not to the same product or collection.
- **A merchant must keep the list in sync on every store.** A drift check across stores is not built (the same gap as hreflang alternates, docs/multi-store.md).

## How to verify

`npm run dev`, then `npm run test:store-bar` (26 checks on the dev store with the Admin API). `npm run check`. Not measured: the bar on a live multi-store group, and how it looks with a long message in a script that wraps (the text uses `text-wrap: balance`).

## Revisit when

A merchant needs the link to land on the equivalent page (use `singi.alternates` of the current resource to pick the entry's address), or a third kind of bar appears (add its line to the rule of the bar above it), or the same entries are used to print hreflang (`x_default` is already there for that).
