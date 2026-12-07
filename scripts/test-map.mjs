/**
 * Which browser tests cover which files (decision 055). `npm run test:changed` reads the git diff and runs only the tests a change can affect.
 * It errs on the side of running more: a theme file no rule matches runs every test, and a rule lists every test that renders or drives the file.
 *
 *  - a changed `scripts/test-<name>.mjs` runs `<name>`;
 *  - a theme file whose name is a test's name (`snippets/unit-price.liquid`, `assets/cart-drawer.js`, `sections/store-bar.liquid`) runs that test;
 *  - the RULES below add the tests that share it (a price is on the cards, the product page, the cart, ...);
 *  - the files every page loads (layout, tokens, base.css, utils.js, soft-nav.js, locales, settings_schema.json, mock data) run everything;
 *  - docs, tooling and the other scripts run nothing.
 */

/** A group of tests that render the same page, so a file of that page runs all of them. */
export const GROUPS = {
  productPage: [
    'details',
    'sticky-buy',
    'media',
    'zoom',
    'quantity',
    'option-label',
    'size-memory',
    'siblings',
    'option-links',
    'og-video',
    'badges',
    'sale-badge',
    'breadcrumbs',
    'price-format',
    'unit-price',
    'favorites',
    'placeholders',
    'usp',
    'features',
    'related',
    'recent',
    'order-table',
    'contextual',
    'video-muted',
  ],
  cards: [
    'quick-add',
    'quick-buy',
    'card-type',
    'card-video',
    'badges',
    'sale-badge',
    'product-row',
    'price-format',
    'favorites',
    'image-ratio',
    'placeholders',
    'facets',
    'search',
    'related',
    'recent',
    'view',
    'tag-filters',
  ],
  collectionPage: ['facets', 'view', 'tag-filters', 'collection-hero', 'option-links', 'card-type', 'breadcrumbs', 'hreflang'],
  cart: ['cart-drawer', 'favorites', 'favorites-link', 'quantity', 'quick-add', 'price-format', 'order-table'],
  header: ['search', 'search-recent', 'recent', 'popovers', 'favorites-link', 'store-bar', 'announcement', 'consent', 'blocks'],
  head: ['hreflang', 'sitemap', 'og-video', 'tag-filters', 'breadcrumbs', 'blocks'],
};

