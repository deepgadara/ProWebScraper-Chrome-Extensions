/**
 * Global scan orchestrator — runs pagination in background.
 * Popup can be closed; scan continues until last page or stop.
 */

const SCAN_KEY = 'pwsGlobalScan';
const LIVE_KEY = 'pwsLiveState';
const LAST_KEY = 'pwsLastResult';
const PAGE_READY_DELAY = 900;
const NAV_PAGE_READY_DELAY = 2200;
const CONTENT_SCRIPT_TIMEOUT = 20000;

const PAGINATION_LABELS = {
  'click-next': 'Click (Next)',
  numbered: 'Click (Numbered)',
  'load-more': 'Load More',
  'infinite-scroll': 'Infinite Scroll',
  none: 'Single Page'
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getScan() {
  const data = await chrome.storage.local.get(SCAN_KEY);
  return data[SCAN_KEY] || null;
}

async function saveScan(scan) {
  await chrome.storage.local.set({ [SCAN_KEY]: scan });
}

async function clearScan() {
  await chrome.storage.local.remove(SCAN_KEY);
}

function getTotalCards(pageResults) {
  return (pageResults || []).reduce((sum, p) => sum + (p.cardCount || 0), 0);
}

function getGrandTotalCards(scan) {
  const completed = (scan.listingResults || []).reduce((sum, l) => sum + (l.totalCards || 0), 0);
  return completed + getTotalCards(scan.pageResults);
}

function normalizeListingUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (!/^https?:$/i.test(url.protocol)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function parseListingUrls(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const urls = [];
  rawList.forEach((raw) => {
    const normalized = normalizeListingUrl(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  });
  return urls;
}

function snapshotCurrentListing(scan) {
  const listingIndex = scan.currentListingIndex ?? 0;
  const listingUrl = scan.listingUrls?.[listingIndex] || scan.listingUrl || '';
  const pageResults = [...(scan.pageResults || [])];
  const listingUrls = (scan.urls || []).filter(
    (u) => u.listingIndex === listingIndex || u.listingUrl === listingUrl
  );

  return {
    listingUrl,
    listingIndex,
    paginationType: scan.paginationType,
    pageResults,
    totalCards: getTotalCards(pageResults),
    urlCount: listingUrls.length
  };
}

function mergePageIntoScan(scan, pageData) {
  const urls = [...(scan.urls || [])];
  const urlSet = new Set(urls.map((u) => u.url));
  const listingIndex = scan.currentListingIndex ?? 0;
  const listingUrl = pageData.listingUrl || scan.listingUrl;

  (pageData.products || []).forEach((p) => {
    if (!urlSet.has(p.url)) {
      urlSet.add(p.url);
      urls.push({
        url: p.url,
        page: pageData.pageNum,
        listingIndex,
        listingUrl
      });
    }
  });

  const pageResults = [...(scan.pageResults || [])];
  const idx = pageResults.findIndex(
    (p) => p.page === pageData.pageNum && (p.listingIndex ?? listingIndex) === listingIndex
  );
  const entry = {
    page: pageData.pageNum,
    listingIndex,
    cardCount: pageData.cardCount,
    productCount: pageData.productCount,
    newUrls: pageData.products?.length || 0
  };
  if (idx >= 0) pageResults[idx] = entry;
  else pageResults.push(entry);

  return {
    ...scan,
    urls,
    pageResults,
    paginationType: pageData.paginationType || scan.paginationType,
    currentPage: pageData.pageNum,
    listingUrl
  };
}

async function publishProgress(scan, status) {
  const listingTotal = scan.listingUrls?.length || 1;
  const listingIndex = (scan.currentListingIndex ?? 0) + 1;
  const payload = {
    type: 'PWS_PROGRESS',
    timestamp: Date.now(),
    status: status || `Scanning listing ${listingIndex}/${listingTotal}`,
    page: scan.currentPage,
    cards: scan.pageResults?.find((p) => p.page === scan.currentPage)?.cardCount ?? 0,
    listingCards: getTotalCards(scan.pageResults),
    totalCards: getGrandTotalCards(scan),
    total: scan.urls?.length || 0,
    pagination: PAGINATION_LABELS[scan.paginationType] || scan.paginationType,
    urls: scan.urls || [],
    pageResults: scan.pageResults || [],
    paginationType: scan.paginationType,
    mode: scan.mode || 'single',
    listingIndex,
    listingTotal,
    currentListingUrl: scan.listingUrl,
    listingResults: scan.listingResults || []
  };
  await chrome.storage.local.set({ [LIVE_KEY]: payload });
}

async function publishComplete(scan, stopped) {
  let listingResults = [...(scan.listingResults || [])];
  const currentIdx = scan.currentListingIndex ?? 0;
  if (!listingResults.some((l) => l.listingIndex === currentIdx)) {
    listingResults.push(snapshotCurrentListing(scan));
  }

  const totalCards =
    scan.mode === 'multi'
      ? listingResults.reduce((sum, l) => sum + (l.totalCards || 0), 0)
      : getTotalCards(scan.pageResults);

  const payload = {
    type: 'PWS_COMPLETE',
    timestamp: Date.now(),
    stopped,
    totalCount: scan.urls?.length || 0,
    listingCards: getTotalCards(scan.pageResults),
    totalCards,
    urls: scan.urls || [],
    pageResults: scan.pageResults || [],
    paginationType: scan.paginationType,
    listingUrl: scan.listingUrl,
    mode: scan.mode || 'single',
    listingResults,
    listingTotal: scan.listingUrls?.length || 1
  };
  await chrome.storage.local.set({ [LIVE_KEY]: payload, [LAST_KEY]: payload });
  await clearScan();
}

async function waitForContentScript(tabId, timeout = CONTENT_SCRIPT_TIMEOUT) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const resp = await chrome.tabs.sendMessage(tabId, { type: 'PWS_PING' });
      if (resp?.ok) return true;
    } catch {
      /* content script not ready yet — common after full page navigation */
    }
    await sleep(350);
  }
  return false;
}

