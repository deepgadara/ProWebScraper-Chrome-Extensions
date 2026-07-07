const $ = (sel) => document.querySelector(sel);

const statusText = $('#statusText');
const pageNum = $('#pageNum');
const cardCount = $('#cardCount');
const listingCards = $('#listingCards');
const totalCards = $('#totalCards');
const totalCount = $('#totalCount');
const paginationType = $('#paginationType');
const listingStat = $('#listingStat');
const listingProgress = $('#listingProgress');
const listingBreakdown = $('#listingBreakdown');
const listingBreakdownList = $('#listingBreakdownList');
const resultsSection = $('#resultsSection');
const urlList = $('#urlList');
const urlCount = $('#urlCount');
const btnStart = $('#btnStart');
const btnQuick = $('#btnQuick');
const btnStop = $('#btnStop');
const btnCopy = $('#btnCopy');
const btnExport = $('#btnExport');
const maxPagesInput = $('#maxPages');
const listingUrlsInput = $('#listingUrls');

let currentUrls = [];
let currentExportListings = [];

const PAGINATION_LABELS = {
  'click-next': 'Click (Next)',
  numbered: 'Click (Numbered)',
  'load-more': 'Load More',
  'infinite-scroll': 'Infinite Scroll',
  none: 'Single Page'
};

function parseListingUrls(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function waitForTabScript(tabId, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    try {
      const resp = await chrome.tabs.sendMessage(tabId, { type: 'PWS_PING' });
      if (resp?.ok) return true;
    } catch {
      /* not ready */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function sendToTab(message) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('No active tab');
  if (/^(chrome|edge|about|chrome-extension):/i.test(tab.url || '')) {
    throw new Error('Cannot run on this page — open a normal website tab');
  }

  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    const ready = await waitForTabScript(tab.id);
    if (ready) {
      return chrome.tabs.sendMessage(tab.id, message);
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/utils.js', 'content/pagination.js', 'content/scraper.js']
    });
    await waitForTabScript(tab.id, 15);
    return chrome.tabs.sendMessage(tab.id, message);
  }
}

function setRunning(running) {
  btnStart.disabled = running;
  btnQuick.disabled = running;
  btnStop.disabled = !running;
  listingUrlsInput.disabled = running;
}

function truncate(str, len) {
  return str.length > len ? str.slice(0, len) + '…' : str;
}

function formatPageCounts(pageResults) {
  if (!pageResults?.length) return 'No pages scanned';
  return pageResults
    .slice()
    .sort((a, b) => a.page - b.page)
    .map((p) => `P${p.page}: ${p.cardCount}`)
    .join(' · ');
}

function buildListingResultsView(data) {
  const completed = [...(data.listingResults || [])];

  if (data.type !== 'PWS_PROGRESS' || data.mode !== 'multi' || !data.listingIndex) {
    return completed;
  }

  const activeIndex = data.listingIndex - 1;
  const filtered = completed.filter((l) => l.listingIndex !== activeIndex);
  filtered.push({
    listingUrl: data.currentListingUrl || '',
    listingIndex: activeIndex,
    paginationType: data.paginationType,
    pageResults: data.pageResults || [],
    totalCards: data.listingCards ?? getTotalFromPages(data.pageResults),
    urlCount: (data.urls || []).filter((u) => u.listingIndex === activeIndex).length
  });

  return filtered.sort((a, b) => a.listingIndex - b.listingIndex);
}

function getTotalFromPages(pageResults) {
  return (pageResults || []).reduce((sum, p) => sum + (p.cardCount || 0), 0);
}

function renderListingBreakdown(listingResults, activeIndex) {
  if (!listingResults?.length) {
    listingBreakdown.hidden = true;
    listingBreakdownList.innerHTML = '';
    return;
  }

  listingBreakdown.hidden = false;
  listingBreakdownList.innerHTML = '';

  listingResults.forEach((listing, i) => {
    const card = document.createElement('div');
    card.className = 'listing-card' + (i === activeIndex ? ' active' : '');
    const pagination = PAGINATION_LABELS[listing.paginationType] || listing.paginationType || '-';
    card.innerHTML = `
      <a class="listing-url" href="${listing.listingUrl}" target="_blank" title="${listing.listingUrl}">
        ${i + 1}. ${truncate(listing.listingUrl, 60)}
      </a>
      <div class="listing-meta">${pagination} · ${listing.urlCount || 0} URLs</div>
      <div class="page-counts">${formatPageCounts(listing.pageResults)}</div>
      <div class="listing-total">Listing total: ${listing.totalCards || 0} cards</div>
    `;
    listingBreakdownList.appendChild(card);
  });
}

