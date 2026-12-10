# Changelog

All notable changes to `@braincrew-lab/langchain-canvas` are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/), and the
project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- Refreshed default look of the panel chrome (patch-level UI refresh; props, labels and exports are unchanged). Defaults move to a restrained violet accent (`#6b4ff6`), hairline borders and 8px controls. Tabs mark the active document with an underline rule, keep their close button's space but show it on hover, focus or the active tab (always on touch screens), fade at the edge that has more to scroll and scroll sideways with a vertical wheel. Header buttons, version and export menus share one 32px control with a visible focus ring; menus open with a short scale + fade.
- A web page and a paged viewer (PDF / Office pages) fill the panel edge to edge instead of sitting in a padded, framed inset. The tablet and mobile preview widths still show the page as a card on the stage colour.
- Motion is shorter and token-driven: a tab switch crossfades the body only (160ms), the header no longer replays its entrance.

### Fixed

- A web page wider than the frame (a `width:100%` block with a margin, a fixed-width table, a `100vw` hero) is no longer cut off at the frame's right edge. The scroll fix for templates that hide overflow made `body` the scroll container, so wide content was clipped and its horizontal scrollbar sat at the very end of the document; the document now scrolls on the viewport (`html`) and `body` stays `overflow: visible`, so the frame scrolls sideways like a browser tab. A Chromium gate (`pageViewport.browser.test.ts`, `CANVAS_BROWSER_GATE=1`) checks four page shapes at 360-1180px frame widths: nothing drawn lies outside the scrollable width and every edge can be scrolled to.

### Added

- Theme tokens for shape and motion: `--cv-hover`, `--cv-border-strong`, `--cv-accent-contrast`, `--cv-focus`, `--cv-radius-sm`, `--cv-radius-xs`, `--cv-control`, `--cv-tab-height`, `--cv-shadow-pop`, `--cv-body-padding`, `--cv-stage-bg`, `--cv-ease`, `--cv-ease-out`, `--cv-duration-fast`, `--cv-duration`, `--cv-duration-slow`. Durations are 0 under `prefers-reduced-motion: reduce`. See "Theme and motion" in the getting-started guide.
- A slim write-progress line along the panel's top edge while the open document streams (or the canvas is `busy`). It takes no layout space.
- A tab that arrives while the panel is open rises in with a short accent highlight; tabs present when the panel mounts do not flash.
- A web page frame stays transparent until its first load, then fades in (no white flash of an empty frame).
- The reading position is kept per tab: the body's scroll and, for a read-only web page, the scroll inside the frame (the page reports it as `viewer_scroll`; the host answers with `restore_scroll` after the next load, unless a link fragment is pending).
- A read-only page forwards `Mod+\` (Cmd/Ctrl + backslash) to the host like Escape (`viewer_key`), replayed as a `keydown` on the frame element, so a host can toggle its panel while focus is in the page.

## [0.7.60] — 2026-12-10

### Added

- Links between the pages of a multi-page site now work in a read-only canvas. A relative link from one root `.html` page to another (`<a href="about.html">`, `./services.html#team`) opens that page's tab — reopening it if it was closed — and scrolls to the `#fragment` once the page has loaded. The frame still never navigates: its link guard hands the `href` to the host as an `open_page` message, and the host accepts it only from that page's own frame and only for an existing root `.html` / `.htm` page (no scheme, absolute path, query, folder or `..`, encoded or not). A link to a page the canvas does not have shows a short note and stays put; external links stay blocked as before. Hosts that draw their own tabs pass `<Canvas onOpenPage>` (return `true` to take over) and can call `store.getState().openPage(path, fragment)`. `resolvePageLink` is exported. Edit mode is unchanged: a click on a link selects it.

### Fixed

- The link guard now also cancels SVG links (`href` or `xlink:href`), image-map `<area>` links and links inside an open shadow root; before, a click on one of them could navigate the frame itself.

## [0.7.59] — 2026-12-09

### Fixed

- An HTML page on the canvas no longer reloads by itself when the host renews the ticket in its asset URL. `srcDoc` now follows where the URL points (query values blanked), and the renewed URL is posted to the page as an `asset_base` message, which the page uses for later asset references and for images still loading. The asset origin list is compared by value, since it is rebuilt on every render.
- An HTML page no longer opens blank. Chrome could leave a newly mounted sandboxed `srcdoc` frame unpainted until its box was laid out again; the frame is now laid out again on `load`, without a reload.

## [0.7.58] — 2026-12-08

### Fixed

- Clicking a cell in a read-only workbook no longer throws `Cannot perform 'get' on a proxy that has been revoked`. Fortune-sheet calls `afterCellMouseDown` from a timer after its state draft is closed, so the hook threw on every click and never ran. `SHEET_PAINT_HOOKS` no longer sets it.

### Changed

- A click on a linked cell in a read-only workbook selects the cell and does not open the link. `openWebLink` and `afterCellMouseDown` are removed from `sheetPaint.ts`.

## [0.7.57] — 2026-11-08

### Fixed

- Renewing only a page-rendering URL's `ticket` keeps the existing page viewer, focus, zoom and reading position; failed pages retry using the new credential. Every other URL field, document version and source revision still scopes reading state. Tickets are excluded from the saved layout identity, not from image requests.
- Paged previews retain each page's first valid aspect ratio in their Canvas-store reading session, including across tab remounts. Raster rounding no longer feeds back into fitted page sizes; changing the semantic source or revision resets the learned ratios.
- `CanvasProvider` honors replacement of an explicitly supplied store. Mounted page viewers reset their DOM and layout state when the store changes instead of carrying another store's reading state into the new instance.
- Paged previews retain decoded image nodes across resolution changes and tab remounts in a store-scoped cache bounded to 16 detached pages and 16 million pixels. Upgrades decode before replacing visible pixels; visited offscreen pages defer upgrades and ticket renewals until near the viewport.
- Image transport failures clear affected pixels instead of treating authorization denial as a safe resolution fallback. Committed images notify host load/error capture after detached loading or cache restoration, keeping preview availability and selection state synchronized.
- Restored document pages appear without a blank-to-visible entrance fade; switching away from a page preview no longer restarts a persistent canvas fade.

## [0.7.56] — 2026-11-05

### Changed

- Hosts can opt into read-only Office element references with `selectionMode`, authenticated `loadElements`, `onAddElement`, and controlled `selectedElements`. Page overlays use revision-bound semantic geometry; Excel attaches actual sheet/range identities. Selection does not enable editing, and missing, ambiguous or failed metadata remains visible rather than guessing a target.
- Semantic element hit targets are invisible at rest, including already-attached targets. Hover reveals only a 1px accent border at 24% opacity and a 3% tint; keyboard focus retains a separate 1px 50% accent outline without changing hit-target stacking.