async function ensureScripts(tabId) {
  const ready = await waitForContentScript(tabId);
  if (ready) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/utils.js', 'content/pagination.js', 'content/scraper.js']
    });
  } catch {
    /* manifest content scripts may still be loading */
  }

  const readyAfterInject = await waitForContentScript(tabId, 8000);
  if (!readyAfterInject) {
    throw new Error('Content script not available on tab');
  }
}

async function sendTab(tabId, message) {
  let lastError = null;

  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await ensureScripts(tabId);
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (err) {
      lastError = err;
      const retryable =
        /back\/forward cache|message channel is closed|Content script not available/i.test(
          err?.message || ''
        );
      if (!retryable && attempt >= 2) throw err;
      await sleep(attempt < 3 ? 500 : 900);
    }
  }

  throw lastError || new Error('Failed to reach content script');
}

function isRecoverableScanError(err) {
  const msg = err?.message || String(err);
  return /back\/forward cache|message channel is closed|Content script not available|Could not establish connection/i.test(
    msg
  );
}

let stepRunning = false;
let pendingResumeTabId = null;
const navWatchers = new Map();

function getUrlPage(url) {
  try {
    const u = new URL(url);
    for (const key of ['page', 'p', 'pg', 'pagenum', 'pagenumber']) {
      const val = u.searchParams.get(key);
      if (val && /^\d+$/.test(val)) return parseInt(val, 10);
    }
  } catch {
    /* ignore */
  }
  return 1;
}

function navigationChanged(beforeUrl, afterUrl) {
  if (!beforeUrl || !afterUrl) return false;
  if (beforeUrl !== afterUrl) return true;
  return getUrlPage(beforeUrl) !== getUrlPage(afterUrl);
}

function stopNavigationWatch(tabId) {
  const watcher = navWatchers.get(tabId);
  if (watcher) {
    clearInterval(watcher);
    navWatchers.delete(tabId);
  }
}

function startNavigationWatch(tabId, urlBefore) {
  stopNavigationWatch(tabId);

  const started = Date.now();
  const timer = setInterval(async () => {
    const scan = await getScan();
    if (!scan?.active || scan.stopped || !scan.awaitingTabLoad || scan.tabId !== tabId) {
      stopNavigationWatch(tabId);
      return;
    }

    if (Date.now() - started > 20000) {
      stopNavigationWatch(tabId);
      scan.awaitingTabLoad = false;
      await saveScan(scan);
      requestScanStep(tabId, true);
      return;
    }

    try {
      const tab = await chrome.tabs.get(tabId);
      if (navigationChanged(urlBefore, tab.url)) {
        stopNavigationWatch(tabId);
        requestScanStep(tabId, true);
      }
    } catch {
      stopNavigationWatch(tabId);
    }
  }, 400);

  navWatchers.set(tabId, timer);
}

function requestScanStep(tabId, resumeOnly = false) {
  if (stepRunning) {
    if (!resumeOnly) return;
    getScan().then((scan) => {
      if (scan?.active && scan.awaitingTabLoad && scan.tabId === tabId) {
        pendingResumeTabId = tabId;
      }
    });
    return;
  }
  runScanStep(tabId);
}

