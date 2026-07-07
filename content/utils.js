/**
 * ProWebScraper - shared utilities for listing page extraction
 */

(function initPWSUtils() {
  if (window.PWSUtils) return;

const PWS_NS = 'pws-listing-counter';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeUrl(href, base = window.location.href) {
  try {
    const url = new URL(href, base);
    url.hash = '';
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

function getPathname(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function getPathDepth(url) {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).length;
  } catch {
    return 0;
  }
}

function isSameOrigin(urlA, urlB) {
  try {
    return new URL(urlA).origin === new URL(urlB).origin;
  } catch {
    return false;
  }
}

function isUtilityPath(path) {
  return /\/(cart|checkout|login|register|account|search|wishlist|compare|customer|review)\b/i.test(path);
}

function isLikelyCategoryListingPath(path) {
  if (/\/collections\/[^/]+\/?$/i.test(path)) return true;
  return /\/(women|men|kids|boys|girls|sale|new|shop|category|categories)\/[^/]+\.html?$/i.test(path);
}

function hasPlatformPdpPattern(urlOrPath) {
  const path = urlOrPath.includes('://') ? getPathname(urlOrPath) : urlOrPath;
  return (
    /\/catalog\/product\/view\//i.test(path) ||
    /\/products\/[^/]+\/?$/i.test(path) ||
    /\/product\/\d+\//i.test(path) ||
    /\/product\/[^/]+\/?$/i.test(path) ||
    /\/p\/[^/]+\/?$/i.test(path) ||
    /\/dp\/[A-Z0-9]+/i.test(path) ||
    /\/item\/[^/]+\/?$/i.test(path)
  );
}

function isSlugPdpPath(detailPath, listingPath) {
  const detailFile = detailPath.split('/').filter(Boolean).pop() || '';
  const listingFile = listingPath.split('/').filter(Boolean).pop() || '';
  if (!detailFile || detailFile === listingFile) return false;
  if (isLikelyCategoryListingPath(detailPath)) return false;

  const detailDepth = detailPath.split('/').filter(Boolean).length;
  const listingDepth = listingPath.split('/').filter(Boolean).length;

  if (/\.html?$/i.test(detailFile) || /-[a-z0-9]{3,}/i.test(detailFile)) {
    if (detailDepth === 1 && listingDepth >= 2) return true;
    if (detailDepth >= listingDepth && detailFile !== listingFile) return true;
  }

  return detailDepth > listingDepth;
}

function urlLooksLikeDetailPage(url, listingUrl) {
  const normalized = normalizeUrl(url);
  const listing = normalizeUrl(listingUrl);
  if (!normalized || !listing || normalized === listing) return false;
  if (!isSameOrigin(normalized, listing)) return false;

  const detailPath = getPathname(normalized);
  const listingPath = getPathname(listing);
  if (detailPath === listingPath) return false;
  if (isUtilityPath(detailPath)) return false;
  if (hasPlatformPdpPattern(detailPath)) return true;
  if (isSlugPdpPath(detailPath, listingPath)) return true;

  const detailDepth = getPathDepth(normalized);
  const listingDepth = getPathDepth(listing);

  return (
    /\/(product|products|item|items|pd|sku|detail|shop|goods|dp)\//i.test(detailPath) ||
    detailDepth > listingDepth
  );
}

function getVisibleText(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}

function isVisible(el) {
  if (!el?.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isCountable(el) {
  if (!el?.isConnected) return false;
  return window.getComputedStyle(el).display !== 'none';
}

function isInsideExcludedArea(el) {
  return !!el.closest(
    'nav, header, footer, [role="navigation"], [role="banner"], [role="contentinfo"], ' +
    '.pagination, .pager, .pages, [class*="breadcrumb" i]'
  );
}

function isSwatchOrVariantLink(a) {
  const cls = (a.className || '').toString().toLowerCase();
  if (/swatch|color-option|variant-option/i.test(cls)) return true;
  return !!a.closest('.swatch-option, [class*="swatch" i], [class*="color-option" i]');
}

const TILE_SELECTORS = [
  'div.product[id^="prod-"]',
  '[id^="prod-"].product',
  '#product-grid > li',
  '#product-grid > div',
  '#product-grid .grid__item',
  'ul#product-grid > li',
  '.product-grid .grid__item',
  '.collection-product-grid .grid__item',
  'li.product-item',
  '.product-item',
  '.product-card-wrapper',
  '.card-wrapper.product-card-wrapper',
  '.products.list.items > .item',
  '.product-items > .item',
  '[data-product-id]',
  'article.product',
  '.product-card',
  '.product-tile'
];

const GRID_PARENT_SELECTORS = [
  '#product-grid',
  'ul#product-grid',
  '.collection-product-grid',
  '.product-grid-container',
  '.products.list.items',
  '.product-items',
  'ol.products',
  'ul.products'
];

function looksLikeListingCard(el) {
  if (!isCountable(el) || isInsideExcludedArea(el)) return false;
  if (!el.querySelector('a[href], img, picture')) return false;

  const cls = (el.className || '').toString().toLowerCase();
  if (/product|grid__item|grid-item|card-wrapper|item-product|product-tile/.test(cls)) return true;

  const hasImg = el.querySelector('img, picture');
  const hasPrice = el.querySelector('[class*="price" i], [data-price-amount]');
  const hasTitle = el.querySelector('h2, h3, h4, [class*="title" i], [class*="name" i]');
  return !!(hasImg && (hasPrice || hasTitle));
}

function findTilesBySelector() {
  let best = [];
  TILE_SELECTORS.forEach((sel) => {
    const items = Array.from(document.querySelectorAll(sel)).filter(
      (el) => isCountable(el) && !isInsideExcludedArea(el) && looksLikeListingCard(el)
    );
    if (items.length > best.length) best = items;
  });
  return best;
}

function findTilesByGridChildren() {
  let best = [];

  GRID_PARENT_SELECTORS.forEach((sel) => {
    document.querySelectorAll(sel).forEach((parent) => {
      if (!isCountable(parent) || isInsideExcludedArea(parent)) return;
      const children = Array.from(parent.children).filter(
        (el) => isCountable(el) && !isInsideExcludedArea(el) && looksLikeListingCard(el)
      );
      if (children.length > best.length) best = children;
    });
  });

  return best;
}

function findTilesByRepeatedPattern() {
  const groups = new Map();

  document.querySelectorAll(
    '[class*="product" i], [class*="item" i], [class*="card" i], article, li'
  ).forEach((el) => {
    if (!isCountable(el) || isInsideExcludedArea(el)) return;
    if (!looksLikeListingCard(el)) return;

    const tag = el.tagName;
    const cls = Array.from(el.classList).sort().join('.');
    const key = `${tag}.${cls}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  });

  let best = [];
  groups.forEach((items) => {
    if (items.length >= 2 && items.length > best.length) best = items;
  });

  return best;
}

function dedupeTiles(tiles) {
  const seen = new Set();
  const result = [];

  tiles.forEach((tile) => {
    const id =
      tile.getAttribute('data-product-id') ||
      tile.dataset?.productId ||
      (tile.id?.startsWith('prod-') ? tile.id : null);
    if (id) {
      if (seen.has(`id:${id}`)) return;
      seen.add(`id:${id}`);
      result.push(tile);
      return;
    }
    if (seen.has(tile)) return;
    seen.add(tile);
    result.push(tile);
  });

  return result;
}

function pickBestTiles() {
  const candidates = [
    findTilesBySelector(),
    findTilesByGridChildren(),
    findTilesByRepeatedPattern()
  ].map(dedupeTiles);

  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || [];
}

function getPrimaryProductLink(card) {
  const listingUrl = window.location.href;

  const preferred = card.querySelector(
    'a[href*="/products/"], a[href*="/product/"], a[href*="/catalog/product/"], a.full-unstyled-link, ' +
    'a.product-item-link, a.product__multimedia, a.js-product, .product-item-photo a, a.card__heading, .card__heading a, ' +
    'a[class*="product" i][href]'
  );

  if (preferred && !isSwatchOrVariantLink(preferred)) {
    const href = normalizeUrl(preferred.href);
    if (href && urlLooksLikeDetailPage(href, listingUrl)) return preferred;
  }

  let best = null;
  let bestScore = -1;

  card.querySelectorAll('a[href]').forEach((a) => {
    if (isSwatchOrVariantLink(a)) return;
    const href = normalizeUrl(a.href);
    if (!href || !urlLooksLikeDetailPage(href, listingUrl)) return;

    let score = 0;
    if (a.querySelector('img')) score += 4;
    if (/product|item|card/i.test(a.className)) score += 3;
    if (getVisibleText(a).length > 3) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  });

  return best;
}

function extractProductsFromTiles(tiles) {
  const urls = new Map();

  tiles.forEach((tile) => {
    const link = getPrimaryProductLink(tile);
    if (!link) return;
    const href = normalizeUrl(link.href);
    if (!href || urls.has(href)) return;
    urls.set(href, { url: href, card: tile });
  });

  return Array.from(urls.values());
}

function extractProductsFromAllLinks() {
  const listingUrl = window.location.href;
  const byTile = new Map();

  document.querySelectorAll('a[href]').forEach((a) => {
    if (!isCountable(a) || isInsideExcludedArea(a) || isSwatchOrVariantLink(a)) return;
    const href = normalizeUrl(a.href);
    if (!href || !urlLooksLikeDetailPage(href, listingUrl)) return;

    const tile = a.closest(
      'li.grid__item, .grid__item, li.product-item, .product-item, .product-card-wrapper, ' +
      '[data-product-id], article, [class*="product" i], li'
    ) || a;

    if (!byTile.has(tile)) byTile.set(tile, { url: href, card: tile });
  });

  return Array.from(byTile.values());
}

function collectProductsOnPage() {
  const tiles = pickBestTiles();
  let products = tiles.length ? extractProductsFromTiles(tiles) : [];

  if (!products.length) {
    products = extractProductsFromAllLinks();
  }

  const cardCount = tiles.length || products.length;

  return {
    count: products.length,
    products,
    cardCount
  };
}

window.PWSUtils = {
  PWS_NS,
  sleep,
  normalizeUrl,
  isVisible,
  collectProductsOnPage,
  urlLooksLikeDetailPage
};
})();