- Paged file previews use continuous vertical scrolling with a synchronized thumbnail rail, fit/zoom controls, lazy images, slide-shaped placeholders, and visible page failures. Current-page tracking remains stable on short slides and host width changes; zoomed pages retain native keyboard panning.
- Word files use server-rendered page images with one compact navigation/zoom row. The selectable-text mode, mode-switch row and pagination disclaimer have been removed; unavailable pages offer retry and files without page metadata retain image/file fallbacks.
- Office previews fit the available Canvas height instead of clipping their controls below the viewport. Read-only workbooks use a compact formula bar that preserves multiline values and distinguishes saved results from recalculation. Editable workbooks are unchanged.
- `chrome.tabClose` optionally shows non-destructive tab close buttons. Closing preserves files and history, selecting a closed artifact reopens it, and remote updates do not silently reopen closed tabs.
- Office viewer chrome is localizable through `CanvasLabels`; distributed styles include compact page and workbook controls. Read-only HTML frames forward Escape from the active iframe and reject edit messages.
- Document tabs remain in one horizontally scrollable row on narrow panels. Scroll tracking waits for resize re-anchoring so returning from an expanded host view preserves the selected slide.
- Document tabs are 33px high; page controls share one 37px row. Read-only workbook metadata and formula inspection share one strip; cached-value guidance is available on the result tooltip instead of occupying a footer.
- Page raster requests follow rendered width and device pixel ratio, then apply a 1.2× fidelity multiplier: 1920/2400/2880px instead of 1600/2000/2400px. Display size and zoom remain unchanged; thumbnails stay at 480px. The host page endpoint must accept widths up to 2880px. Responsive fit padding is also used for scroll anchoring, with symmetric scrollbar gutters.
- Page viewers use minus/percentage/plus zoom controls with a baseline 100% reset, whole-page and width-fit actions, direct page entry and toolbar-safe keyboard navigation. Slides initially fit the whole page; narrow viewers initially collapse thumbnails. Hosts can supply `renderTabIcon` to reuse their file icon palette.
- Read-only workbook sheet tabs vertically center their names, highlight the active sheet and hide inert editing menus while retaining native sheet switching, overflow navigation and zoom.
- Reading state is retained per Canvas store and document revision across tab changes without keeping hidden viewers mounted. Zoom preserves the selected page's reading center; short fitted pages retain their page alignment.
- Read-only workbooks support keyboard sheet switching, validated cell-address navigation, value/formula copying, and sparse numeric range summaries in the existing footer. Summaries exclude formula caches. Scroll capture does not serialize the workbook or write document data.

## [0.7.55] — 2026-10-27

### Fixed

- A Word preview no longer flickers at some panel widths. The preview fits its pages to the box width, and with a classic scrollbar (Windows, or macOS set to always show scrollbars) the fitted height decided whether the box scrolled; the scrollbar then took 17px of width and the fit changed again, so the page jumped between two sizes many times a second. The preview box now always keeps the scrollbar's space (`scrollbar-gutter: stable`), so its width no longer depends on the fit. Overlay scrollbars are unchanged.

## [0.7.54] — 2026-10-20

### Fixed

- Chart pictures in a read-only workbook now land on the right sheet and the right anchor. Before, the replay guessed which printed page belonged to which sheet, and which shape was a chart by its colors. A formatting-only first sheet or a hidden sheet moved every picture one sheet over. Now the host renders a print copy with one page per chart (`xlsx_chart_gallery`), each page marked with a small text `lcx<salt>chart<k>`, and `PdfSourceConverter.chart_images` crops each page by that marker. The salt is the first 12 digits of the workbook's sha256, so a crop from another file is never placed. The copy is the same bytes for the same workbook, so a host's render cache holds. A crop is placed only when its bytes are a PNG with a positive width and height and its box has a positive, finite width and height. A workbook with more than 40 charts, a host that cannot crop, or a failed copy lists the chart pages under the grid; so does a workbook in which any chart or notice got no picture (no crop, a refused crop, or one left out by the 8 MB cap), and the pictures already placed stay. A marker that LibreOffice splits over several text objects stays out of the crop, and a rotated gallery page is not cropped. Chart pictures are capped at 8 MB per workbook, and each chart is drawn at 120x80 px or more and 1600x1200 px or less.
- Excel 2016+ charts (chartex), and regular charts inside a group or an `mc:Choice`, show a notice picture at their anchor ("미리보기에서 지원하지 않는 차트입니다 / Chart type not supported in preview"). Before, openpyxl dropped them and LibreOffice drew an unrelated line chart called "Chart Title". `xlsx_sheets_and_charts(data, read_only=True)` lists them as `unsupported` boxes. A chart sheet or a free-floating chart still has no anchor cell, so the chart pages stay listed for it. A workbook whose only unreadable charts are Excel 2016+ charts lists no chart pages while every notice and chart got its picture. A chart inside a group or an `mc:Choice` also keeps the chart pages listed, because openpyxl cannot read it.
- A crop is placed only when a browser can decode it. Besides the checks above, every row of the pixel data must start with a filter type from 0 to 4 (checked while inflating, in the same 1 MiB steps), every chunk type must be four ASCII letters, and no critical chunk other than `IHDR`, `IDAT` and `IEND` may appear; ancillary chunks (`tEXt`, `pHYs` and the like) are still accepted.
- A chart object that was found but got no box is no longer dropped without a trace. An Excel 2016+ chart with no anchor cell (an absolute anchor), one past the 500-anchor budget, or one that failed while being placed is listed as `unboxed`, so the chart pages are listed under the grid. A chart inside a group or an `mc:Choice` keeps its one `unboxed` entry; it is not counted twice.
- A drawing read that stopped at one of its limits (the object cap, the text cap, the per-worksheet cap, or a part skipped for the byte budget) is listed as one `unboxed` chart for the workbook. Before, a grouped chart or Excel 2016+ chart after many shapes was never found, and the preview showed fewer charts and no chart pages. A workbook that stays under every limit is unchanged.
- Anchors are held inside Excel's sheet: a column or row past `XFD` / 1,048,576 is cut back, and a sheet's drawing positions are computed from its sized and folded lines only, so one anchor at the last row costs no more than one at the first. A read-only preview places at most 500 pictures and charts per workbook; the editable import (`xlsx_to_sheets`) keeps every picture as before.
- A chart that sits after a picture in a full drawing is no longer missed. When the object or text cap was reached, the read looked at the next child only; a picture there ended the check, so a chart behind it was never counted and the chart pages stayed unlisted. Now the read is incomplete when any child left in that list is an object (pictures are still not read).
- A full read followed by an empty worksheet or an empty drawing part is complete again. After exactly 500 shapes, a later sheet or drawing part with nothing to read made the read incomplete and listed the chart pages for no reason. Now a later sheet or part counts only when it holds an object the reader would return; a part the byte budget refuses still counts. The same goes for a later anchor in the same drawing: one that holds only a picture no longer makes the read incomplete.
- A chart notice, or a grouped chart's listing, now lands on the sheet openpyxl loaded. Before, the preview joined the drawing reader's own sheet numbers to openpyxl's worksheets, and the two could disagree: a dialog sheet ahead of a worksheet, a workbook part other than `xl/workbook.xml`, or a hand-made package (a repeated relationship id, an absolute target with a dot segment, a sheet without `r:id`, an external target) moved a notice to another sheet or dropped it without listing the chart pages. Now the preview lists, for each worksheet openpyxl loaded, the drawing parts openpyxl found for it, and the reader reads exactly those parts. A listed part the archive lacks leaves the read incomplete, so the chart pages are listed. `read_drawing_objects` also numbers the sheets of a package laid out the usual way as openpyxl does: the workbook part comes from `[Content_Types].xml` (the template macro, template, macro, then plain workbook type; `xl/workbook.xml` when none is named or the part cannot be read), a sheet with no `r:id` or no part in the archive takes no number, and neither does a chart sheet; a dialog sheet or macro sheet takes one.

