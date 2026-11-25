/**
 * Gives a collection of the dev store an image (the gradient the hero mock uses, uploaded to Files once), or takes it away.
 * Used by scripts/mock-collection-image.mjs and scripts/test-collection-hero.mjs. Only the configured dev store is touched.
 */
import { admin, userErrors } from './admin.mjs';
import { uploadImage } from './placeholders.mjs';

const COLLECTION = 'query SingiCollection($handle: String!) { collectionByHandle(handle: $handle) { id image { url } } }';
const UPDATE = 'mutation SingiCollectionImage($input: CollectionInput!) { collectionUpdate(input: $input) { collection { id image { url } } userErrors { field message } } }';
const FILE = 'query SingiHeroFile { files(first: 1, query: "filename:singi-hero") { nodes { id ... on MediaImage { image { url } } } } }';

const fail = (result) => {
  const errors = userErrors(result);
  if (errors.length) throw new Error(errors.join('; '));
};

const find = async (handle) => {
  const { collectionByHandle } = await admin(COLLECTION, { handle });
  if (!collectionByHandle) throw new Error(`No collection "${handle}" on the dev store (npm run mock:apply creates the mock ones).`);
  return collectionByHandle;
};

export const setCollectionImage = async (handle) => {
  const collection = await find(handle);
  let { files } = await admin(FILE);
  if (!files.nodes.length) {
    await uploadImage('singi-hero', 'A soft gradient used as the hero image');
    ({ files } = await admin(FILE));
  }
  const src = files.nodes[0]?.image?.url;
  if (!src) throw new Error('The hero image file has no URL yet; try again in a few seconds.');
  const result = await admin(UPDATE, { input: { id: collection.id, image: { src, altText: 'A soft gradient used as the collection image' } } });
  fail(result);
};

export const clearCollectionImage = async (handle) => {
  const collection = await find(handle);
  if (!collection.image) return;
  const result = await admin(UPDATE, { input: { id: collection.id, image: null } });
  fail(result);
};
