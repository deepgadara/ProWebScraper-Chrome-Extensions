/**
 * Pagination auto-detection and navigation for listing pages
 */

(function initPWSPagination() {
  if (window.PWSPagination) return;

  const PWSUtils = window.PWSUtils;
  if (!PWSUtils) return;

const NEXT_SELECTORS = [
  'a[rel="next"]',
  'link[rel="next"]',
  'li.next a',
  'li.next button',
  '.next a[href]',
  '.next button',
  '.pagination-next a',
  '.pagination-next button',
  'a[aria-label*="next" i]:not([aria-label*="previous" i])',
  'button[aria-label*="next" i]:not([aria-label*="previous" i])',
  'a[class*="next" i]:not([class*="disabled" i]):not([class*="prev" i])',
  'button[class*="next" i]:not([disabled]):not([class*="disabled" i]):not([class*="prev" i])',
  '[data-testid*="next" i]',
  '[data-action="next"]',
  '.pagination .next a',
  '.pagination .next',
  '.pager .next a',
  'nav[aria-label*="pagination" i] a[rel="next"]'
];

const LOAD_MORE_SELECTORS = [
  '.js-infinite-scroll-refresh',
  '.js-infinite-load-more',
  '.pager__button[data-total-products]',
  'button[class*="load-more" i]',
  'a[class*="load-more" i]',
  'button[class*="load_more" i]',
  'a[class*="load_more" i]',
  'button[class*="show-more" i]',
  'a[class*="show-more" i]',
  '.pagination__load-more button',
  '.pagination__load-more a',
  '.collection__load-more button',
  '#load-more',
  '[data-load-more]',
  '[data-testid*="load-more" i]',
  '[data-action="load-more"]'
];

const PAGINATION_CONTAINER_SELECTORS = [
  '.pagination',
  '.pager',
  '[class*="pagination" i]',
  '[class*="pager" i]',
  'nav[aria-label*="pagination" i]',
  '[role="navigation"][aria-label*="page" i]'
];

function findByText(texts) {
  const candidates = [];
  document.querySelectorAll('a, button').forEach((el) => {
    if (!PWSUtils.isVisible(el)) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const text = (el.textContent || '').trim().toLowerCase();
    if (texts.some((t) => text === t || text.includes(t))) candidates.push(el);
  });
  return candidates;
}

function isPrevElement(el) {
  const text = (el.textContent || '').toLowerCase();
  const label = (el.getAttribute('aria-label') || '').toLowerCase();
  const cls = (el.className || '').toLowerCase();
  return (
    text.includes('previous') ||
    text.includes('prev') ||
    label.includes('previous') ||
    label.includes('prev') ||
    cls.includes('prev')
  );
}

function isDisabledElement(el) {
  if (!el) return true;
  if (el.disabled) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.classList.contains('disabled')) return true;
  if (el.closest('.disabled, [aria-disabled="true"]')) return true;
  return false;
}

function findCollectionNextLink() {
  const relNext = document.querySelector(
    'a[rel="next"], .pagination__item--next a, .pagination__item--next, .pagination__next, a.pagination__next'
  );
  if (relNext && PWSUtils.isVisible(relNext) && !isDisabledElement(relNext)) return relNext;

  try {
    const current = new URL(window.location.href);
    const currentPage = getCurrentPageNumber();
    let best = null;

    document.querySelectorAll('a[href]').forEach((a) => {
      if (!PWSUtils.isVisible(a) || isDisabledElement(a) || isPrevElement(a)) return;
      try {
        const u = new URL(a.href, window.location.href);
        if (u.origin !== current.origin) return;
        if (u.pathname !== current.pathname) return;
        const page = parseInt(u.searchParams.get('page') || '0', 10);
        if (page === currentPage + 1) best = a;
      } catch {
        /* skip */
      }
    });

    if (best) return best;

    const byLabel = findByText(['next page', 'next', '›', '»', '→']);
    return byLabel.find((el) => !isPrevElement(el) && !isDisabledElement(el)) || null;
  } catch {
    return null;
  }
}

function findNextButton() {
  const collectionNext = findCollectionNextLink();
  if (collectionNext) return collectionNext;

  for (const sel of NEXT_SELECTORS) {
    try {
      const el = document.querySelector(sel);
      if (el && PWSUtils.isVisible(el) && !isDisabledElement(el) && !isPrevElement(el)) {
        return el;
      }
    } catch {
      /* skip */
    }
  }

  const byText = findByText(['next', 'next page', '›', '»', '→', '>>']);
  return byText.find((el) => !isPrevElement(el)) || null;
}

function countDomProducts() {
  const byId = document.querySelectorAll('[id^="prod-"]');
  if (byId.length) return byId.length;
  return PWSUtils.collectProductsOnPage().cardCount;
}

function findInfiniteScrollButton() {
  const candidates = document.querySelectorAll(
    '.js-infinite-scroll-refresh, .js-infinite-load-more, .pager__button[data-total-products]'
  );

  for (const el of candidates) {
    if (!PWSUtils.isVisible(el) || isDisabledElement(el)) continue;

    const totalPages = parseInt(el.getAttribute('data-total-pages') || '0', 10);
    const currentPage = parseInt(el.getAttribute('data-current') || '1', 10);
    const totalProducts = parseInt(el.getAttribute('data-total-products') || '0', 10);
    const loaded = countDomProducts();

    if (totalPages > 1 && currentPage < totalPages) return el;
    if (totalProducts > 0 && loaded < totalProducts) return el;
  }

  return null;
}

function findLoadMoreButton() {
  const infinite = findInfiniteScrollButton();
  if (infinite) return infinite;

  for (const sel of LOAD_MORE_SELECTORS) {
    try {
      const el = document.querySelector(sel);
      if (el && PWSUtils.isVisible(el) && !isDisabledElement(el)) return el;
    } catch {
      /* skip */
    }
  }

  return findByText([
    'load more', 'show more', 'view more', 'see more',
    'mostra altri prodotti', 'mostra altri', 'carica altro', 'mostra altro',
    'voir plus', 'mehr anzeigen'
  ]).find(PWSUtils.isVisible) || null;
}

function findNumberedPagination() {
  for (const sel of PAGINATION_CONTAINER_SELECTORS) {
    const container = document.querySelector(sel);
    if (!container) continue;

    const links = Array.from(container.querySelectorAll('a[href], button')).filter((el) => {
      const text = (el.textContent || '').trim();
      return /^\d+$/.test(text) && PWSUtils.isVisible(el);
    });

    if (links.length >= 2) {
      return { container, links };
    }
  }
  return null;
}

function getCurrentPageNumber() {
  try {
    const url = new URL(window.location.href);
    for (const key of ['page', 'p', 'pg', 'pagenum', 'pagenumber']) {
      const val = url.searchParams.get(key);
      if (val && /^\d+$/.test(val)) return parseInt(val, 10);
    }
  } catch {
    /* ignore */
  }

  const numbered = findNumberedPagination();
  if (!numbered) return 1;

  const current = numbered.links.find((el) =>
    el.classList.contains('active') ||
    el.getAttribute('aria-current') === 'page' ||
    el.parentElement?.classList.contains('active') ||
    el.parentElement?.classList.contains('current')
  );

  if (current) return parseInt(current.textContent.trim(), 10);

  return 1;
}

function detectPaginationType() {
  const loadMore = findLoadMoreButton();
  const nextBtn = findNextButton();
  const numbered = findNumberedPagination();
  const cards = PWSUtils.collectProductsOnPage();

  const hasScrollableList =
    document.documentElement.scrollHeight > window.innerHeight * 1.5 &&
    !nextBtn &&
    !numbered &&
    !loadMore;

  if (loadMore) {
    return { type: 'load-more', element: loadMore };
  }

  if (nextBtn) {
    return { type: 'click-next', element: nextBtn };
  }

  if (numbered) {
    return { type: 'numbered', ...numbered };
  }

  if (hasScrollableList) {
    return { type: 'infinite-scroll' };
  }

  // All products visible on one page — counter only
  if (cards.cardCount > 0) {
    return { type: 'none' };
  }

  return { type: 'none' };
}

async function loadAllProducts(maxRounds = 15) {
  for (let i = 0; i < maxRounds; i++) {
    const btn = findLoadMoreButton();
    if (!btn) break;

    const beforeCount = countDomProducts();
    const targetTotal = parseInt(btn.getAttribute('data-total-products') || '0', 10);

    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    await PWSUtils.sleep(300);
    btn.click();

    const waitStart = Date.now();
    while (Date.now() - waitStart < 12000) {
      const current = countDomProducts();
      if (targetTotal > 0 && current >= targetTotal) break;
      if (!targetTotal && current > beforeCount) break;
      if (!findLoadMoreButton() && current > beforeCount) break;
      await PWSUtils.sleep(400);
    }

    const afterCount = countDomProducts();
    if (!findLoadMoreButton() || afterCount <= beforeCount) break;
  }
}

async function scrollToBottom(stepDelay = 400, maxRounds = 30) {
  let lastHeight = 0;
  let stableRounds = 0;

  for (let i = 0; i < maxRounds; i++) {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    await PWSUtils.sleep(stepDelay);

    const newHeight = document.documentElement.scrollHeight;
    if (newHeight === lastHeight) {
      stableRounds++;
      if (stableRounds >= 3) break;
    } else {
      stableRounds = 0;
      lastHeight = newHeight;
    }

    const loadMore = findLoadMoreButton();
    if (loadMore) {
      loadMore.click();
      await PWSUtils.sleep(800);
    }
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
}

function getPageContentMarker() {
  const cards = PWSUtils.collectProductsOnPage();
  return `${window.location.href}|${cards.cardCount}|${cards.count}`;
}

async function waitForPageUpdate(beforeUrl, beforeMarker, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (window.location.href !== beforeUrl) return true;
    if (getPageContentMarker() !== beforeMarker) return true;
    await PWSUtils.sleep(250);
  }
  return window.location.href !== beforeUrl || getPageContentMarker() !== beforeMarker;
}

async function goToNextPage(pagination) {
  const beforeUrl = window.location.href;
  const beforeMarker = getPageContentMarker();

  const clickNext = async (el) => {
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    await PWSUtils.sleep(200);
    el.click();
    await PWSUtils.sleep(1500);
    return waitForPageUpdate(beforeUrl, beforeMarker, 15000);
  };

  if (pagination.type === 'click-next') {
    return clickNext(findNextButton());
  }

  if (pagination.type === 'load-more') {
    const btn = findLoadMoreButton();
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    await PWSUtils.sleep(200);
    btn.click();
    await PWSUtils.sleep(1200);
    return waitForPageUpdate(beforeUrl, beforeMarker, 15000);
  }

  if (pagination.type === 'numbered') {
    const fresh = findNumberedPagination();
    if (!fresh) {
      return clickNext(findNextButton());
    }

    const current = fresh.links.find((el) =>
      el.classList.contains('active') ||
      el.getAttribute('aria-current') === 'page' ||
      el.parentElement?.classList.contains('active') ||
      el.parentElement?.classList.contains('current')
    );

    const currentIndex = current ? fresh.links.indexOf(current) : -1;
    let next = currentIndex >= 0 ? fresh.links[currentIndex + 1] : null;

    if (!next) {
      const currentNum = getCurrentPageNumber();
      if (currentNum != null) {
        next = fresh.links.find((el) => parseInt(el.textContent.trim(), 10) === currentNum + 1);
      }
    }

    if (!next) {
      return clickNext(findNextButton());
    }

    return clickNext(next);
  }

  if (pagination.type === 'infinite-scroll') {
    const beforeCount = document.documentElement.scrollHeight;
    await scrollToBottom();
    return document.documentElement.scrollHeight > beforeCount;
  }

  return false;
}

function hasMorePages(pagination, pageIndex, maxPages) {
  if (pageIndex >= maxPages) return false;
  if (pagination.type === 'none') return false;

  if (pagination.type === 'click-next') {
    const el = findNextButton();
    if (!el || isDisabledElement(el) || isPrevElement(el)) return false;
    const href = (el.getAttribute('href') || el.href || '').trim();
    if (href && (href === '#' || href === 'javascript:void(0)')) return false;
    return true;
  }

  if (pagination.type === 'load-more') {
    return !!findLoadMoreButton();
  }

  if (pagination.type === 'numbered') {
    const fresh = findNumberedPagination();
    if (!fresh) return !!findNextButton();

    const currentNum = getCurrentPageNumber();
    const hasHigher = fresh.links.some((el) => {
      const n = parseInt(el.textContent.trim(), 10);
      return !Number.isNaN(n) && n > currentNum;
    });
    if (hasHigher) return true;

    return !!findNextButton();
  }

  if (pagination.type === 'infinite-scroll') {
    return pageIndex < maxPages;
  }

  return false;
}

function refreshPagination(pagination) {
  const detected = detectPaginationType();
  if (detected.type === 'none' && pagination.type !== 'none') {
    return pagination;
  }
  return detected;
}

async function clickNextOnly(paginationType) {
  if (paginationType === 'click-next') {
    const btn = findNextButton();
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    await PWSUtils.sleep(150);
    btn.click();
    return true;
  }

  if (paginationType === 'numbered') {
    const fresh = findNumberedPagination();
    if (fresh) {
      const current = fresh.links.find((el) =>
        el.classList.contains('active') ||
        el.getAttribute('aria-current') === 'page' ||
        el.parentElement?.classList.contains('active') ||
        el.parentElement?.classList.contains('current')
      );
      const currentIndex = current ? fresh.links.indexOf(current) : -1;
      let next = currentIndex >= 0 ? fresh.links[currentIndex + 1] : null;
      if (!next) {
        const currentNum = getCurrentPageNumber();
        if (currentNum != null) {
          next = fresh.links.find((el) => parseInt(el.textContent.trim(), 10) === currentNum + 1);
        }
      }
      if (next) {
        next.scrollIntoView({ block: 'center', behavior: 'instant' });
        await PWSUtils.sleep(150);
        next.click();
        return true;
      }
    }
    const btn = findNextButton();
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    await PWSUtils.sleep(150);
    btn.click();
    return true;
  }

  return false;
}

window.PWSPagination = {
  detectPaginationType,
  goToNextPage,
  clickNextOnly,
  scrollToBottom,
  loadAllProducts,
  hasMorePages,
  refreshPagination,
  findNextButton,
  findLoadMoreButton,
  getCurrentPageNumber,
  waitForPageUpdate,
  getPageContentMarker
};
})();