async function advanceToNextListing(scan, tabId) {
  const listingResult = snapshotCurrentListing(scan);
  scan.listingResults = [...(scan.listingResults || []), listingResult];
  scan.currentListingIndex += 1;
  scan.nextPage = 1;
  scan.paginationType = null;
  scan.pageResults = [];
  scan.currentPage = 0;
  scan.listingUrl = scan.listingUrls[scan.currentListingIndex];
  scan.phase = 'navigating';
  scan.awaitingTabLoad = true;
  scan.pageRetry = 0;
  await saveScan(scan);

  const listingNum = scan.currentListingIndex + 1;
  await publishProgress(
    scan,
    `Listing ${listingNum}/${scan.listingUrls.length} — loading...`
  );

  startNavigationWatch(tabId, scan.listingUrl);
  await chrome.tabs.update(tabId, { url: scan.listingUrl });
}

async function finishListingOrScan(scan, tabId, stoppedEarly = false) {
  const hasMoreListings =
    scan.mode === 'multi' &&
    scan.listingUrls?.length > 1 &&
    scan.currentListingIndex < scan.listingUrls.length - 1;

  if (!stoppedEarly && hasMoreListings) {
    await advanceToNextListing(scan, tabId);
    return true;
  }

  await publishComplete(scan, stoppedEarly);
  return false;
}

async function runScanStep(tabId) {
  if (stepRunning) {
    const scan = await getScan();
    if (scan?.active && scan.awaitingTabLoad && scan.tabId === tabId) {
      pendingResumeTabId = tabId;
    }
    return;
  }
  stepRunning = true;

  try {
    let scan = await getScan();
    if (!scan?.active || scan.stopped || scan.tabId !== tabId) return;

    stopNavigationWatch(tabId);
    const resumedAfterNav = scan.awaitingTabLoad;
    scan.awaitingTabLoad = false;
    await saveScan(scan);

    await sleep(
      resumedAfterNav || scan.nextPage > 1 ? NAV_PAGE_READY_DELAY : PAGE_READY_DELAY
    );

    scan = await getScan();
    if (!scan?.active || scan.stopped) return;

    const pageNum = scan.nextPage;
    let pageData;

    try {
      pageData = await sendTab(tabId, {
        type: 'PWS_SCAN_PAGE',
        pageNum,
        paginationType: scan.paginationType
      });
    } catch (err) {
      if (isRecoverableScanError(err) && pageNum > 1) {
        scan.awaitingTabLoad = true;
        scan.phase = 'waiting';
        await saveScan(scan);
        setTimeout(() => requestScanStep(tabId, true), 1200);
        return;
      }
      throw err;
    }

    if (!pageData || pageData.error) {
      if (pageNum > 1 && !scan.pageRetry) {
        scan.pageRetry = 1;
        scan.awaitingTabLoad = true;
        await saveScan(scan);
        setTimeout(() => requestScanStep(tabId, true), 1500);
        return;
      }
      await publishComplete({ ...scan, urls: scan.urls || [] }, true);
      return;
    }

    scan.pageRetry = 0;

    scan = mergePageIntoScan(scan, pageData);
    if (!scan.paginationType && pageData.paginationType) {
      scan.paginationType = pageData.paginationType;
    }
    await saveScan(scan);
    await publishProgress(scan);

    if (scan.stopped) {
      await finishListingOrScan(scan, tabId, true);
      return;
    }

    if (pageNum >= scan.maxPages || !pageData.hasMore) {
      await finishListingOrScan(scan, tabId, false);
      return;
    }

    scan.phase = 'navigating';
    await saveScan(scan);

    const isFullNav = scan.paginationType === 'click-next' || scan.paginationType === 'numbered';
    let urlBefore = scan.listingUrl;

    if (isFullNav) {
      try {
        const tab = await chrome.tabs.get(tabId);
        urlBefore = tab.url || urlBefore;
      } catch {
        /* use saved url */
      }

      scan.nextPage = pageNum + 1;
      scan.awaitingTabLoad = true;
      scan.phase = 'waiting';
      scan.listingUrl = urlBefore;
      scan.pageRetry = 0;
      await saveScan(scan);
      startNavigationWatch(tabId, urlBefore);

      try {
        await sendTab(tabId, {
          type: 'PWS_GO_NEXT',
          paginationType: scan.paginationType,
          fullNavigation: true
        });
      } catch {
        /* page navigated — tabs.onUpdated / URL watcher will resume */
      }
      return;
    }

    const nav = await sendTab(tabId, {
      type: 'PWS_GO_NEXT',
      paginationType: scan.paginationType,
      fullNavigation: false
    });

    scan = await getScan();
    if (!scan?.active || scan.stopped) return;

    if (!nav?.moved) {
      await finishListingOrScan(scan, tabId, false);
      return;
    }

    scan.nextPage = pageNum + 1;
    scan.phase = 'scrape';
    scan.listingUrl = nav.url || scan.listingUrl;
    await saveScan(scan);
    stepRunning = false;
    requestScanStep(tabId);
  } catch (err) {
    console.error('[PWS] scan step failed', err);
    const scan = await getScan();
    if (scan?.active) {
      if (isRecoverableScanError(err) || scan.awaitingTabLoad) {
        scan.awaitingTabLoad = true;
        scan.phase = 'waiting';
        await saveScan(scan);
        setTimeout(() => requestScanStep(tabId, true), 1500);
        return;
      }
      await publishComplete(scan, true);
    }
  } finally {
    stepRunning = false;
    if (pendingResumeTabId === tabId) {
      pendingResumeTabId = null;
      getScan().then((scan) => {
        if (scan?.active && scan.awaitingTabLoad && scan.tabId === tabId) {
          setTimeout(() => requestScanStep(tabId), 200);
        }
      });
    }
  }
}