function syncExportListings(data) {
  if (data.listingResults?.length) {
    currentExportListings = data.listingResults.map((l) => ({
      listingUrl: l.listingUrl,
      totalCards: l.totalCards ?? 0
    }));
    return;
  }

  const view = buildListingResultsView(data);
  if (view.length) {
    currentExportListings = view.map((l) => ({
      listingUrl: l.listingUrl,
      totalCards: l.totalCards ?? 0
    }));
    return;
  }

  if (data.listingUrl) {
    currentExportListings = [{
      listingUrl: data.listingUrl,
      totalCards: data.listingCards ?? data.totalCards ?? 0
    }];
  }
}

function renderUrls(urls) {
  currentUrls = urls;
  urlCount.textContent = `(${urls.length})`;
  urlList.innerHTML = '';

  if (!urls.length) {
    urlList.innerHTML = '<li style="color:#666">No URLs found yet</li>';
    return;
  }

  urls.forEach((item, i) => {
    const li = document.createElement('li');
    const page = item.page ? `<span class="page-badge">P${item.page}</span>` : '';
    const listing =
      item.listingIndex != null
        ? `<span class="page-badge">L${item.listingIndex + 1}</span>`
        : '';
    li.innerHTML = `${listing}${page}<a href="${item.url}" target="_blank" title="${item.url}">${i + 1}. ${truncate(item.url, 50)}</a>`;
    urlList.appendChild(li);
  });

  resultsSection.hidden = false;
}

function updateUI(data) {
  if (data.status) statusText.textContent = data.status;
  if (data.page !== undefined) pageNum.textContent = data.page || '-';
  if (data.cards !== undefined) cardCount.textContent = data.cards;
  if (data.listingCards !== undefined) listingCards.textContent = data.listingCards;
  if (data.totalCards !== undefined) totalCards.textContent = data.totalCards;
  if (data.total !== undefined) totalCount.textContent = data.total;
  if (data.pagination) paginationType.textContent = data.pagination;

  const isMulti = data.mode === 'multi' || (data.listingTotal && data.listingTotal > 1);
  if (isMulti && data.listingIndex && data.listingTotal) {
    listingStat.hidden = false;
    listingProgress.textContent = `${data.listingIndex} / ${data.listingTotal}`;
  } else if (data.mode === 'single') {
    listingStat.hidden = true;
  }

  if (data.listingResults || data.mode === 'multi') {
    const view = buildListingResultsView(data);
    const activeIndex =
      data.type === 'PWS_PROGRESS' && data.listingIndex ? data.listingIndex - 1 : -1;
    renderListingBreakdown(view, activeIndex);
    if (view.length) listingBreakdown.hidden = false;
  }

  if (data.urls) renderUrls(data.urls);
  syncExportListings(data);
}

btnQuick.addEventListener('click', async () => {
  try {
    setRunning(true);
    statusText.textContent = 'Counting...';
    resultsSection.hidden = false;
    listingBreakdown.hidden = true;
    listingStat.hidden = true;

    const result = await sendToTab({ type: 'PWS_QUICK_COUNT' });

    if (result?.error) {
      statusText.textContent = 'Error: ' + result.error;
      setRunning(false);
      return;
    }

    pageNum.textContent = '1';
    cardCount.textContent = result.cardCount ?? 0;
    listingCards.textContent = result.cardCount ?? 0;
    totalCards.textContent = result.totalCards ?? result.cardCount ?? 0;
    totalCount.textContent = result.productCount ?? 0;
    paginationType.textContent = PAGINATION_LABELS[result.paginationType] || result.paginationType;
    statusText.textContent = result.cardCount > 0 ? 'Quick count done' : 'No cards found';
    currentExportListings = [{
      listingUrl: result.listingUrl || '',
      totalCards: result.cardCount ?? 0
    }];
    renderUrls((result.urls || []).map((url) => ({ url })));
    setRunning(false);
  } catch (err) {
    statusText.textContent = 'Error: ' + err.message;
    setRunning(false);
  }
});

