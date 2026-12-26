/**
 * Shared client hooks: narrow store subscription and the menu scroll guard.
 *
 * Kept in one module so the page and the market toolbar use the same implementation;
 * no JSX and no DOM at import time, so node can import it directly.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { PAGE_FRAME_MEDIA_QUERY } from '../host-shell/breakpoints.ts';

/** The host Menu's focus hand-back scrolls the body ~12ms after close; guard for 150ms. */
const MENU_SCROLL_GUARD_MS = 150;

/**
 * Shallow equality for flat selector results.
 * @param {unknown} a - cached value.
 * @param {unknown} b - next value.
 * @returns {boolean} true when both are the same value or flat objects with equal own keys.
 */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!Object.is(left[key], right[key])) return false;
  }
  return true;
}

/**
 * Subscribe to one derived slice of the store.
 *
 * The cache keeps both the state reference and the selector reference, so a new selector
 * function under the same state is recomputed instead of reading an old value. When the
 * state changed but the selected value is equal, the previous value reference is reused -
 * React's Object.is check then skips the re-render.
 * @param {object} store - the page store (`getSnapshot` / `subscribe`).
 * @param {Function} selector - derives a value from the state.
 * @param {Function} [isEqual] - equality of two selected values; shallow by default.
 * @returns {unknown} the selected value.
 */
export function useStoreSelector<S, T>(
  store: { getSnapshot: () => S; subscribe: (listener: () => void) => () => void },
  selector: (state: S) => T,
  isEqual: (a: T, b: T) => boolean = shallowEqual,
): T {
  const cache = useRef<{ state: S; value: T; selector: (state: S) => T } | null>(null);
  const getSnapshot = useCallback(() => {
    const state = store.getSnapshot();
    const cached = cache.current;
    if (cached !== null && cached.state === state && cached.selector === selector) return cached.value;
    const next = selector(state);
    if (cached !== null && cached.selector === selector && isEqual(cached.value, next)) {
      cache.current = { state, value: cached.value, selector };
      return cached.value;
    }
    cache.current = { state, value: next, selector };
    return next;
  }, [store, selector, isEqual]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/**
 * Compensate the scroll offset the host Menu steals back when it closes (P-3).
 *
 * `remember` captures the body offset while the menu opens; after `open` turns false the
 * guard listens for 150ms and puts the offset back only when the body was pulled to 0.
 * `cancel` drops the remembered offset for callers that intentionally change the view.
 * @param {boolean} open - whether the guarded menu is open.
 * @param {() => {scrollTop: number, addEventListener: Function, removeEventListener: Function}|null} getBody
 *   - stable callback returning the scroll container, or null outside a browser.
 * @returns {{remember: Function, cancel: Function}} the guard's two controls.
 */
/** The scroll container the menu guard listens to. */
export interface ScrollBody {
  scrollTop: number;
  addEventListener: (type: 'scroll', listener: () => void) => void;
  removeEventListener: (type: 'scroll', listener: () => void) => void;
}

export function useMenuScrollGuard(
  open: boolean,
  getBody: () => ScrollBody | null,
): { remember: () => void; cancel: () => void } {
  const top = useRef(0);
  useEffect(() => {
    if (open) return undefined;
    const body = getBody();
    if (body === null || top.current === 0) return undefined;
    const saved = top.current;
    top.current = 0;
    const undo = () => {
      if (body.scrollTop === 0) body.scrollTop = saved;
    };
    body.addEventListener('scroll', undo);
    const stop = setTimeout(() => body.removeEventListener('scroll', undo), MENU_SCROLL_GUARD_MS);
    return () => {
      body.removeEventListener('scroll', undo);
      clearTimeout(stop);
    };
  }, [open, getBody]);
  const remember = useCallback(() => {
    const body = getBody();
    top.current = body === null ? 0 : body.scrollTop;
  }, [getBody]);
  const cancel = useCallback(() => {
    top.current = 0;
  }, []);
  return { remember, cancel };
}

/**
 * Whether the viewport is in the compact (single-column) layout: max-width 767px.
 * SSR and node renders default to the desktop two-column workspace.
 * @returns {boolean} true below 768px.
 */
export function useCompactViewport() {
  const query = PAGE_FRAME_MEDIA_QUERY;
  const read = () => {
    try {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(query).matches
        : false;
    } catch {
      return false;
    }
  };
  const [compact, setCompact] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    let media;
    try {
      media = window.matchMedia(query);
    } catch {
      return undefined;
    }
    const update = () => setCompact(media.matches === true);
    update();
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    }
    if (typeof media.addListener === 'function') {
      media.addListener(update);
      return () => media.removeListener(update);
    }
    return undefined;
  }, []);
  return compact;
}
