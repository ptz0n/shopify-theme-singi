#!/usr/bin/env node
/**
 * Gives a dev store collection an image, or takes it away, to see the collection page's hero
 * (docs/decisions/047-collection-pages-open-on-the-collections-own-image.md).
 *
 *   npm run mock:collection-image -- on [handle]     default handle: mock-outdoor
 *   npm run mock:collection-image -- off [handle]
 */
import { clearCollectionImage, setCollectionImage } from './lib/collection-image.mjs';

const [mode, handle = 'mock-outdoor'] = process.argv.slice(2);
if (!['on', 'off'].includes(mode)) {
  console.error('Usage: npm run mock:collection-image -- on|off [handle]');
  process.exit(2);
}
try {
  await (mode === 'on' ? setCollectionImage : clearCollectionImage)(handle);
  console.log(`${handle}: image ${mode}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
