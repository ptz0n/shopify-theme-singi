# 054. Whole prices show no decimals, with no setting

Status: accepted
Area: prices | design
Code: `snippets/price.liquid`, `snippets/unit-price.liquid`, `blocks/_variant-picker.liquid`, `sections/main-cart.liquid`, `sections/cart-drawer.liquid`, `scripts/check.mjs` (the rule), `scripts/test-price-format.mjs`

## Context

Until now a theme setting, "Hide .00 on whole prices" (`price_trim_zeros`, off by default), chose between `money` and `money_without_trailing_zeros`. With it off, a Swedish shopper saw `2 688,00 kr` and an American `$79.00`. The owner's call (2026-12-07): skip `.00` and `,00`, which only add mess, unless the cents are needed to communicate the price.

Measured on the dev store with the setting replaced by the filter: `13 601,00 kr` shows as `13 601 kr` (space thousands and comma decimals handled), `398,00 kr` as `398 kr`, `$1,299.00` as `$1,299`, and a converted Canadian price `$1,234.05` keeps its cents.

## Decision

- **Always `money_without_trailing_zeros`**, in the five places a price is displayed (the price snippet, the variant chips' `data-price`, the unit price, the cart page and the cart drawer). No setting: a toggle for a taste call is a decision pushed to every merchant (the project's rule: one opinionated default instead of a new toggle).
- **Cents stay when they exist.** The filter only removes an all-zero decimal part, so it never rounds: `$79.50`, `398,50 kr` and a converted `$1,234.05` are unchanged.
- **Structured data keeps its decimals** (`meta-tags`, `schema-*`): search engines get the exact amount. The gift card page is a customer-facing exception and keeps `money`.
- **The repo rule flips:** instead of "a `| money` must sit beside the setting test", plain `| money` outside those files fails `npm run check`.

## Why

- **Less noise, same information.** `$79` and `2 688 kr` read faster and sit better in the 44px-tall cards and the mono price style; a trailing `.00` says nothing.
- **One behavior across markets.** The filter follows the market's own separators, so no per-locale code or regex is needed.
- **Cheaper than the branch.** One filter per price instead of a branch and two filters.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Keep the setting and turn it on by default | Two code paths forever for something the owner has decided; the old setting meant the default looked messy on every fresh install. |
| Round prices to whole numbers | A price with cents (a converted `$1,234.05`) must say so. |
| A Liquid or JavaScript regex that strips the zeros | Separator rules differ per market; Shopify's filter already knows them. |
| Change the store's money format to a no-decimals format | A store-level setting, not ours, and it hides real cents everywhere (checkout, emails). |

## Edge cases and dead ends

- **A store whose money format has no decimals** (`{{amount_no_decimals}}`) is unchanged: there is nothing to trim.
- **The data attribute of the variant chips** (`data-price`) is trimmed too: the page copies it into the visible price when a different option is chosen, so the two never disagree.
- **Checkout** is Shopify's and keeps its own format; the theme's cart ends at the subtotal.
- **Orders already shown with decimals in emails** are outside the theme.
- **A removed setting** leaves `price_trim_zeros` in a store's saved `settings_data.json`; it is ignored.

## Trade-offs we accept

- A merchant who wants `.00` has no switch; editing five lines is the way. The theme's default is the opinionated one.
- Prices in a list can have mixed endings (`$79` next to `$79.50`); that is the honest price.

## How to verify

`npm run test:price-format` (22 checks: main market, Sweden, Canada, JSON-LD) and `npm run check` (the rule). Not measured: the pages' Liquid time with the branches gone (one filter per price instead of a branch and a filter, so expected not to be slower).

## Revisit when

A merchant needs `.00` back (then a setting returns, off the default), or a market's currency format makes the filter leave a trailing zero.