### Added

- The text view of a workbook (`XlsxSourceConverter`, so `read_canvas`) lists the text inside drawing shapes under each sheet, after the cells, as `#### shapes (text in drawing shapes)` with one line per shape (`- E2 name: text`). Hidden shapes are left out, and shape text is made safe to show a model (`model_safe_text`). A workbook without shape text gives the same output as before. The reader behind it, `xlsx_drawings.read_drawing_objects`, reads shapes, connectors, grouped shapes, chartex frames and the charts above from `xl/drawings`, within the archive limits, and refuses a part with a DOCTYPE, a NUL, invalid UTF-8 or more than 16 MB. Each relationships part and each drawing part is parsed once per call however many sheets name it, and both count against one byte budget. Nothing under `mc:Fallback` is read, text runs included, and a chart anchor wrapped in a drawing-level `mc:Choice` is reported like a chart inside one. `read_drawing_objects_checked` returns the same list plus a flag that is False when a limit cut the read short; `read_drawing_objects` is unchanged and delegates to it. `read_sheet_drawings_checked` reads the drawings a caller lists for each sheet and numbers the sheets by that list, with the same limits and flag.
- A shape inside a group is labelled with the cell its own top-left sits in, so the three boxes of an approval group read `H1`, `I1` and `J1`. The child's coordinates are mapped through each group's transform; columns and rows between the anchor's two corners are taken to be of equal size. A shape with no coordinates, under a one-cell anchor, or in a group without a usable transform keeps the group's cell. The anchor is still the group's.

### Removed

- The public functions `xlsx_fit_to_one_page` and `xlsx_printed_sheets`, and the page-order guessing and stacking they served. `PdfSourceConverter.chart_images` no longer finds charts by color; it reads the gallery markers.

Python only; no npm change.

## [0.7.53] — 2026-10-13

### Fixed

- A read-only workbook looks like the file in Excel. `xlsx_sheets_and_charts(data, read_only=True)` (used for every read-only workbook the replay shows) now carries what the grid used to drop:
  - hidden and very hidden sheets stay hidden (`hide: 1`; the sheet keeps its index so chart pictures still pair with their sheets), and the first visible sheet opens;
  - hidden rows and columns stay hidden (`config.rowhidden` / `config.colhidden`), and pictures and charts below or right of them move with the folded grid; a sheet keeps its tab colour;
  - number formats with sections show the section a value falls in: `#,##0;[Red]\(#,##0\);\-` shows `-1500000` as a red `(1,500,000)` and `0` as `-`. Colour tokens (`[Red]`, `[RED]`, `[Blue]`, `[ColorN]`), conditions (`[>=1000000]`), quoted text, `\x`, `_x` and `*x` are read; formula cells get the same treatment, and numbers keep Excel's right alignment;
  - conditional formats are decided against the values the file holds and written into the cells: every `cellIs` operator, text rules, blanks, errors, duplicates and uniques, top/bottom N and percent, above/below average, time periods, expressions (cell references move with the cell; `AND`, `OR`, `NOT`, `ISBLANK`, `ABS`, `MOD`, `LEN`), colour scales, data bars and icon sets. Priority and stop-if-true are kept, and a number-format colour beats a rule's font colour. A rule that cannot be decided is listed on the sheet under `lcxSkipped` instead of being dropped;
  - strike-through, text rotation (the 0-180 encoding Excel and Fortune share) and stacked text, with auto-height rows grown so turned text is not clipped; indent; patterned and gradient fills; notes; web links (http, https and mailto only) and links to a cell in the workbook; the list-validation arrow on cells that hold a value.
- The read-only grid paints what Fortune-sheet has no field for. `TableRenderer` passes Fortune `hooks` from `sheetPaint.ts` to a read-only workbook: patterned and gradient fills and data bars replace the background brush, icons and the list arrow are drawn over the cell, and a click on a web link opens it in a new tab without an opener. Indent moves the text through a small addition to the Fortune patch (`patches/@fortune-sheet__core@1.0.4.patch`).
- Editable tables are unchanged: `xlsx_to_sheets` still returns the same sheets, and the parity golden file did not move.

## [0.7.52] — 2026-10-12

### Fixed

- A read-only workbook is drawn from the sheet the host parsed, as it is. Before, the first-sheet `rows` were merged over it, which moved values up one row, replaced number formats such as `#,##0` with `General`, put column letters in row 1 and dropped the last rows. A sheet with no cell values but a picture (a chart-only sheet) also keeps its picture. Read-only means the parsed `sheet` is the truth; `rows` are never merged into it. Editable tables are unchanged.
- A chart that was shrunk to fit its page is found again. The chart finder (`PdfSourceConverter.chart_images`) now counts a colored fill as a bar from 1pt (it was 4pt, and a fit-to-page chart draws bars about 3pt wide), and a chart area must be at least 8% of the page width and 4% of the page height (it was a fixed 100 x 60pt). A workbook with a small or shrunk chart now gets its picture instead of a page image under the grid.
- `PdfSourceConverter.chart_pages` uses the same chart finder. Before, it counted shapes and text objects, so a printed table page could pass as a chart page. Now a page counts when it holds a chart area. A chart cut by a page break still counts on each page that shows at least a quarter of it (`chart_cut_min_visible`).
- Charts are paired with their crops one sheet at a time. Before, one wrong count anywhere in the workbook dropped every chart picture and showed whole pages instead. Now each sheet is matched with its own printed page: a sheet whose crop count equals its chart count gets each picture at its anchor, a sheet with a different count gets its pictures stacked under its data, and the other sheets are unaffected. The page map skips hidden and empty sheets (`xlsx_printed_sheets`). A workbook with a chart sheet, or a crop on a page past the last printed sheet, still falls back to the chart pages under the grid, because the pages can no longer be matched to sheets.

### Changed

- `chart_box_min_width` and `chart_box_min_height` on `PdfSourceConverter` are now absolute floors on top of the page share, and default to 0 (they were 100 and 60). `chart_min_big_paths`, `chart_min_area_paths` and `chart_max_text_objects` stay as attributes but are no longer read.

## [0.7.51] — 2026-10-09

### Security

- An html page runs in a tighter sandbox. The `srcdoc` iframe now allows scripts only — popups and modal dialogs are no longer allowed — so a page cannot open new windows or block the host with `alert()`.
- An html page carries its own Content Security Policy. `withCspPrefix` puts a CSP meta tag at the top of the page before it is shown, so the page can load assets only from the host's asset origin (taken from `assetBaseUrl`) and cannot send data anywhere else.

## [0.7.50] — 2026-09-18

### Fixed

