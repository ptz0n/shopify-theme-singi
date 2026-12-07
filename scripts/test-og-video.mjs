#!/usr/bin/env node
/**
 * Tests the og:video tags of a product page (decision 049). They are plain <head> tags, so this reads the HTML; no browser is needed.
 *  - a product with a Shopify-hosted video gets og:video, og:video:secure_url, og:video:type, og:video:width and og:video:height, once each,
 *    for one mp4 (the largest one up to 1280px wide, checked against the files the Admin API lists), and the og:image tags and og:type stay;
 *  - a product whose only video is a YouTube link gets the embed address as a text/html player at 1280 wide (the aspect ratio gives the height), and
 *    a hosted video wins over an embedded one;
 *  - a product without a video, the home page and a collection have no og:video tag.
 *
 *   npm run dev                (in one terminal)
 *   npm run test:og-video      (in another)
 *
 * Needs the mock products (npm run mock:apply) and the app token in .env; mock-card-video needs ffmpeg when it is created, to have a video.
 * Through the dev server the CDN host is rewritten to /cdn/ (the og:image shows it too), so a path or a https address both count as an address.
 */
import { admin } from './lib/admin.mjs';

const base = (process.env.SINGI_URL || 'http://127.0.0.1:9292').replace(/\/$/, '');
let failures = 0;
let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.log(`  FAIL  ${message}`);
  }
};

const get = async (path) => {
  const response = await fetch(`${base}${path}`);
  return response.text();
};
/* every <meta property="og:..."> of the page, name to the list of contents (a tag may appear more than once) */
const tags = (html) => {
  const found = {};
  for (const [, name, content] of html.matchAll(/<meta property="(og:[^"]+)" content="([^"]*)"/g)) (found[name] ??= []).push(content);
  return found;
};
const fileName = (address) => address.split('?')[0].split('/').pop();

const SOURCES = `query SingiVideoSources($handle: String!) {
  productByIdentifier(identifier: { handle: $handle }) {
    media(first: 20) { nodes { ... on Video { sources { url width height format mimeType } } } }
  }
}`;

try {
  /* a hosted video */
  const video = tags(await get('/products/mock-card-video'));
  for (const name of ['og:video', 'og:video:secure_url', 'og:video:type', 'og:video:width', 'og:video:height']) {
    ok(video[name]?.length === 1, `${name} appears once on a product with a hosted video (${video[name]?.length ?? 0})`);
  }
  const address = video['og:video']?.[0] ?? '';
  ok(/\.mp4$/.test(address.split('?')[0]) && /^(https:\/\/|\/cdn\/)/.test(address), `og:video is an mp4 address (${address.slice(0, 90)})`);
  ok(video['og:video:secure_url']?.[0] === address, 'og:video:secure_url is the same address');
  ok(video['og:video:type']?.[0] === 'video/mp4', `og:video:type is video/mp4 (${video['og:video:type']?.[0]})`);
  const width = Number(video['og:video:width']?.[0]);
  const height = Number(video['og:video:height']?.[0]);
  ok(width > 0 && height > 0, `the size is a positive width and height (${width}x${height})`);
  ok(video['og:image']?.length === 1 && video['og:image:width']?.length === 1 && video['og:image:alt']?.length === 1, 'the image tags stay: the poster and fallback');
  ok(video['og:type']?.[0] === 'product', `og:type stays product (${video['og:type']?.[0]})`);

  /* which file: the largest mp4 up to 1280 wide, the smallest when none is that small */
  const { productByIdentifier: product } = await admin(SOURCES, { handle: 'mock-card-video' });
  const mp4 = (product?.media.nodes.find((n) => n.sources)?.sources ?? []).filter((s) => s.format === 'mp4').sort((a, b) => a.width - b.width);
  ok(mp4.length > 0, `the Admin API lists mp4 files for the video (${mp4.map((s) => s.width).join(', ')})`);
  const small = mp4.filter((s) => s.width <= 1280);
  const expected = small.length ? small.at(-1) : mp4[0];
  ok(
    expected && fileName(address) === fileName(expected.url),
    `the file is the largest up to 1280px wide (${expected?.width}px) (${fileName(address)} against ${expected && fileName(expected.url)})`,
  );
  ok(expected && width === expected.width && height === expected.height, `the size is that file's (${width}x${height} against ${expected?.width}x${expected?.height})`);

  /* no video tags where there is no hosted video */
  /* an embedded video is the fallback: its embed address as a player */
  const embed = tags(await get('/products/mock-video-gallery'));
  for (const name of ['og:video', 'og:video:secure_url', 'og:video:type', 'og:video:width', 'og:video:height']) {
    ok(embed[name]?.length === 1, `${name} appears once on a product with a YouTube video and no hosted one (${embed[name]?.length ?? 0})`);
  }
  ok(
    embed['og:video']?.[0] === 'https://www.youtube.com/embed/dQw4w9WgXcQ' && embed['og:video:secure_url']?.[0] === embed['og:video']?.[0],
    `og:video is the YouTube embed address (${embed['og:video']?.[0]})`,
  );
  ok(embed['og:video:type']?.[0] === 'text/html', `og:video:type is text/html, a player and not a file (${embed['og:video:type']?.[0]})`);
  ok(
    embed['og:video:width']?.[0] === '1280' && Math.abs(Number(embed['og:video:height']?.[0]) - 720) <= 20,
    `the player is 1280 wide and about 720 high from the aspect ratio (${embed['og:video:width']?.[0]}x${embed['og:video:height']?.[0]})`,
  );
  ok(embed['og:image']?.length === 1 && embed['og:type']?.[0] === 'product', 'the image and type tags stay');
  ok(!/youtube\.com/.test(video['og:video']?.[0] ?? ''), 'a product with a hosted video points at the file, not at an embed');

  for (const [label, path] of [
    ['a product without a video', '/products/mock-classic-tee'],
    ['the home page', '/'],
    ['a collection', '/collections/mock-outdoor'],
  ]) {
    const found = tags(await get(path));
    ok(!Object.keys(found).some((name) => name.startsWith('og:video')), `${label}: no og:video tag`);
    if (path.startsWith('/products')) ok(found['og:image']?.length === 1, `${label}: the og:image is still there`);
  }
} catch (error) {
  failures += 1;
  console.log(`  FAIL  ${error.message}`);
}
console.log(failures ? `\n${failures} of ${checks} checks failed.` : `\nAll ${checks} checks passed.`);
process.exit(failures ? 1 : 0);
