# ProWebScraper Listing Counter — Chrome Extension

Chrome extension for **ProWebScraper (PWS)** that counts product detail cards on listing pages, auto-detects pagination, and collects all product detail page URLs.

## Features

- **Product card counter** — Detects repeated product/item cards on the current listing page
- **URL collection** — Extracts HREF URLs that look like product detail pages
- **Auto pagination detection** — Supports:
  - Click pagination (Next button)
  - Numbered page links
  - Load More button
  - Infinite scroll
- **Live overlay** — On-page progress panel while scanning
- **Export** — Copy all URLs or download as CSV

## Install (Developer Mode)

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select this folder: `PWS Chrome Extension`
5. Pin the extension from the toolbar

## How to Use

1. Open any **listing page** (category, search results, shop grid, etc.)
2. Click the **PWS** extension icon
3. Choose:
   - **Quick Count** — Count cards & URLs on the current page only
   - **Start Full Scan** — Walk through all pages (set max pages limit)
4. When finished, you will see:
   - **Total URL count**
   - **List of product detail HREF URLs**
5. Use **Copy All** or **Export CSV** to save results

## Pagination Types Handled

| Type | Detection |
|------|-----------|
| Next button | `rel="next"`, aria-label, class names |
| Numbered pages | `.pagination`, `.pager` containers |
| Load More | Button/link text "Load more", "Show more" |
| Infinite scroll | Long scrollable page without next button |

## Output Example

```
Total URLs: 48
Pagination: Click (Next)

1. https://example.com/product/widget-a
2. https://example.com/product/widget-b
...
```

## File Structure

```
manifest.json
background/background.js
content/
  utils.js        — Card detection & URL extraction
  pagination.js   — Pagination auto-detect & navigation
  scraper.js      — Main scan orchestration
  overlay.css     — On-page UI
popup/
  popup.html/css/js — Extension popup UI
icons/
```

## Notes

- Works best on same-origin product links within listing grids
- Utility links (cart, login, blog) are filtered out
- Use **Stop** to end a long scan early; collected URLs are kept
- Default max pages: 50 (adjustable in popup)

## Gujarati / હિન્દી સારાંશ

આ extension listing page પર product detail cards ગણે છે, pagination automatically detect કરે છે (click, scroll, infinite scroll), અને અંતે તમને **counter + product detail page ની HREF URLs** આપે છે.
