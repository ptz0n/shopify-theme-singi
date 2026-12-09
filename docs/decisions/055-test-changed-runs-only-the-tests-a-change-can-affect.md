# 055. `npm run test:changed` runs only the tests a change can affect; the full suite stays the pre-push gate

Status: accepted
Area: tooling | testing
Code: `scripts/test-changed.mjs`, `scripts/test-map.mjs`, `scripts/test-all.mjs` (timings, parallel setup, the defaults check), `scripts/check.mjs` (the map rule)

## Context

`npm run test:all` takes about 7 to 15 minutes (442 s and 860 to 894 s in recent runs, for about 1500 s of test time), so it was run rarely and a change was checked late. The goal (owner, 2026-12-07): fast iteration. Measured before changing anything:

- **The tail was two waits on Shopify, not the driver.** `tag-filters` took 500 s (a ceiling of 420 s waiting for a collection's tag list that never refreshed) and `price-format`, as a browser test, 125 s. An average test is about 17 s because it talks to a remote Shopify dev store; the wall time is set by the slowest tests (`store-bar` 117 s alone, `media`, `zoom`, `unit-price` 23 s) and by the setup waits for settings to reach the storefront. Fixed `sleep` calls add up to a few seconds per test, not the bulk. So a faster runtime or driver (Bun, Flashwright: evaluated and not adopted, see below) would not help much.
- **A one-test run cost 34 s for 23 s of test:** about 11 s was resetting the dev theme's settings and waiting for the storefront to show them, every time.
- **Most changes touch one area.** A price change cannot break the sitemap test.

## Decision

- **`npm run test:changed`** reads the files changed against `HEAD` (staged, unstaged and new; `-- --since <ref>` for a branch or the last commits) and runs the tests that can be affected, through `test:all --only ...` (so settings and phases are handled the same way). `-- --list` only prints the tests and why.
- **The map is a small file, `scripts/test-map.mjs`**, not a table of every file: a changed `scripts/test-<name>.mjs` runs `<name>`; a theme file named like a test runs that test; a handful of rules add the tests that share a page (a card, the product page, the cart, the header, the head) and the groups are written down once. A change to the shared files (layout, tokens, `base.css`, `utils.js`, `soft-nav.js`, locales, settings, templates, mock data) or to a theme file no rule knows **runs everything**. Docs and tooling run nothing.
- **It errs on the side of running more**, never fewer: an unknown file is the whole suite, and every rule lists every test that renders or drives the file. `npm run check` fails when the map names a test that does not exist.
- **`test:all` keeps the full run as the gate before a push**, and learned three things from the measurement: it orders the tests by **the seconds each took in the last run** (`.audit/test-timings.json`, ignored by git), not a hand-kept list; the phase 2 setup steps (settings, the announcement bar section, two alternates, the sale entry) and the restore **run side by side**; and it **skips the settings reset and the wait when the dev theme is already at the test defaults** (`--keep` leaves them there), so a loop of `test:changed -- --keep` pays for the reset once.

## Why

- **The cheapest test is the one you do not run.** A price change now runs 9 tests in 73 to 87 s instead of the whole suite.
- **Conservative by construction.** A wrong "skip" is the only dangerous mistake, so the default for anything unknown is everything, and the pre-push gate is unchanged.
- **No second source of truth for what a file does.** The map is names and a few groups, checked by `npm run check`; the decision records' `Code:` lines were not used because only 22 of 54 name their tests.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Bun as the runtime | The tests are mostly waiting on Shopify; Bun's `puppeteer-core` support is unverified, and the lints already take 1.9 s. |
| Flashwright (a Playwright fork) | Needs all 50 Puppeteer scripts ported to Playwright first; its gains are in the driver, not in remote waits; a two-month-old single-maintainer fork would run with the Admin API token in its environment. Revisit when it has more maintainers and a Puppeteer migration path. |
| A dependency graph of Liquid `render` calls | Accurate but a parser to maintain; a named map is enough when the fallback is everything. |
| Auto-detecting the files a test loads from the HTML | The storefront HTML names assets, not the snippets and blocks that rendered it. |
| A watch mode that reruns on save | The dev server already syncs on save; the cost is the test, not the trigger. `test:changed` is the command to bind to it. |

## Edge cases and dead ends

- **`test-all` picks up every `test:*` script**, so `test:changed` (a command, not a test) had to be excluded or the suite would have run itself.
- **The map is relative to a test's own file name:** a new test needs no entry to run in the full suite, and runs in `test:changed` when its own script changes or a theme file shares its name. Add the groups it belongs to in `scripts/test-map.mjs` when it covers shared files.
- **The dev theme rests with the cookie dialog on** (decision 046) after a run that restores the defaults, so the next run must reset it: `--keep` is how a loop avoids that, and a plain `npm run test:all` puts the resting state back.
- **Parallel setup is only for steps that touch different things** (`settings_data.json`, `header-group.json`, two metafields, one entry). Two writes to the same theme file would race.
- **The Sale badge entry is state too.** `sale-badge (no entry)` deletes it, and a metaobject change reaches the storefront with the same delay as a setting: the first loop of `--keep` runs failed `sale-badge` until the runner waited for the card to show (or not show) "Sale" after deleting and after restoring the entry. `--keep` therefore only chooses where the *settings* rest; the entry and the alternates are always put back.
- **A collection's tag list can stay stale for a long time** (`collection.all_tags`; a group of tags that were all there already, removed and added again, was missing for 16 minutes on the dev store), and **any new tag on any product refreshes it** (the missing group appeared within 40 s of adding an unrelated tag). `tag-filters` now adds a throwaway tag, new on every run and without a colon, and removes it at the end: 500 s became 19 s. `option-links` used to remove and re-add the tee's `Size` tags on every run, which is what made the list stale; it now leaves the tee's tags alone and tries the hyphen-form tag on a product that has none.
- **`store-bar` took 150 s and now takes 86 s.** Its waits were five browser visits in a row, four times, and one hard-coded 4 s sleep behind a wait that could never fail (`country === 'US'` is always true); an entry reaches the storefront 15 to 30 s after it is written, which is the real floor. Now a wait is two rounds of six `fetch` probes (the country is set from Node: the dev server has one storefront session for every client), checks that only need markup use `fetch`, and the second wave of entries is written without waiting and observed (Canada's message) after the Sweden checks that cannot be affected by it. The assumption: the entry list reaches the storefront as one snapshot, so a visible change in the wave means all of it arrived.
- **Chrome's back-forward cache made later page loads wait 30 to 60 s.** A test that loads many pages in one tab kept the earlier pages alive in the bfcache with their requests still open (the product pages' `?view=recent` fetches and the CDN image variants hung on the dev proxy), and Chrome's limit of six connections per host then made the next navigation wait for a free socket. That was the 54 s page load in `placeholders`, the 58 s one in `badges` and the 38 s check run in `media`, and why `video-muted` took 9 s alone and 63 s after another test. Every browser test now launches Chrome with `--disable-features=BackForwardCache`: `badges` 68 s to 10 s, `placeholders` 64 s to 9 s, `media` 70 s to about 30 s. `scripts/lib/navigate.mjs` (`open`: DOMContentLoaded, then at most 5 s for the load event) is the second guard for the tests that wait on images, and `media` uses a new page for each URL.
- **Two tests that change and read the same product's tags must not overlap**: `test:all` has an `EXCLUSIVE` list (`option-links`, `tag-filters`) and never runs them at the same time.
- **The alternates are metafields and arrive on their own schedule**: with the setup in parallel, `hreflang` failed until the runner waited for the product and the home page to show the alternates.
- **`price-format` took 125 s** as a browser test (three markets, three pages each) and 9 s as a `fetch` test: every price is in the server-rendered HTML, so tests of markup need no browser.
- **`--no-setup`** skips the setup phases altogether and is only right when the theme is already in the state the selected tests expect.

## Trade-offs we accept

- A rule can be wrong in the other direction (a test that does cover a file but is not listed). The full suite before every push is the net, and a test that failed there gets its file added to the map.
- The timings file is local: a fresh clone orders by the fallback list for its first run.

## How to verify

`npm run test:changed -- --list` after touching a file; `npm run test:changed`. Measured on the dev store (2026-12-07): a change to `snippets/price.liquid` selects 9 tests and two consecutive runs with `--keep` took 73 s and 87 s wall (the Sale badge entry's round trip to the storefront is about half of that); two runs of `test:all -- --only unit-price,quantity --keep` took 24 s and 23 s (the second skipped the reset), against 34 s for one test before. The full suite after the first round: 54 of 54 in 429 s (894 s before the changes); after the back-forward cache fix: 54 of 54 in 305 s, with the tests alone adding up to 601 s (about 1500 s before). The slowest now: `store-bar` 77 s, `zoom` 42 s, `media` 34 s. Not measured: how often the map misses a test over a month of use.

## Revisit when

A change that broke a test was not selected by `test:changed` (add the rule), or the tests move to a runner with parallel workers on one shared session, which would change what can run side by side.
