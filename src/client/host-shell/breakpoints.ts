/**
 * The two layout breakpoints of the client half.
 *
 * `PAGE_FRAME_MAX_WIDTH` is the compact page threshold: the CSS media query keeps the
 * literal `767px` (the stylesheet cannot import a TS constant), and this module is the
 * one JS/TS source for the same number. `DETAIL_FOLD_MAX_WIDTH` folds the detail rail
 * into a second tab; it is measured by ResizeObserver and never appears in CSS.
 */

/** Widest viewport that still uses the single-column page frame. */
export const PAGE_FRAME_MAX_WIDTH = 767;

/** The media query `hooks.js` passes to `matchMedia`. */
export const PAGE_FRAME_MEDIA_QUERY = `(max-width: ${PAGE_FRAME_MAX_WIDTH}px)`;

/** Narrowest detail column width that still shows the rail beside the main column. */
export const DETAIL_FOLD_MAX_WIDTH = 740;
