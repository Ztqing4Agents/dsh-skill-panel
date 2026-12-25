/**
 * Drive a function component through React's hook dispatcher, without a DOM.
 *
 * `renderToStaticMarkup` proves what a state *renders* but cannot fire an event into it,
 * and this repo has no jsdom. React's own dispatcher is the smallest thing that closes the
 * gap: the component under test is the real one, only the reconciler is replaced, so a test
 * can render, call a handler, and re-render against the same slots.
 *
 * The superset the component tests need, in one place:
 *   - `useState` with a controllable slot, `render()` re-runs against it;
 *   - `useRef` with a stable object per slot, so a component can read `ref.current`;
 *   - `useCallback` / `useMemo` without a dependency array: the harness re-renders by
 *     calling the component again, so "same deps" is trivially true and the identity
 *     question those hooks answer cannot change an outcome here;
 *   - `useId` as a per-mount counter, so two renders of the same mount give the same id;
 *   - `useSyncExternalStore` reading `getSnapshot()` once - the harness renders on demand,
 *     so there is nothing to subscribe to;
 *   - `useEffect` as a no-op: effects are the one thing this harness cannot run, which is
 *     why every transition under test here lives in an event handler or a pure function.
 */
import { createRequire } from 'node:module';

/** This process's React, so the dispatcher it installs is the one the component sees. */
const ReactCjs = createRequire(import.meta.url)('react');

/**
 * The handle whose `.current` is React's active hook dispatcher.
 *
 * React 18 keeps a `ReactCurrentDispatcher` holder inside
 * `__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED`; React 19 renames that object to
 * `__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE` and points `H` straight at
 * the dispatcher. One read/write adapter covers both, so callers never branch on the major.
 *
 * @returns {{current: object|null}} a gettable/settable handle on the live dispatcher.
 */
export function dispatcherHolder() {
  const internals = ReactCjs.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
    ?? ReactCjs.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  return internals.ReactCurrentDispatcher ?? {
    get current() { return internals.H; },
    set current(next) { internals.H = next; },
  };
}

/**
 * Mount one function component against a fake hook dispatcher.
 * @param {Function} component - the component to drive.
 * @param {object} initialProps - props of the first render.
 * @returns {{render: (nextProps?: object) => object}} a handle whose `render` re-runs the
 *   component (state written by a handler is visible to the next call).
 */
export function mountHooks(component, initialProps) {
  /** State slots, by call order. */
  const slots = [];
  /** Ref slots, by call order (their own counter: a component may mix the two freely). */
  const refs = [];
  /** React 18 / 19 differ in where the dispatcher lives; the adapter hides that (see above). */
  const holder = dispatcherHolder();
  const previous = holder.current;
  let props = initialProps;
  const render = (nextProps) => {
    if (nextProps !== undefined) props = nextProps;
    let index = 0;
    let refIndex = 0;
    let idIndex = 0;
    holder.current = {
      useEffect: () => {},
      useLayoutEffect: () => {},
      useCallback: (callback) => callback,
      useMemo: (factory) => factory(),
      useId: () => {
        const at = idIndex;
        idIndex += 1;
        return `:skc-test-r${at}:`;
      },
      useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
      useRef(initial) {
        const at = refIndex;
        refIndex += 1;
        if (!(at in refs)) refs[at] = { current: initial };
        return refs[at];
      },
      useState(initial) {
        const at = index;
        index += 1;
        if (!(at in slots)) slots[at] = typeof initial === 'function' ? initial() : initial;
        const set = (next) => {
          slots[at] = typeof next === 'function' ? next(slots[at]) : next;
        };
        return [slots[at], set];
      },
    };
    try {
      return component(props);
    } finally {
      holder.current = previous;
    }
  };
  return { render };
}

/**
 * Mount one function component with effects and cleanup, for behavior that lives in an
 * effect rather than an event handler (scroll restoration, automatic version checks).
 * Effects run after each render when their dependency list changes; callers still call
 * `render()` after an asynchronous store update because this harness has no scheduler.
 * @param {Function} component - the component to drive.
 * @param {object} initialProps - props of the first render.
 * @param {object} [options] - optional harness settings.
 * @param {Map<object, object>} [options.refValues] - DOM stand-ins to assign to JSX ref objects
 *   before effects run (keyed by the ref object found in the rendered tree).
 * @returns {{render: (nextProps?: object) => object, unmount: () => void}} effect-aware handle.
 */
export function mountHooksWithEffects(component, initialProps, options = {}) {
  const slots = [];
  const refs = [];
  /** Ref slots by their JSX ref object, so a caller can bind a DOM stand-in before effects run. */
  const refByObject = new Map();
  const effectSlots = [];
  const holder = dispatcherHolder();
  const previous = holder.current;
  let props = initialProps;
  const render = (nextProps) => {
    if (nextProps !== undefined) props = nextProps;
    let index = 0;
    let refIndex = 0;
    let idIndex = 0;
    let effectIndex = 0;
    const pending = [];
    const queueEffect = (create, deps) => {
      const at = effectIndex;
      effectIndex += 1;
      pending.push({ at, create, deps });
    };
    const dispatcher = {
      useEffect: queueEffect,
      useLayoutEffect: queueEffect,
      useCallback: (callback) => callback,
      useMemo: (factory) => factory(),
      useId: () => {
        const at = idIndex;
        idIndex += 1;
        return `:skc-test-r${at}:`;
      },
      useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
      useRef(initial) {
        const at = refIndex;
        refIndex += 1;
        if (!(at in refs)) refs[at] = { current: initial };
        refByObject.set(refs[at], refs[at]);
        return refs[at];
      },
      useState(initial) {
        const at = index;
        index += 1;
        if (!(at in slots)) slots[at] = typeof initial === 'function' ? initial() : initial;
        const set = (next) => {
          slots[at] = typeof next === 'function' ? next(slots[at]) : next;
        };
        return [slots[at], set];
      },
    };
    let tree;
    try {
      holder.current = dispatcher;
      tree = component(props);
    } finally {
      holder.current = previous;
    }
    // Bind DOM stand-ins to their JSX refs before effects, so a paint effect can read
    // and restore a real scrollTop without a DOM. Only the caller's keys are written.
    if (options.refValues instanceof Map) {
      const walk = (node) => {
        if (node === null || node === undefined || typeof node !== 'object') return;
        if (Array.isArray(node)) { for (const child of node) walk(child); return; }
        if (node.ref !== null && typeof node.ref === 'object' && options.refValues.has(node.ref)) {
          node.ref.current = options.refValues.get(node.ref);
        }
        walk(node.props?.children);
      };
      walk(tree);
    }
    for (const effect of pending) {
      const previousSlot = effectSlots[effect.at];
      const changed = previousSlot === undefined
        || effect.deps === undefined
        || previousSlot.deps === undefined
        || effect.deps.length !== previousSlot.deps.length
        || effect.deps.some((dep, at) => !Object.is(dep, previousSlot.deps[at]));
      if (!changed) continue;
      if (typeof previousSlot?.cleanup === 'function') previousSlot.cleanup();
      effectSlots[effect.at] = {
        deps: effect.deps === undefined ? undefined : [...effect.deps],
        cleanup: effect.create(refByObject),
      };
    }
    return tree;
  };
  const unmount = () => {
    for (const slot of effectSlots) {
      if (typeof slot?.cleanup === 'function') slot.cleanup();
      if (slot !== undefined) slot.cleanup = null;
    }
  };
  return { render, unmount };
}
