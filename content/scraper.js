/**
 * Content script — scrapes one page at a time, controlled by background orchestrator.
 */

(function () {
  const PWSUtils = window.PWSUtils;
  const PWSPagination = window.PWSPagination;

  let overlayEl = null;

  const PAGINATION_LABELS = {
    'click-next': 'Click (Next)',
    numbered: 'Click (Numbered)',
    'load-more': 'Load More',
    'infinite-scroll': 'Infinite Scroll',
    none: 'Single Page'
  };

  function removeOverlay() {
    overlayEl?.remove();
    overlayEl = null;
  }

  function createOverlay() {
    removeOverlay();
    overlayEl = document.createElement('div');
    overlayEl.id = `${PWSUtils.PWS_NS}-overlay`;
    overlayEl.innerHTML = `
      <div class="pws-panel">
        <div class="pws-header">
          <span class="pws-logo">PWS</span>
          <span class="pws-title">Listing Counter</span>
          <button class="pws-stop" title="Stop">■</button>
        </div>
        <div class="pws-body">
          <div class="pws-stat"><span class="pws-label">Status</span><span class="pws-value" data-field="status">Scanning</span></div>
          <div class="pws-stat pws-listing-row" data-multi-only hidden><span class="pws-label">Listing</span><span class="pws-value" data-field="listing">-</span></div>
          <div class="pws-stat"><span class="pws-label">Page</span><span class="pws-value" data-field="page">-</span></div>
          <div class="pws-stat"><span class="pws-label">Cards (page)</span><span class="pws-value" data-field="cards">0</span></div>
          <div class="pws-stat pws-listing-row" data-multi-only hidden><span class="pws-label">Cards (listing)</span><span class="pws-value" data-field="listingCards">0</span></div>
          <div class="pws-stat"><span class="pws-label">Grand Total</span><span class="pws-value" data-field="totalCards">0</span></div>
          <div class="pws-stat"><span class="pws-label">Total URLs</span><span class="pws-value" data-field="total">0</span></div>
          <div class="pws-stat"><span class="pws-label">Pagination</span><span class="pws-value" data-field="pagination">-</span></div>
        </div>
      </div>`;
    document.body.appendChild(overlayEl);
    overlayEl.querySelector('.pws-stop').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'PWS_STOP' });
    });
  }

  function updateOverlay(fields) {
    if (!overlayEl) createOverlay();
    Object.entries(fields).forEach(([key, val]) => {
      const el = overlayEl.querySelector(`[data-field="${key}"]`);
      if (el) el.textContent = String(val);
    });
    if (fields.listingIndex != null && fields.listingTotal != null) {
      overlayEl.querySelectorAll('[data-multi-only]').forEach((row) => {
        row.hidden = fields.listingTotal <= 1;
      });
    }
  }

  async function scrollToLoadProducts() {
    const maxY = document.documentElement.scrollHeight;
    for (let y = 0; y < maxY; y += 500) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await PWSUtils.sleep(120);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await PWSUtils.sleep(400);
  }

  async function waitForProducts(maxWait = 15000) {
    const start = Date.now();
    while (Date.now() - start < maxWait) {
      const result = PWSUtils.collectProductsOnPage();
      if (result.cardCount > 0) return result;
      await PWSUtils.sleep(500);
    }
    return PWSUtils.collectProductsOnPage();
  }

  async function preparePageForCount() {
    await PWSPagination.loadAllProducts();
    await scrollToLoadProducts();
    return waitForProducts();
  }

  async function scanPage(pageNum, lockedType) {
    await preparePageForCount();

    const paginationType = lockedType || PWSPagination.detectPaginationType().type;
    const pagination = { type: paginationType };

    if (paginationType === 'infinite-scroll' || paginationType === 'load-more') {
      updateOverlay({ status: 'Loading items...' });
      await PWSPagination.scrollToBottom();
      await scrollToLoadProducts();
    }

    const result = PWSUtils.collectProductsOnPage();
    const hasMore = PWSPagination.hasMorePages(pagination, pageNum, 9999);

    updateOverlay({
      status: 'Scanning',
      page: pageNum,
      cards: result.cardCount,
      totalCards: result.cardCount,
      total: result.count,
      pagination: PAGINATION_LABELS[paginationType] || paginationType
    });

    return {
      pageNum,
      cardCount: result.cardCount,
      productCount: result.count,
      products: result.products,
      paginationType,
      hasMore,
      listingUrl: window.location.href
    };
  }

  async function goNext(lockedType, fullNavigation) {
    const beforeUrl = window.location.href;
    const beforeMarker = PWSPagination.getPageContentMarker();

    if (fullNavigation) {
      const clicked = await PWSPagination.clickNextOnly(lockedType);
      if (!clicked) return { moved: false };

      const updated = await PWSPagination.waitForPageUpdate(beforeUrl, beforeMarker, 10000);
      return { moved: updated, url: window.location.href };
    }

    const moved = await PWSPagination.goToNextPage({ type: lockedType });
    return { moved, url: window.location.href };
  }

  function getQuickCount() {
    const result = PWSUtils.collectProductsOnPage();
    const paginationType = PWSPagination.detectPaginationType().type;
    return {
      cardCount: result.cardCount,
      productCount: result.count,
      totalCards: result.cardCount,
      urls: result.products.map((p) => p.url),
      paginationType,
      listingUrl: window.location.href
    };
  }

  if (!window.__PWS_LISTENER__) {
    window.__PWS_LISTENER__ = true;

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg.type === 'PWS_PING') {
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'PWS_SCAN_PAGE') {
        createOverlay();
        scanPage(msg.pageNum, msg.paginationType)
          .then(sendResponse)
          .catch((err) => sendResponse({ error: err.message }));
        return true;
      }

      if (msg.type === 'PWS_GO_NEXT') {
        updateOverlay({ status: 'Next page...' });
        goNext(msg.paginationType, msg.fullNavigation)
          .then(sendResponse)
          .catch(() => sendResponse({ moved: false }));
        return true;
      }

      if (msg.type === 'PWS_QUICK_COUNT') {
        preparePageForCount()
          .then(() => sendResponse(getQuickCount()))
          .catch((err) => sendResponse({ error: err.message, cardCount: 0, productCount: 0, urls: [] }));
        return true;
      }

      if (msg.type === 'PWS_STOP_OVERLAY') {
        updateOverlay({ status: 'Stopped' });
        setTimeout(removeOverlay, 1000);
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'PWS_CLEANUP') {
        removeOverlay();
        sendResponse({ ok: true });
        return false;
      }
    });

    chrome.storage.onChanged.addListener((changes) => {
      const live = changes.pwsLiveState?.newValue;
      if (!live) return;
      updateOverlay({
        page: live.page,
        cards: live.cards,
        listingCards: live.listingCards,
        totalCards: live.totalCards,
        total: live.total,
        pagination: live.pagination,
        status: live.status,
        listing: live.listingIndex && live.listingTotal
          ? `${live.listingIndex} / ${live.listingTotal}`
          : '-',
        listingIndex: live.listingIndex,
        listingTotal: live.listingTotal
      });
      if (live.type === 'PWS_COMPLETE') {
        updateOverlay({ status: live.stopped ? 'Stopped' : 'Complete' });
        setTimeout(removeOverlay, 1500);
      }
    });
  }
})();
