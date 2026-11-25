# 047. Collection pages open on the collection's own image, and stay as they were without one

Status: accepted
Area: collection page | performance | accessibility
Code: `snippets/collection-hero.liquid`, `sections/main-collection.liquid`, `scripts/test-collection-hero.mjs`, `scripts/lib/collection-image.mjs`

## Context

A collection page opened on a plain title and description, although the merchant has often given the collection an image in the admin. A hero made from that image gives every such collection a strong top of page with no theme editor work. The roadmap asked whether to reuse the `hero` section or render it in `main-collection`, and what "media" means for a collection.

## Decision

- When `collection.image` exists, `sections/main-collection.liquid` renders `snippets/collection-hero.liquid` above the list: the image fills the hero, the collection's title sits over it at the bottom in white, on a gradient overlay (55% at the bottom, 20% at the top). The title is the page's one `h1` and moves out of the page head, so there is exactly one `h1`.
- The hero is 12rem to 20rem tall, `clamp(12rem, 32svh, 20rem)`: small on purpose, so the product list starts in the first screen on a phone (the popovers lesson: a tall hero pushes cards down).
- The description stays below the hero in the page's flow (muted prose, as before). A long rich-text description never grows the hero, and it stays readable text instead of text over a photo.
- The image is the LCP candidate when the section is the first (`section.index > 1`, never `== 1`): eager, `fetchpriority=high`, preloaded by `snippets/image.liquid`. The first four product cards stay eager as before.
- Without an image the page is exactly what it was: no hero, no placeholder, the `h1` in the head. No setting: the collection's own image is the switch, and the merchant removes the hero by removing the image.
- The breadcrumbs stay above the image. A top-level collection renders only the structured data there, so the row takes no space (`:has(.breadcrumbs)`).
- "Media" means `collection.image`: Shopify gives a collection one image. A video or a second image would be a typed metafield and a new decision, not a loose setting.

## Why

- **One snippet, not the `hero` section.** The section's image is an `image_picker` setting and its text are blocks; a JSON template cannot bind either to `collection.image` or `collection.title` (dynamic sources reach metafields in the editor, not the collection's own image). Placing the section would make the merchant pick the same image again, which is the work this removes. The snippet repeats the overlay idea, not the section's settings.
- **Fixed, firm overlay.** The title sits at the bottom, so the floor of the gradient is 55%: white text stays legible on a bright photo without a setting. `sections/hero.liquid` lets a merchant choose, because the merchant chooses its image; here the image is whatever the collection has.
- **Small by default.** The task of a collection page is the product list.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Reuse `sections/hero.liquid` in `templates/collection.json` | Cannot read the collection's image or title; the merchant would pick them again per template. |
| A theme setting for hero height or overlay | The collection's image decides the look; one good default instead of a toggle. |
| The description over the image too | A long description would grow the hero and put paragraphs on a photo. |
| A placeholder hero when there is no image | An empty band is worse than the plain page; the page is complete without it. |

## Edge cases and dead ends

- If you put `{% render 'collection-hero' %}` anywhere but first on the page, pass `priority: false`: two preloaded LCP candidates compete.
- `collection.image` has its own alt text, which is also what `ai-label` reads.
- The theme editor has no image to test with: give a collection one in the admin (`npm run mock:collection-image -- on [handle]` does it on the dev store, `off` removes it).
- A collection image is not resolved by the Section Rendering API differently: facet and pagination updates replace only the product list, so the hero stays while filtering.

## Trade-offs we accept

- A very tall or very wide image is cropped by `object-fit: cover`; the merchant controls that with the image, not a focal point setting.
- The title is always white over the image: it ignores the page's light and dark scheme, like every other text on a photo in the theme.

## How to verify

`npm run test:collection-hero` (15 checks; it gives `mock-outdoor` an image for the run and removes it afterwards).

## Revisit when

Shopify adds media or a second image to collections, or a merchant needs a taller hero.