- A link inside an html page never leaves the frame. The page is shown in a `srcdoc` iframe, which resolved a bare `#section` link against the host page's URL, so a table of contents entry or a "back to top" button loaded the host site inside the frame and the host refused the connection. Read-only pages now scroll to the in-page target instead; every other link is dropped and a form never submits, in both modes.

## [0.7.49] — 2026-09-15

### Added

- `chrome.htmlPreviewWidth` (default on): a host can leave out the Desktop / Tablet / Mobile width switch above a web page. The page then always takes the full width. A read-only html tab with nothing left in its toolbar draws no toolbar box; fixed-ratio slides no longer show an empty one either.
- Printing a web page to PDF keeps each card on one page. The print frame lays the page out at paper width and keeps every box with a fill, a border or a shadow that is shorter than a page from breaking in the middle. A section that holds cards of its own may still break between them, so it does not leave half a page empty.

### Fixed

- A web page printed to PDF keeps its background colours and has no page margin, so a dark page prints as it looks on screen instead of as text on white inside a white frame.

## [0.7.48] — 2026-09-14

### Fixed

- A spreadsheet grid now follows its panel when the panel is resized by dragging its edge or collapsing a sidebar. Before, the grid kept its old size and left a blank area beside it until the browser window itself was resized.
- A read-only workbook grid covers the whole panel, so a sheet with little data no longer shows a blank strip past its last row or column. Editable tables keep their own sizing.

## [0.7.47] — 2026-09-10

### Fixed

- The slide estimator, the editor, the thumbnails, the print sheet and the PPTX writer share one 96 dpi page, one default leading (1.2) and one bullet hanging column, so a box wraps the same way on screen and in the file. Boxes that grow with their text get a font-derived ink guard on screen only. Rectangles are square and a line element is its box's center line, as the file draws them; stroke widths and paragraph spacing scale with the type.
- Both Word doors declare Letter with 1 in margins and size tables from that text column; the browser Word exporter keeps every markdown block and embeds PNG/JPEG/GIF data images with their original bytes, raising a clear error for invalid image data instead of dropping the picture.
- Native Microsoft Word and PowerPoint rendering is not verified; LibreOffice may re-fit `normAutofit` text on its own (see `docs/02-protocol.md`).

## [0.7.46] — 2026-09-07

### Added

- A workbook's charts show inside the read-only grid, as pictures placed at their anchor cells. `PdfSourceConverter.chart_images` crops each chart area out of the rendered pages (the box LibreOffice draws around a chart, with colored marks inside), `xlsx_sheets_and_charts` reports where each chart sits in Fortune pixels, and the replay pairs the two in order. When the counts disagree the previous behavior stays: the pages that carry charts are listed under the grid. Python only; no npm change.

### Fixed

- Chart pictures count Fortune's 1px row and column borders, so a chart anchored fourteen rows down lands fourteen pixels lower — exactly where the cell is. Floating pictures keep the earlier geometry until the TypeScript reader and its golden move with them.

## [0.7.45] — 2026-09-07

### Added

- `readOnly` prop on `<Canvas>`: an `.html` page renders as something to look at, not to hand-edit. The in-frame inspector is not wired (no hover, selection, drag, `contenteditable` or toolbar commands) and the edit toolbar is left out; only the device-width switch stays. Asset references (`assets/…`, `sources/…`) still resolve for display, and agent edits still land through the store. JavaScript only; the Python package is unchanged since 0.7.44.

## [0.7.44] — 2026-09-07

### Added

