/**
 * Opens a page for a browser test without waiting for the load event for as long as it takes (decision 055). The load event waits for every image, and on the dev server an
 * image width Shopify's CDN has not resized yet can take 30 to 60 seconds (placeholders: 54 s on one page, badges: 58 s, media: 30 s of goto timeout on every run), while
 * the checks only need the server-rendered page. So: wait for DOMContentLoaded, then for the load event for at most `settle` ms (5 s: normal pages are done in 1 to 2 s).
 *
 * @param {import('puppeteer-core').Page} page
 * @param {string} url
 * @param {{ settle?: number }} [options]
 */
export const open = async (page, url, { settle = 5000 } = {}) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.readyState === 'complete', { timeout: settle }).catch(() => {});
  return response;
};
