# 052. JavaScript is linted by oxlint, with correctness rules only

Status: accepted
Area: tooling
Code: `.oxlintrc.json`, `package.json` (`lint`, `check`), `.githooks/pre-commit`

## Context

`npm run check` had no JavaScript lint: `tsc` finds type errors and Prettier checks Liquid, but nothing flagged unused variables, loose `!=`, a bare expression statement or a control character in a regex in the 24 modules of `assets/` and the 94 scripts. [Decision 039](039-dev-tooling-stays-dependency-free.md) keeps hooks to seconds. The roadmap asked to measure Biome, oxlint and ESLint on this repo and pick one.

Measured on this repo on 2026-12-07 (`assets` and `scripts`, 185 files, three runs each, warm):

| Tool | Time | Notes |
| --- | --- | --- |
| oxlint 1.x | 0.03 s | native binary, no config needed, correctness category by default |
| Biome | 0.06 s | native; its lint rules are broader and noisier on this code (`noDescendingSpecificity` on CSS in template strings, style rules) |
| ESLint 9 (recommended) | 0.45 s | needs a flat config with the browser and Node globals per folder; about 15 times slower than oxlint, still under half a second |

The 13 times in the roadmap item came from another repository; here all three are fast, so speed is not the deciding factor. Coverage and setup are.

## Decision

- **oxlint, as a devDependency** (like Prettier and `tsc`; nothing ships to visitors). `npm run lint` runs `oxlint assets scripts`, and it is part of `npm run check` (so CI runs it) and of the pre-commit hook on the staged `assets/*.js`, `scripts/*.mjs` and `scripts/lib/*.mjs`.
- **One config file, correctness rules only**: the `correctness` category as errors, plus `no-unused-vars`, `eqeqeq` and `no-empty` (empty `catch {}` is allowed: guarding `localStorage` and `try`-wrapped optional work is intentional here). No style rules: Prettier owns formatting and taste is not a lint.
- **What the first run found was fixed, not ignored:** unused variables and a catch parameter, a loose `!=` between a number and a dataset string (now `String(...) !==`), `dialog.open || dialog.showModal()` as a statement (now an `if`), and one regex that matches the ANSI escape on purpose (one inline `oxlint-disable-next-line` with the reason). No blanket ignores.

## Why

- **Smallest thing that finds real bugs.** A native binary with no plugins to wire and no per-folder globals; the whole config is a few lines.
- **Biome's extra rules are not wanted.** We already have Prettier for Liquid and decided not to format JavaScript with a second tool; Biome's formatter would be unused and its style lints would add churn.
- **ESLint would work**, but it needs a config per environment (browser assets, Node scripts, the page code inside `page.evaluate` strings) and is the slowest; nothing it adds is needed for correctness checks.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Biome | Broader rules we would have to turn off one by one; its formatter would sit unused. |
| ESLint | 15 times slower than oxlint here and needs a multi-environment config; no rule we need is missing from oxlint. |
| All oxlint plugins (unicorn, typescript, oxc) | The `unicorn` rules flagged 20 regex `^`/`$` tests in the scripts as errors: taste, not correctness. |

## Edge cases and dead ends

- **Globs in a shell variable do not expand in zsh**, so the first timings linted nothing (0.02 s with "No files found"). The numbers above are from directories.
- **Browser code inside `page.evaluate` in the scripts** uses `document` and `window`; the environment is set to browser and Node together, so it does not report undefined globals. A real undefined name in such code is therefore not caught.
- **The lint scope is the two folders as directories** (`assets` and `scripts`, subfolders included), so `scripts/pixels/*.js` and `scripts/lh-auth.cjs` are linted too; none reported anything.

## Trade-offs we accept

- A new devDependency (the rules for runtime dependencies are unchanged: nothing is added to `assets/`).
- Only correctness is linted. Style stays with Prettier and the repo rules in `scripts/check.mjs`.

## How to verify

`npm run lint` (0.03 s, no output when clean), `npm run check` (about 1.8 s in total). Not measured: CI time on a cold install.

## Revisit when

A class of bug gets through that a rule would catch (turn that rule on), or the scripts grow type annotations (then `typescript` lint rules may earn their place).