- Deck editing one slide at a time, by element id: `read_canvas(slide=)`, `edit_slide_elements`, `set_slide_elements` (#131); `add_slide` copies one of the deck's own slides (#130); the deck outline and the copy reply name the page and its orientation (#129). Python only; no npm change.

## [0.7.43] — 2026-09-07

### Fixed

- `PdfSourceConverter.chart_pages` no longer counts embedded pictures as charts and skips pages with more than 200 text objects, so a sheet full of screenshots or colored header cells is not shown as a stack of page images under the workbook grid. Measured: a 26-page QA workbook went from 21 "chart pages" to none; a deck with four chart sheets still reports exactly those. Python only; no npm change.

## [0.7.42] — 2026-09-06

### Added

- `PdfSourceConverter.chart_pages(pdf, path=)`: the 1-based pages that draw a chart (a picture, two or more shapes wider than 40pt, or forty filled shapes). A host that renders office files to PDF can point its converter's `chart_pages` at this so the workbook viewer lists chart pages the same way live and on reload. Python only; no npm change.

## [0.7.41] — 2026-09-06

### Added

- `editable_workbooks` (default on) on `source_preview_events` and `hydrate_events`: a host that keeps workbooks read-only opens an uploaded `.xlsx` as a file tab with its sheets on the wire, the same grid as a published workbook, with editing off. Python only; no npm change.

## [0.7.40] — 2026-09-06

### Fixed

- Workbook viewer: the read-only grid collapsed to its sheet-tab bar inside a file tab because Fortune-sheet needs an explicit container height; the panel now sets one.

## [0.7.39] — 2026-09-06

### Added

- Workbook viewer: a `.xlsx` published at the canvas root opens as a read-only spreadsheet (its sheets on the wire as `FileData.workbook`, drawn by the table renderer with editing, toolbar and formula bar off) with the rendered pages that carry charts underneath (`FileData.chartPages`, from a host converter's optional `chart_pages`). A printed page of a spreadsheet was unreadable; a grid is what a workbook is.
- `TableRenderer` takes `readOnly`.

## [0.7.38] — 2026-09-06

### Changed

- A workbook published at the canvas root (`.xlsx` written by code) replays as a `file` tab — its own sheets, charts and formatting through the host's page renderer — instead of the editable grid an upload under `sources/` opens as. Python only; no npm change.

## [0.7.37] — 2026-09-06

### Added

- `chrome.fileVersions` (default on): a host can leave the version rail off on stored-file tabs, where the file is viewed rather than edited.

## [0.7.36] — 2026-09-06

### Fixed

- File previews (Word preview, images, page viewer) refetch the moment a commit lands: the preview URL carries the commit revision, so an agent edit shows at once instead of whenever the file URL happened to change. Measured: the Word preview lagged the tool's commit by about ten seconds.

## [0.7.35] — 2026-09-06

### Changed

- Page viewer: pages and thumbnails draw with square corners (a document, not a card), and the file card below the viewer is left out unless it carries a download link.

## [0.7.34] — 2026-09-06

### Added

- Page viewer for stored files: a `file` tab whose `pageCount` is known (a deck, a PDF) opens as a rail of numbered thumbnails plus the chosen page at reading size, with keyboard paging. Pages are fetched one at a time from the host's page endpoint (`pageBaseUrl` on `<Canvas>`, `resolveCanvasPageUrl`), so a 38-page deck no longer arrives as base64 sheets. `FileData.pageCount` is derived by the same page-one render that makes the cover — no extra render.

### Changed

- Grid sheets (`FileData.grids`) are derived for workbooks only; paged documents carry `pageCount` instead. Without a page endpoint the cover still shows.

## [0.7.33] — 2026-09-06

### Fixed

- Slide thumbnails: every aligned text and every shape stretched to the full slide because the text and shape style spreads (`height: 100%`) overrode the box height; the rail showed solid blocks and giant highlight bands while the editor was right. Measured on a 38-slide deck: 22 of 26 boxes at 99% height before, 0 after.

## [0.7.32] — 2026-09-06

### Added

- A `.pptx` or `.xlsx` a host's tools publish at the canvas root opens as a file tab and survives a reload, like the Word working copy already did. `exports/` and `assets/` stay hidden.
- `source_preview_events` / `hydrate_events` take an optional `converters` list, so a host can put its own page renderer (an office-to-PDF service) ahead of the defaults.
- `FileData.grids`: every page as labeled thumbnails tiled into grid sheets; the file tab draws them when present and keeps the page-one cover otherwise.

## [0.7.31] — 2026-09-05

### Added

- Slides: an element's `rotation` (degrees, clockwise, about the box centre) travels the whole path — pptx import, the editor, thumbnails, the present view, print/PDF export and the pptx export.
- Slides: portrait pages. Text metrics follow `data.page`, so a portrait deck measures, checks and exports on its own shape; `write_canvas` documents `{"widthIn": 7.5, "heightIn": 10}` for a portrait deck.
- Slides: a deck save reports what it changed since the last save (`Changed since last save:` — moved, resized, rotated, text, restyled, added, removed, reordered, page), with elements matched by id.
- Slides: `review_deck` adds a pixel note of what the last save visibly changed (`visual: slide 2 changed 6.6% (elements "title")`) when a page renderer is mounted.
- Slides: `wrap: false` for a box PowerPoint never folds; the import carries the file's stored autofit shrink and its text insets; a snug one-line label shrinks a hair instead of wrapping.
- Word: the outline keeps a table's shape — merged cells once with their span, `[#RRGGBB]` shading, pipe-safe rows. HTML and Markdown to Word carry colspan, rowspan, fills, alignment and column widths. `merge_document_table_cells` and `style_document_table_cells` edit an uploaded document's tables in place.
- `workbook_working_copy` is exported from the package root.

### Fixed

- Point sizes are carried at two decimals, so a pptx round trip returns them exact.
- Deck check: no false "text runs past the box" warning on a portrait deck.

## [0.7.30] — 2026-09-04

### Fixed

- Markdown and HTML to Word: bold, italic and strikethrough inside table cells; `***bold italic***`, `~~strike~~` and inline code as runs; fenced code as a monospace block that keeps its indentation; block quotes; bullet and numbered lists nested to three levels; a line that ends in two spaces breaks the line. A thematic break (`---`, `<hr>`) is now a rule, not a page break. Measured on a user's sample where every one of these left the door as raw markdown.

## [0.7.29] — 2026-09-04

### Added
- **The panel chrome is the host's to word and to trim.** `<Canvas labels>`
  overrides any user-facing string the package renders (a partial map — the
  rest keep their defaults) and `<Canvas chrome>` leaves out pieces a host
  draws itself: the header, the status badge, undo/redo, the version rail,
  the Export menu, the Word-preview note and status line, a file card's
  facts or its download link. Counted: 54 always-visible strings and 116 editor-toolbar strings
  now route through `labels`; catalog names (themes, templates, fonts) and
  default content stay in the renderers on purpose. Both props default to
  the package's own look, so nothing moves for a host that passes nothing.
- **`buildExportActions`** lists the client-side exports for an artifact as
  data (label, extension, run), the same list `<ExportMenu />` draws — a host
  drawing its own export control gets identical files. The store publishes
  `renderedHtml`, the panel body's markup with editor chrome stripped, while
  an artifact is on screen.
- **`visibleTabs`, `workingCopyIds`, `WORKING_COPY_MARKER`, `SOURCES_PREFIX`**
  are public: a host can count and list files by the same rule the tab bar
  uses.
- CSS tokens `--cv-ok`, `--cv-ok-weak`, `--cv-danger`, `--cv-danger-weak`
  for the semantic colours the badge and delete affordances used to hardcode.

### Fixed
- **The person's first edit of an agent-written table no longer remounts the
  grid.** The workbook re-keyed when the artifact gained a `sheet` — which is
  exactly what the first hand edit creates — so a sheet someone had just
  added snapped back to Sheet1 with a flicker. The key now changes only for
  outside data changes and sort/filter views.
- **A `.md` file exports as `<stem>.docx`, not `<stem>.md.docx`.** The
  export stem now strips `.md`/`.markdown` like it strips the other canvas
  extensions.
- **A Korean title downloads under its own name.** `slugify` keeps letters
  and digits of any script; only punctuation and whitespace fold into
  dashes. `"매출 보고서"` used to download as `artifact.html`.

## [0.7.28] — 2026-09-01

### Fixed
- **No light engine no longer means blank cells.** With no formula evaluator
  configured, a save that writes formulas now falls through to the
  `xlsx_recalc` workbook engine (when wired) instead of leaving the cells
  without display values — a deployment that ships LibreOffice but not the
  formula CLI gets values on screen, at the cost of the engine's seconds on
  formula saves only.

## [0.7.27] — 2026-09-01

### Added
- **What the grid engine cannot run, the workbook engine can.** The table
  tools and the export tool take an `xlsx_recalc` hook (bytes → bytes; the
  reference deployment puts LibreOffice behind it). A save whose check left
  `#ERR` cells exports the sheet, recalculates the whole workbook, and lands
  the full-surface values on the cells — measured: `SUMPRODUCT`, outside
  every lighter engine, came back with LibreOffice's number, and a save with
  only supported formulas never spends the seconds. An `.xlsx` export leaves
  through the same hook, so the file opens showing numbers — including
  formulas a person typed straight into the grid.
- **A written formula lands with its value.** Measured: an agent's
  `=ROUND(H2*I2*2,0)` stored only the formula; the grid showed a blank cell,
  and cells depending on a changed value kept their stale cache. Now
  `write_table_cells` recomputes the whole sheet at save — dependents
  included — stamps every formula cell's display value, and grades the write
  in its reply (`J1 =ROUND(H1*I1*2,0) → 143000`). A formula the grid cannot
  run is flagged `#ERR` with a hint instead of showing a wrong number.
  `check_table` now verifies grid formulas too (it assumed "they evaluate in
  the grid"; an agent-written one did not), and the formula CLI gains a
  `sheets` mode (`computeSheetFormulas`) — same engine on both sides.
- **`set_slide_texts` — one slide, one save.** Replace the words of several
  text elements by id in a single call. Fourteen single-element edits with
  eight collisions (same-string matches, revision races) became one save per
  slide, one check, one image.
- **`review_deck` — look over the whole deck before handing it off.** The
  full check, a per-slide note of what changed against the original (and
  what still reads as the template's placeholder), and the deck's pages
  rendered next to the original's — grid to grid, or one slide large.
- **The export gate.** `export_canvas` refuses a deck whose check still
  names content-hiding findings (text past its box, boxes off the page,
  missing images) — those export as invisible words. `accept_findings=True`
  is the escape, for after the user has said to ship it as is.
- **Findings the copy inherited fold away.** The original's own overflowing
  boxes (recorded in the deck baseline, keyed by geometry) no longer repeat
  on every save; they fold into one closing line. A list that cannot reach
  zero is a list the model learns to ignore — measured riding along on all
  fourteen saves of one run.
- **The eye follows the change, at glance size.** A save's slide images now
  prefer the slides that save touched (not the lowest-numbered flagged
  ones), and arrive resized to 1024px JPEG — a third of the vision tokens,
  a tenth of the bytes of the full render it used to attach.
- **A text box can grow with its text, or shrink its type to fit.** `SlideElement`
  gains `autofit`: `shape` (the box takes the height its words need), `text`
  (the type shrinks to stay inside), `none` (the default — the deck check names
  the overflow). The pptx importer carries the original's setting across, the
  exporter writes `spAutoFit` / `normAutofit` with the grown height or the
  shrink, the editor, thumbnails, present view and print export draw the same
  box, and the deck check swaps the overflow finding for what an autofit box
  can still do wrong: grow off the page, or shrink below readable. One
  estimate on both sides (`slide_text.py` / `slideText.ts`, golden-tested).
  Counted before: four in ten text boxes in uploaded decks grow with their
  text, and every one arrived frozen at its placeholder's height.
- **The deck outline and the copy reply say which boxes do.** `grows` /
  `shrinks` after the size in `read_canvas`, and a count in the
  `open_deck_for_editing` reply, with the choice spelled out: let a growing box
  take its height, shorten the words, set `autofit`, or ask.

- **A canvas `.md` document leaves as a Word file.** `MarkdownDocxExporter`
  carries the same deliberate subset as the HTML door — headings, inline bold
  and italic, bullet and numbered lists, pipe tables, fenced code, page breaks,
  `data:` images. Before it, a canvas document could not be exported at all.
- **The Export menu takes host entries.** `Canvas` gains `exportExtras(artifact)`;
  entries are appended after the built-in ones (nothing is replaced) — the seam
  for server-side exports such as slides→pptx or table→xlsx.

- **A deck's tone is counted, and readable by key.** The outline now opens
  with `colors:` / `fonts:` / `sizes:` lines — every colour, face and size in
  the deck with usage counts, from every place a colour lives. And
  `read_canvas(fields="color,fontSize,...")` reads a deck as a projection:
  one compact line per element with just the asked keys, so a model checks
  the neighbours' style before adding an element instead of rereading the
  whole JSON. Unknown field names answer with the full vocabulary.
- **The fills a real deck uses all arrive.** Shape fills and outlines are
  read from the XML: theme references, preset colours, the style reference a
  shape inherits, and a gradient's first stop all resolve to hex — measured,
  only 23% of shape fills were explicit RGB, and a bank template painted 70%
  with theme references that used to arrive empty and render as black boxes.
  An explicit noFill becomes `fill: "none"`, the renderers stop guessing a
  colour for a silent shape (transparent, not the text colour), the exporter
  keeps "none" unfilled, and an unfilled, unbordered, textless spacer is not
  imported at all. A shape with no fill and no stroke is a new check finding.
- **The master rides behind the copy.** With a page renderer mounted,
  `open_deck_for_editing` renders the deck with every slide's own shapes
  removed and puts each page behind its slide as a display-only backdrop
  (`masterImage`, deduped per layout) — the logo and footer PowerPoint keeps
  out of reach on the slide stay visible while editing. The pptx exporter
  ignores it; the template skin carries the real master. Without a renderer
  the copy reply says the master is safe and returns on export.

## [0.7.26] — 2026-08-30

### Added
- **An uploaded workbook gets an editable working copy.** `workbook_working_copy`
  lands `<name>.table.json` next to a `sources/*.xlsx` upload, with the sheets,
  fonts, merges and formulas of the original. With the copy on the canvas the
  upload shows as a file card, so there is one grid — the one that saves.
- **The eye opens on its own.** `export_canvas` returns the exported file's page
  grid when a page renderer is mounted (`converters=`), and a deck save whose
  check names a slide returns that slide rendered. Measured before: told to look
  14 times, looked once.
- **Anchors take an address.** A Word edit may lead with the address the read
  printed — `"[p7] title"` — which picks that paragraph when the same words
  appear twice; the address alone means the whole paragraph.
- **A new deck takes the only PowerPoint upload as its template** when
  `template` is not set; `"template": null` opts out.
- **An upload being edited shows as its copy alone.** Once `deck.slides.json`,
  `book.table.json` or `Editing - memo.docx` is on the canvas, the
  `sources/` upload it came from has no tab of its own (the file list still
  has it). The copy names are one rule on both sides, parity-pinned.
- **A table's box grows to its rows.** Rows are as tall as their text needs,
  the way PowerPoint grows them; the element's box follows, so the selection
  frame, the deck check and the exported file agree. Cells take a 1.2 leading
  of their own instead of the host page's.
- **Undo is an edit.** Undo and redo work per file, reach `onUserEdit` (so
  what is on screen after undo is what gets saved), are refused while the
  canvas is busy, and a file's steps are forgotten once the agent writes it —
  the agent's result is a version on the rail, not a step to undo. A click
  that moves nothing is no longer recorded as an edit.
- **Pending saves can be flushed.** `useCanvasSave` returns a saver with
  `flush()`, and the store's `flushSaves()` blurs an edit in progress and
  hands every pending save through — for a host to call before a message
  starts a run, or before a version is named.
- **The canvas can be frozen while the agent works.** `<Canvas busy busyLabel=…>`
  shows a banner and the store refuses hand edits until the host thaws it.
- **A table's look is readable and copyable.** `read_canvas(sheet=…)` ends with
  `styles:` lines saying where each look lives; `write_table_cells` takes
  `{"v": …, "like": "A3"}` to copy a cell's style, plus explicit style keys.
- **The canvas tells the model where it stands.** `canvas_now` (for the system
  prompt) lists the files and what the person changed since the agent last
  wrote; `read_canvas` headers carry the file's last change (who, what, when);
  a deck read opens with a one-line-per-slide outline of every element.
- **The deck check sees text that wraps past its box**, and judges a deck copied
  from an upload by the upload's own smallest text size and page overhang.
- **A slide can hold a table.** A new `table` element type: the words as
  `rows` (a grid of strings), the grid line in `stroke`, column widths and
  row heights as percent of its box, and `cells` for what single cells do
  differently (a header fill, a bold total, a span). The editor draws a real
  `<table>` — a cell edits on double-click, a column's edge drags its width —
  and the pptx export writes a real PowerPoint table (merges, fills, grid
  lines), so the received file's table is still a table. The deck check
  reports rows that outgrow the box and small table text; the outline names
  a table by its grid and first row.
- **Tables and charts come across.** An uploaded deck's table arrives as one
  `table` element — its widths, merges, the look its cells share (from the
  cells' XML and the deck's table style sheet), and each cell's own fill or
  weight. A chart, with a page renderer mounted, is cut from the rendered
  page into `assets/` and placed as a picture; without one it is dropped and
  the reply says so.
- **Colourless text follows the slide, not the app.** An imported slide carries
  the theme's text colour as its default (`textColor`), and on the canvas and
  in the HTML export text with no colour of its own contrasts with the slide
  background instead of inheriting the app theme — a white slide's table cells
  are dark again.
- **A preset colour name is a colour.** `<a:prstClr val="white">` — the third
  way a file names a colour — now resolves through the standard table, so a
  white title on a dark slide no longer arrives colourless. WordArt takes its
  size from its box, as PowerPoint draws it.
- **A line is drawn by its stroke** on the canvas and in the HTML export, and
  keeps a visible thickness however thin its box.
- **Pictures leave the deck copy.** `open_deck_for_editing` stores pictures under
  `assets/<deck>/` and references them by path, so a copy is text the model can
  read whole (23 KB instead of 1.5 MB).

### Changed
- `write_canvas` refuses a `.slides.json` whose deck keys sit outside `data`, that
  does not match the schema, or that carries both `elements` and structured text;
  and a `.table.json` with keys outside `data`, that does not parse, or that would
  drop the person's grid state. The reply names the fix; nothing is saved.
- A table save is normalised so `columns` and `rows` are always present, and the
  table renderer no longer crashes when they are not.
- The small-text check judges a deck copied from an upload by the original's own
  smallest size, so its footnotes pass and only smaller new text is called out.
- `edit_canvas` with identical `old` and `new` saves nothing.
- An agent's write to a spreadsheet redraws the grid at once (`meta.remoteSeq`),
  where before it showed only after a reload.
- The spreadsheet grid does not persist Fortune's mount-time normalisation as an
  edit; a change counts once the person has pointed at or typed into the grid.
- Tool descriptions and `CANVAS_GUIDANCE` say, per office format, which file is
  edited and how; the refusal for writing into `sources/` names the way in.

## [0.7.25] — 2026-08-28

### Added
- **A PowerPoint deck can be imported and edited.** An uploaded `.pptx` is read
  into slide elements — shapes, text, position and colour — instead of staying a
  file you can only look at. `create_deck_tools` copies a deck out of `sources/`,
  where nothing is editable and no exporter matches the name, into a place where
  both work.
- **A slide element holds what a deck actually uses.** `stroke`, `strokeWidth`,
  `fontFamily`, `lineHeight`, `verticalAlign`, `highlight`, `spaceBefore` and
  `spaceAfter` are new fields on the slide protocol. Counted against one sample
  deck, the old model could not hold the font of 117 runs, the line spacing of 26
  paragraphs, the outline of 9 shapes or the vertical anchor of 9 frames. A shape
  with an outline and no fill had nothing to draw at all and came out invisible.

### Fixed
- **Print matches the screen.** The print page was built at 128 px per inch, so a
  10-inch deck printed as if it were 13.33 inches, and font size was written in
  `vw` — a share of the print frame — so the same deck printed at a different
  size depending on the frame. The page is now `widthIn * PAGE_DPI` with absolute
  px, the same numbers the screen uses. The print path also wrote none of the
  eight properties above; it writes all of them.
- **A slide is drawn the same way everywhere.** `textStyle(el, scale)` is shared
  by the editor, the thumbnail and the presenter view. Two bugs fell out of the
  merge: px properties were not multiplied by the view scale, so paragraph
  spacing opened at full size inside a thumbnail; and thumbnail text had a width
  but no height, so `overflow: hidden` had nothing to clip against and text ran
  over the slide below.
- **A slide wears the background it inherits.** PowerPoint resolves a background
  through slide, then layout, then master. Reading only the slide left 2 of 6
  sample slides white where the master says `#151515`. The chain is followed now,
  and all three colour notations are read (`srgbClr`, `schemeClr` with
  `lumMod`/`lumOff`, `prstClr`), along with gradients and picture fills.
- **A version number stops going backwards.** The version rail counted saved
  versions and the in-progress tail together, so it could read `v2 of 2` and then
  `v1 of 1`.
- **A tab is named after the file, not after what the file is.** A tab reads
  `Q3 review`, not `Q3 review.slides.json`.

## [0.7.24] — 2026-08-27

### Added
- **Third-party notices ship with the package.** The build bundles Fortune-sheet
  and its dependencies into `dist/`, so their code travels inside our tarball.
  Their MIT and Apache-2.0 terms ask us to carry their copyright notices with it,
  and the tarball held only our own `LICENSE`. `THIRD-PARTY-NOTICES` now lists the
  license text of all 12 bundled packages and is listed in `files`; `LICENSE`
  points to it. The notice also records the one change we make to
  `@fortune-sheet/core`.

## [0.7.23] — 2026-08-27

### Fixed
- **Spreadsheet grid renders again.** 0.7.22 dropped the `@fortune-sheet/react`
  CSS import from `TableRenderer` while bundling Fortune to remove `uuid`, so the
  sheet rendered as raw accessibility text without its grid styling. The import
  is restored; the tsup build resolves it at build time (Fortune is bundled) and
  also merges Fortune's stylesheet into the shipped `styles.css`. `uuid` stays
  fully removed from the dependency tree.

## [0.1.14] — 2026-07-26

### Changed
- **Polished, consistent toolbar buttons.** Every renderer's controls now share one
  button language — a consistent 8px radius, a hairline of depth, a soft hover
  lift, a tactile press, and a visible focus ring; segmented controls (Design/Code,
  device preview) and primary actions (Present) get a subtle accent gloss. Works in
  both light and dark themes.

## [0.1.13] — 2026-07-26

### Added
- **Slide padding (deck).** A "Pad" field on the SlidesRenderer toolbar sets a
  per-slide content padding (percent of the slide) that insets the free canvas —
  applied consistently in the editor, thumbnails, present mode, PDF, and PPTX.
- **Chart PNG export.** A "⤓ PNG" button downloads the chart as a 2× PNG
  (`echarts.getDataURL`), available for both editable and raw-option charts.
- **Table sort & filter.** The spreadsheet toolbar gains a "Sort…" column picker
  (with an asc/desc toggle) and a debounced "Filter…" box that narrows rows by a
  substring match across columns.

### Fixed
- **Shape controls are one bar.** A selected slide shape put its fill-color swatch
  in a separate floating popover from its duplicate/reorder/delete controls; the
  fill swatch now lives in the same control bar, so shape editing reads as one
  cohesive toolbar.

## [0.1.12] — 2026-07-26

### Added — document & chart editing
- **Document formatting toolbar.** Editing a document now shows a toolbar to bold,
  italicize, inline-code, add H1/H2, bullet/numbered lists, quotes, and links —
  wrapping the selection in Markdown — plus a live **word count and read-time**.
- **Chart title.** Charts take an optional title, shown above the plot and set from
  a "Chart title…" field in the toolbar (new `ChartOptions.title`).

## [0.1.11] — 2026-07-26

### Added — web (HTML) authoring usability
- **Full-page starters.** A "Page…" menu drops a complete page (Landing / SaaS /
  Portfolio) composed from the section templates — undoable, so it's safe to try.
- **Page outline.** An "Outline…" menu lists the page's headings and jumps the
  preview to any of them (new `scroll_to` iframe command).
- **Accessibility check.** A "♿ Check" button scans the page for missing alt text,
  unlabeled links/buttons/form fields, a missing `<html lang>`, and a missing
  `<h1>`, and lists what it finds.

## [0.1.10] — 2026-07-26

### Added — web (HTML) authoring usability
- **Bigger component library.** The section-insert menu grows from 3 to 11
  ready-made sections: Hero, Features, Call to action, Nav bar, Pricing, Stats,
  Testimonial, FAQ, Gallery, Contact form, Footer.
- **Lists in the rich-text bar.** The in-place text toolbar adds bullet and
  numbered lists alongside bold / italic / underline / link.
- **Copy HTML** and **Open in new tab** in the Export menu — grab the markup or
  preview the page full-size without downloading a file.

## [0.1.9] — 2026-07-26

### Added — slide (PPT) authoring
- **Slide-native toolbar.** On a fixed-aspect slide the Add palette now offers only
  slide-appropriate blocks (Heading / Text / Image), and the web section-template
  dropdown (hero/features/CTA) is hidden — the toolbar reads as a slide editor, not
  a web-page builder.
- **Slide layouts.** A "Layout…" dropdown inserts 10 slide-native layouts: title,
  section, bullets, two-column, image+text, quote, agenda, big-stat, comparison,
  closing.
- **Slide themes.** A "Theme…" dropdown recolors the slide in one click (Light /
  Paper / Ink / Navy / Forest / Sunset / Brand), via a new `set_slide_style`
  iframe command that styles the `.slide-container` root.
- **Shapes.** A "Shape…" dropdown drops in a rectangle, circle, line, arrow, or pill.
- **Slide fonts.** A "Font…" dropdown sets the slide-wide typeface (Sans / Serif /
  Mono / Rounded / Condensed) on the slide root.
- **Background image.** A "🖼 BG" button embeds an uploaded image as the slide's
  cover-fit background (data URI, self-contained).
- **Text controls on selection.** Align left / center / right and Bold a selected
  text element (a new persisting `style_persist` iframe command).

### Added — SlidesRenderer (native `type: "slides"` deck)
- **Shapes.** A "+ Shape" control drops a rectangle, ellipse, or line onto the
  slide; shapes drag/resize/duplicate/reorder like any element, take a fill color,
  and render in the editor, thumbnails, present mode, PDF, and PPTX (via
  `addShape`). New `SlideElement` fields `shape` and `fill`.
- **Quick layouts.** A "Layout…" dropdown replaces the current slide's elements
  with a structured layout (title / section / bullets / two-column / quote).
- **More themes.** Theme presets expanded to 8 (added Paper, Navy, Forest).
- **Background image.** A "🖼 BG" button sets a cover-fit image as the slide
  background (PPTX skips non-solid backgrounds rather than corrupting the fill).
- **Present mode polish.** Slides fade in as you advance (respecting
  `prefers-reduced-motion`), and speaker notes show below the slide for the
  presenter.

### Fixed — slide export fidelity
- **Accurate HTML/PDF export for slides.** An html-substrate slide previously
  printed onto a default A4-portrait page and got clipped. `htmlSlideToPrintHtml`
  now wraps a fixed-aspect slide with an `@page` rule sized to the slide
  (16:9 → 1280×720, 4:3 → 960×720, zero margin) and pins the `.slide-container`
  to it, so the PDF is one clean full-bleed slide. The HTML download carries the
  same sizing, so it displays and prints correctly.

## [0.1.8] — 2026-07-26

### Added
- **`onUserEdit` write-back hook.** `<Canvas onUserEdit={fn} />` fires `fn(artifact)`
  after the user edits an artifact directly in the canvas — a table cell, a chart
  value, document text, a slide/HTML element — with the reconciled artifact. Every
  direct edit funnels through the store's `applyUserEvent`, so one hook covers all
  renderers; agent-driven updates never fire it. Lets a host sync in-canvas edits
  back to the agent/backend so the next turn sees them. Also exposed on the store
  as `setOnUserEdit` and the `UserEditHandler` type.

### Fixed
- **Table edits now land on the undo stack** and fire `onUserEdit` — `TableRenderer`
  routed cell edits through `applyEvent` (no undo, no write-back) instead of
  `applyUserEvent`.

## [0.1.7] — 2026-07-23

### Fixed
- **Web artifacts now scroll next to the chat.** Slide-derived agent templates
  often ship `body{overflow:hidden}`, which is correct for a fixed 1280×720 slide
  but traps a tall fluid web page inside the iframe with no scrollbar. Non-slide
  (no `meta.ratio`) artifacts now get a last-wins
  `html,body{overflow:auto!important;height:auto!important}` injected into their
  `srcDoc`, so the page scrolls; slides keep their fixed overflow.
  (`HtmlRenderer`)

## [0.1.6] — 2026-07-23

### Fixed
- **Code → Design no longer renders blank.** Toggling to Code unmounts the Design
  stage; `useSlideFit`'s `ResizeObserver` then fired at `clientWidth` 0 and
  computed a negative scale, shrinking the returning iframe to nothing. The fit
  now skips the update when the box is unmeasurable (`w <= 40`), keeping the last
  good scale. (`HtmlRenderer`)

## [0.1.5] — 2026-07-23

Republished via `pnpm publish` so the `publishConfig` dist-exports swap applies
(see 0.1.4). Same fixes as the withdrawn 0.1.4.

### Fixed
- **Artifact cards label by kind, not just renderer type.** `ArtifactCard` now
  derives its icon/label from a producer-supplied `meta.kind`
  (`web` / `table` / `slide` / `document`), falling back to `type`. A host that
  renders slides/tables through the HTML substrate (so `type` stays `"html"`) no
  longer shows every artifact as "Web page".
- **Code → Design keeps its content.** `HtmlRenderer` rebuilds `srcDoc` on return
  to Design view. The self-edit short-circuit was only valid while the same iframe
  stayed mounted; in Code view the iframe unmounts, so the remount was loading a
  stale (or empty) cached `srcDoc` and rendering blank.
- **Panel scrolls vertically.** Added `min-height: 0` to `.cv-body` /
  `.cv-html-wrap` and dropped the forced `min-height: 70vh` on `.cv-html`, so the
  height-bounded stage lets the web iframe scroll.

## [0.1.4] — 2026-07-23 [WITHDRAWN]

> **Do not use.** Published with `npm publish`, which does not apply the
> `publishConfig` `main`/`exports` swap, so the package shipped pointing at
> `./src` (absent from the tarball) and failed to resolve for consumers
> (`Module not found: Can't resolve '@braincrew-lab/langchain-canvas'`).
> Deprecated on npm; superseded by **0.1.5**, which carries the same fixes.

## [0.1.0] — 2026-07-17

Initial published release.

[0.1.14]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.14
[0.1.13]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.13
[0.1.12]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.12
[0.1.11]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.11
[0.1.10]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.10
[0.1.9]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.9
[0.1.8]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.8
[0.1.7]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.7
[0.1.6]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.6
[0.1.5]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.5
[0.1.4]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.4
[0.1.0]: https://github.com/braincrew-lab/langchain-canvas/releases/tag/v0.1.0