btnStart.addEventListener('click', async () => {
  try {
    const tab = await getActiveTab();
    if (!tab?.id) throw new Error('No active tab');

    const listingUrls = parseListingUrls(listingUrlsInput.value);
    const maxPages = parseInt(maxPagesInput.value, 10) || 50;

    setRunning(true);
    statusText.textContent = listingUrls.length
      ? `Scanning ${listingUrls.length} listing(s)...`
      : 'Scanning...';
    resultsSection.hidden = false;
    listingBreakdown.hidden = listingUrls.length <= 1;
    urlList.innerHTML = '<li style="color:#888">Scan in progress...</li>';

    if (listingUrls.length) {
      listingStat.hidden = false;
      listingProgress.textContent = `1 / ${listingUrls.length}`;
    }

    const result = await chrome.runtime.sendMessage({
      type: 'PWS_START',
      tabId: tab.id,
      maxPages,
      listingUrls
    });

    if (result?.error) {
      statusText.textContent = result.error;
      setRunning(false);
    }
  } catch (err) {
    statusText.textContent = 'Error: ' + err.message;
    setRunning(false);
  }
});

btnStop.addEventListener('click', async () => {
  try {
    await chrome.runtime.sendMessage({ type: 'PWS_STOP' });
    statusText.textContent = 'Stopped';
    setRunning(false);
  } catch (err) {
    statusText.textContent = 'Error: ' + err.message;
    setRunning(false);
  }
});

btnCopy.addEventListener('click', () => {
  const text = currentUrls.map((u) => u.url).join('\n');
  navigator.clipboard.writeText(text).then(() => {
    btnCopy.textContent = 'Copied!';
    setTimeout(() => { btnCopy.textContent = 'Copy All'; }, 1500);
  });
});

function toCsvCell(value) {
  const str = String(value ?? '');
  if (/[;,"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvRows(rows, delimiter = ';') {
  return rows.map((row) => row.map(toCsvCell).join(delimiter)).join('\r\n');
}

btnExport.addEventListener('click', () => {
  if (!currentExportListings.length) {
    statusText.textContent = 'Nothing to export';
    return;
  }

  const rows = [
    ['URL', 'Counter'],
    ...currentExportListings.map((l) => [l.listingUrl, l.totalCards ?? 0])
  ];
  const csv = '\uFEFF' + buildCsvRows(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pws-listing-counters-${Date.now()}.csv`;
  a.click();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.pwsLiveState?.newValue) {
    const state = changes.pwsLiveState.newValue;
    updateUI({
      status: state.status,
      page: state.page,
      cards: state.cards,
      listingCards: state.listingCards,
      totalCards: state.totalCards,
      total: state.total || state.totalCount,
      pagination: state.pagination,
      paginationType: state.paginationType,
      urls: state.urls,
      pageResults: state.pageResults,
      currentListingUrl: state.currentListingUrl,
      mode: state.mode,
      listingIndex: state.listingIndex,
      listingTotal: state.listingTotal,
      listingResults: state.listingResults,
      type: state.type
    });
    if (state.type === 'PWS_COMPLETE') {
      setRunning(false);
      statusText.textContent = state.stopped ? 'Stopped' : 'Complete';
      if (state.listingResults?.length) {
        renderListingBreakdown(state.listingResults, -1);
        listingBreakdown.hidden = false;
      }
    } else if (state.type === 'PWS_PROGRESS') {
      setRunning(true);
    }
  }
});

async function initPopup() {
  const [{ scan }, { pwsLiveState, pwsLastResult }] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'PWS_GET_SCAN' }),
    chrome.storage.local.get(['pwsLiveState', 'pwsLastResult'])
  ]);

  if (scan?.active && !scan.stopped) {
    setRunning(true);
    statusText.textContent = 'Scanning...';
    if (scan.mode === 'multi' && scan.listingUrls?.length > 1) {
      listingStat.hidden = false;
      listingProgress.textContent = `${(scan.currentListingIndex ?? 0) + 1} / ${scan.listingUrls.length}`;
    }
  }

  const result = pwsLiveState || pwsLastResult;
  if (result) {
    totalCount.textContent = result.total || result.totalCount || 0;
    totalCards.textContent = result.totalCards ?? '-';
    if (result.listingCards !== undefined) listingCards.textContent = result.listingCards;
    if (result.cards !== undefined) cardCount.textContent = result.cards;
    if (result.page !== undefined) pageNum.textContent = result.page;
    if (result.urls) renderUrls(result.urls);
    if (result.pagination || result.paginationType) {
      paginationType.textContent = result.pagination || PAGINATION_LABELS[result.paginationType];
    }
    if (result.listingResults?.length) {
      renderListingBreakdown(result.listingResults, -1);
    }
    syncExportListings(result);
    if (result.type === 'PWS_COMPLETE') {
      statusText.textContent = result.stopped ? 'Stopped' : 'Complete';
    }
  }
}

initPopup();

window.addEventListener('pagehide', () => {
  chrome.runtime.sendMessage({ type: 'PWS_POPUP_CLOSED' }).catch(() => {});
});