async function startScan(tabId, maxPages, listingUrlsInput) {
  const tab = await chrome.tabs.get(tabId);
  const parsedUrls = parseListingUrls(listingUrlsInput);
  const isMulti = parsedUrls.length > 0;
  const listingUrls = isMulti ? parsedUrls : [tab.url];

  let listingOrigin = '';
  try {
    listingOrigin = new URL(listingUrls[0]).origin;
  } catch {
    throw new Error('Invalid tab URL');
  }

  await clearScan();

  const scan = {
    active: true,
    stopped: false,
    tabId,
    maxPages: maxPages || 50,
    mode: isMulti ? 'multi' : 'single',
    listingUrls,
    currentListingIndex: 0,
    listingResults: [],
    currentPage: 0,
    nextPage: 1,
    paginationType: null,
    urls: [],
    pageResults: [],
    listingOrigin,
    listingUrl: listingUrls[0],
    phase: 'scrape',
    awaitingTabLoad: false,
    pageRetry: 0
  };

  await saveScan(scan);

  if (isMulti && tab.url !== listingUrls[0]) {
    scan.awaitingTabLoad = true;
    scan.phase = 'waiting';
    await saveScan(scan);
    startNavigationWatch(tabId, tab.url);
    await chrome.tabs.update(tabId, { url: listingUrls[0] });
    return { started: true, mode: 'multi', listingCount: listingUrls.length };
  }

  requestScanStep(tabId);
  return {
    started: true,
    mode: isMulti ? 'multi' : 'single',
    listingCount: listingUrls.length
  };
}

async function stopScan() {
  const scan = await getScan();
  if (!scan) return;

  stopNavigationWatch(scan.tabId);
  pendingResumeTabId = null;

  const stopped = { ...scan, active: false, stopped: true, awaitingTabLoad: false };
  await saveScan(stopped);

  try {
    await sendTab(scan.tabId, { type: 'PWS_STOP_OVERLAY' });
  } catch {
    /* tab may be gone */
  }

  await publishComplete(stopped, true);
}

async function resetSession() {
  const scan = await getScan();
  const tabId = scan?.tabId;

  stepRunning = false;
  pendingResumeTabId = null;
  if (tabId) stopNavigationWatch(tabId);
  await chrome.storage.local.remove([SCAN_KEY, LIVE_KEY, 'pwsStopRequested']);

  if (!tabId) return;

  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PWS_CLEANUP' });
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/utils.js', 'content/pagination.js', 'content/scraper.js']
      });
      await chrome.tabs.sendMessage(tabId, { type: 'PWS_CLEANUP' });
    } catch {
      /* tab closed or unreachable */
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'PWS_START') {
      const tabId = msg.tabId || sender.tab?.id;
      if (!tabId) {
        sendResponse({ error: 'No tab' });
        return;
      }
      const result = await startScan(tabId, msg.maxPages, msg.listingUrls);
      sendResponse(result);
      return;
    }

    if (msg.type === 'PWS_STOP') {
      await stopScan();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'PWS_POPUP_CLOSED') {
      await resetSession();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'PWS_GET_SCAN') {
      sendResponse({ scan: await getScan() });
      return;
    }

    sendResponse({ ok: true });
  })();
  return true;
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;

  const scan = await getScan();
  if (!scan?.active || scan.stopped || !scan.awaitingTabLoad) return;
  if (scan.tabId !== tabId) return;

  requestScanStep(tabId, true);
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ [LAST_KEY]: null, [LIVE_KEY]: null });
});
