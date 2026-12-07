# 049. `og:video` is a product's first hosted video as one mp4, else its YouTube or Vimeo embed

Status: accepted
Area: SEO | social | media
Code: `snippets/meta-tags.liquid`, `scripts/test-og-video.mjs`

## Context

`snippets/meta-tags.liquid` emitted `og:image` only, so a product whose gallery has a video shared as a still. Messengers and social feeds can play a video in the preview when `og:video` is present. The theme already treats video carefully: a YouTube video is a poster until pressed ([decision 018](018-youtube-is-a-poster-until-it-is-pressed.md)), a card preview loads nothing before intent ([decision 017](017-card-video-previews-play-on-hover-or-focus-only.md)), and every asset ships from Shopify's CDN (rule 4).

What the dev store showed (2026-11-25):

- A Shopify-hosted video is `media_type == 'video'` and lists its files as `sources` (`url`, `width`, `height`, `format`, `mime_type`), an `mp4` and an `m3u8` per quality. A YouTube or Vimeo link is `media_type == 'external_video'` with `host`, `external_id` and `aspect_ratio`. Its `embed_url` came back **empty** on the dev store, so the embed address is built from the host and the id.
- The product card already takes `product.media | where: 'media_type', 'video' | first`, so the first hosted video is the one the theme already treats as the product's video.

## Decision

- **On product pages only, for the first hosted video.** Tags: `og:video`, `og:video:secure_url` (the same address), `og:video:type` (the file's `mime_type`, `video/mp4`), `og:video:width`, `og:video:height`, printed once each, after `og:image`.
- **One file: the largest `mp4` up to 1280px wide; the smallest `mp4` when every file is larger.** A preview should not pull a 1080p file, and a crawler cannot play `m3u8`. The pick is one `sort` and a loop capped at 8 files over the video's own sources, no loop over products or options (rule 7).
- **`og:image` stays** as the poster and as the fallback for platforms that do not play video. `og:type` stays `product`. `twitter:card` stays `summary_large_image`: a Twitter player card needs a player page, which the theme does not build.
- **No hosted video: the first YouTube or Vimeo video as a player.** `og:video` and `og:video:secure_url` are the embed address (`https://www.youtube.com/embed/<id>`, `https://player.vimeo.com/video/<id>`), `og:video:type` is `text/html` (how platforms recognise an embeddable player), the width is 1280 and the height follows the video's aspect ratio. This only names an address for the platform that shows a shared link: **the page itself loads nothing from YouTube and a visitor's browser never contacts it**, so decision 018 and rule 4 (no remote assets) are untouched. A hosted video wins over an embedded one, because a file is what platforms can play directly.
- **No setting, no new string.** There is nothing for a merchant to choose; no video, no tags.

## Why

- **The video is already on the product,** and the tags cost a few hundred bytes of markup on the pages that have one.
- **One mp4 is what platforms read.** Several `og:video` entries would be picked between by each platform differently; a single sensible file is predictable.
- **It follows the card's rule:** the first hosted video is the product's video everywhere in the theme.

## Alternatives rejected

| Alternative | Why not |
| --- | --- |
| Emit every mp4 source | Platforms take the first or the last; the result differs per platform. |
| The highest quality available | A 1080p file in a messenger preview is slow to load and often refused for size. |
| Only hosted videos, nothing for YouTube | The first version did this on the reasoning that rule 4 and decision 018 forbid remote addresses. They govern what the page loads, not an address in a meta tag, so that reason was wrong (corrected the same day); most merchants' videos are on YouTube. |
| A Twitter player card | Needs a hosted player page. |
| A theme setting to turn it off | A video in a product is meant to be shared; one good default. |

## Edge cases and dead ends

- **Through `npm run dev` the CDN host is rewritten to `/cdn/`** (the `og:image` shows it too), so the test accepts a path or an https address. The Liquid value is the source's own `url`; it was not read on the storefront itself.
- **The mock video has one mp4 (384 wide),** so the test shows the pick is that file and cannot tell "the largest up to 1280" from "the first": the choice among several sizes is by construction, not by a test. A store with a 1080p upload is the first real case.
- **`embed_url` of an external video is empty,** although the documentation lists it: use `host` and `external_id`. Only `youtube` and `vimeo` are built; any other host prints no tag.
- **An `m3u8` is skipped on purpose;** a product with only an `m3u8` shows no `og:video`.
- **Password-protected stores:** crawlers see the password page, so nothing here matters for them; the tags are for stores that are open.
- **Market and language:** the video is not translated; the tags are the same in every market.

## Trade-offs we accept

- **Whether a platform plays the video is up to the platform,** and each has size and format rules the theme does not verify (no preview was checked in a real messenger). An embedded player also needs the video to allow embedding, and X needs a separate player card the theme does not build.
- **A product whose first video is a long file** still shares that file; the merchant controls which video comes first in the media order.

## How to verify

`npm run dev`, then `npm run test:og-video` (the five tags once each for a hosted video, the chosen file against the Admin API's list, the image tags unchanged, the YouTube embed fallback, and no tag for a product without a video, the home page or a collection). `npm run check`. View source on a product with a video. Not measured: a link preview in a real platform, a Vimeo video (only YouTube is in the mock data) and a product with several mp4 sizes.

## Revisit when

A store reports that a platform refuses the file (lower the width cap), a Twitter player page exists, Shopify fills `embed_url` for external videos, or Shopify adds an `og:video` of its own to the Online Store head.