/** [pattern on the changed path, tests it runs]. The first matching rules all apply (they are unioned). */
export const RULES = [
  [/^snippets\/price\.liquid$/, ['price-format', 'unit-price', 'details', 'favorites', 'quick-buy', 'sale-badge', 'search', 'product-row', 'recent']],
  [/^blocks\/_variant-picker\.liquid$|^assets\/product-form\.js$/, [...GROUPS.productPage, 'quick-buy', 'cart-drawer']],
  [/^sections\/main-product\.liquid$|^blocks\/_(?!color-siblings)[a-z-]+\.liquid$/, GROUPS.productPage],
  [/^blocks\/_color-siblings\.liquid$|^snippets\/swatch-background\.liquid$|^scripts\/lib\/siblings\.mjs$/, ['siblings', 'option-label', 'details']],
  [
    /^snippets\/(product-card|badge|badge-pick|placeholder|placeholder-pick|product-grid)\.liquid$|^assets\/(quick-add|quick-buy|image-tone)\.js$|^sections\/quick-buy\.liquid$/,
    GROUPS.cards,
  ],
  [
    /^snippets\/(facets|tag-facets|tag-chips|tag-page|view-toggle|pagination|collection-hero)\.liquid$|^sections\/main-(collection|list-collections)\.liquid$|^assets\/(facets|show-more)\.js$/,
    GROUPS.collectionPage,
  ],
  [
    /^sections\/(main-cart|cart-drawer)\.liquid$|^assets\/(cart-items|cart-drawer|wishlist|quantity-input)\.js$|^snippets\/(wishlist-item|quantity-input|tracking-cart)\.liquid$/,
    GROUPS.cart,
  ],
  [
    /^sections\/(header|predictive-search|footer)\.liquid$|^assets\/(predictive-search|recently-viewed|localization)\.js$|^snippets\/(search-results|localization-selector)\.liquid$/,
    GROUPS.header,
  ],
  [/^snippets\/(meta-tags|schema-[a-z]+|breadcrumbs)\.liquid$|^scripts\/lib\/(alternates|tags)\.mjs$|^scripts\/(alternates|tags)\.mjs$/, GROUPS.head],
  [/^sections\/(store-bar|announcement-bar)\.liquid$|^assets\/announcement-bar\.js$|^scripts\/(lib\/)?stores\.mjs$/, ['store-bar', 'announcement']],
  [/^snippets\/consent-dialog\.liquid$|^assets\/(consent|tracking)\.js$|^snippets\/tracking-[a-z]+\.liquid$/, ['consent', 'newsletter-consent']],
  [/^snippets\/newsletter\.liquid$|^blocks\/newsletter\.liquid$/, ['newsletter', 'newsletter-consent', 'blocks']],
  [
    /^sections\/hero\.liquid$|^blocks\/(accordion|button|group|heading|image|quote|spacer|text)\.liquid$|^sections\/(content|featured-collection)\.liquid$/,
    ['hero', 'blocks'],
  ],
  [/^blocks\/(usp-list|_usp-item)\.liquid$/, ['usp', 'blocks']],
  [/^blocks\/(feature-list|_feature-item)\.liquid$/, ['features', 'blocks']],
  [/^snippets\/(payment-icons)\.liquid$|^blocks\/payment-icons\.liquid$/, ['payment-icons', 'blocks']],
  [/^snippets\/social-links\.liquid$/, ['social-links']],
  [/^snippets\/(product-zoom)\.liquid$|^assets\/(zoom|embed)\.js$/, ['zoom', 'media', 'video-muted', 'card-video']],
  [/^blocks\/related-products\.liquid$/, ['related']],
  [/^blocks\/recently-viewed\.liquid$/, ['recent', 'search-recent']],
  [/^assets\/order-table\.js$|^blocks\/_variants-table\.liquid$/, ['order-table']],
  [/^assets\/styleguide\.js$|^sections\/main-styleguide\.liquid$/, ['blocks']],
  [/^scripts\/lib\/badges\.mjs$|^scripts\/badges\.mjs$/, ['badges', 'sale-badge']],
  [/^scripts\/(lib\/)?(collection-image)\.mjs$|^scripts\/mock-collection-image\.mjs$/, ['collection-hero']],
];

/** Files every page loads or every test uses: a change runs everything. */
export const EVERYTHING =
  /^(layout\/|snippets\/(tokens|theme-init|skeletons|image|icon|ai-label|meta-list)\.liquid$|assets\/(base\.css|utils\.js|soft-nav\.js)$|config\/|locales\/|scripts\/mock-data\.mjs$|scripts\/lib\/(admin|crawl-sign)\.mjs$|templates\/)/;

const THEME = /^(blocks|sections|snippets|assets|layout|templates|config|locales)\//;

/** @returns {{ tests: string[] | 'all', reasons: Map<string, string[]> }} the tests a set of changed paths can affect, and why */
export const testsFor = (files, allTests) => {
  const names = new Set(allTests);
  const tests = new Set();
  const reasons = new Map();
  const add = (name, why) => {
    if (!names.has(name)) return;
    tests.add(name);
    reasons.set(name, [...(reasons.get(name) ?? []), why]);
  };
  for (const file of files) {
    const own = /^scripts\/test-([\w-]+)\.mjs$/.exec(file)?.[1];
    if (own && names.has(own)) {
      add(own, file);
      continue;
    }
    if (EVERYTHING.test(file)) return { tests: 'all', reasons: new Map([['all', [file]]]) };
    let matched = false;
    const stem = file
      .replace(/^.*\//, '')
      .replace(/\.[a-z]+$/, '')
      .replace(/^_/, '');
    if (THEME.test(file) && names.has(stem)) {
      add(stem, file);
      matched = true;
    }
    for (const [pattern, list] of RULES) {
      if (!pattern.test(file)) continue;
      matched = true;
      for (const name of list) add(name, file);
    }
    if (!matched && THEME.test(file)) return { tests: 'all', reasons: new Map([['all', [`${file} (no rule: run everything)`]]]) };
  }
  return { tests: [...tests].sort(), reasons };
};

/** Every test a rule or group names must exist (a typo would silently skip a test). */
export const unknownNames = (allTests) => {
  const names = new Set(allTests);
  const used = [...Object.values(GROUPS).flat(), ...RULES.flatMap(([, list]) => list)];
  return [...new Set(used)].filter((name) => !names.has(name)).sort();
};
