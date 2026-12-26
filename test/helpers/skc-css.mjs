/**
 * Reading a stylesheet from a test: specificity doubling, rule blocks, and the set of
 * `skc_` classes handed to a host primitive.
 *
 * Why the reading helpers exist: rules that override a host primitive are written with the
 * class once in source (`.skc_x`) and expanded to `.skc_x.skc_x` (specificity 0,2,0 —
 * docs/contracts/visual.md A.9) by the build and the test CSS loaders. `flattenDoubling`
 * collapses the expanded form first, so every caller expresses the thing it means ("the
 * declarations of .skc_x") instead of relying on the doubled selector's second half.
 *
 * `ruleBlocks` / `specificityOf` / `primitiveClassNames` exist for the K154 guard: a rule
 * that sizes or colours a host primitive's own element must not sit at the host's own
 * specificity — see the header note in test/client/styles.test.mjs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLIENT_CSS_FILES,
  primitiveClassNames as scanPrimitiveClassNames,
} from '../../scripts/client-css.mjs';

/**
 * Collapse `.skc_x.skc_x` (any number of repeats) into `.skc_x`.
 *
 * The doubling only raises specificity; values are identical by contract, so every assertion
 * about declarations can read the flattened text.
 *
 * @param {string} css - stylesheet or source text.
 * @returns {string} the same text with repeated same-class compounds collapsed.
 */
export function flattenDoubling(css) {
  return css.replace(/(\.skc_[A-Za-z0-9_]+)(?:\1)+(?![A-Za-z0-9_-])/g, '$1');
}

/**
 * Split a stylesheet into `{selector, body}` pairs, descending into at-rule blocks
 * (`@media`, `@container`) so the rules inside them are returned too.
 *
 * Comments are stripped first: a brace inside a comment would otherwise move the boundaries.
 *
 * @param {string} css - stylesheet text.
 * @returns {{selector: string, body: string}[]} rules in source order.
 */
export function ruleBlocks(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const walk = (chunk) => {
    let depth = 0;
    let start = 0;
    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const block = chunk.slice(start, i);
          const brace = block.indexOf('{');
          if (brace >= 0) {
            const selector = block.slice(0, brace).trim();
            const body = block.slice(brace + 1);
            if (selector.startsWith('@')) walk(body);
            else out.push({ selector, body });
          }
          start = i + 1;
        }
      }
    }
  };
  walk(text);
  return out;
}

/**
 * Specificity `[ids, classes]` of one selector.
 *
 * Type selectors are ignored on purpose: every candidate here is beaten or not beaten by the
 * class part, and the host's rules are single-class, so `[0, 2]` is the bar.
 *
 * @param {string} selector - one selector (no top-level comma).
 * @returns {[number, number]} `[ids, classes]` where classes counts classes, attributes and
 *   pseudo-classes.
 */
export function specificityOf(selector) {
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const classes = (selector.match(/\.[\w-]+/g) ?? []).length
    + (selector.match(/\[[^\]]*\]/g) ?? []).length
    + (selector.match(/:(?!:)[\w-]+/g) ?? []).length;
  return [ids, classes];
}

/**
 * The simple selectors a rule's every selector-list member ends in, with pseudo parts removed.
 *
 * `body` is what a declaration block is attached to, and only the *last* compound decides
 * whether our class sits on the host's element (`.skc_scope input::after` styles an input
 * inside our class, not our class's own element).
 *
 * @param {string} selectorList - a rule prelude, possibly comma separated.
 * @returns {string[]} one trimmed compound per selector-list member.
 */
export function subjectCompounds(selectorList) {
  return selectorList
    .split(',')
    .map((one) => one.trim().split(/\s+/).at(-1) ?? '')
    .map((compound) => compound.replace(/(::?[A-Za-z-]+(\([^)]*\))?)+$/, ''));
}

/**
 * The `skc_` classes handed to a host primitive anywhere under `src/client`.
 *
 * Delegates to `scripts/client-css.mjs`, the single scanner shared by the build and the
 * test loaders. The old hand-kept walk over top-level `.jsx` files is gone.
 *
 * @param {string} dir - directory to scan (normally `src/client`).
 * @returns {string[]} sorted class names, `skc_` prefix included.
 */
export function primitiveClassNames(dir) {
  return scanPrimitiveClassNames(dir);
}

/**
 * The assembled stylesheet as the three source files are written (tokens -> layout ->
 * feature, no build-time doubling).
 * @param {string} root - package root.
 * @returns {string} the joined CSS text.
 */
export function readClientCss(root) {
  return CLIENT_CSS_FILES
    .map((parts) => readFileSync(join(root, 'src', 'client', ...parts), 'utf8'))
    .join('\n');
}

/**
 * Index just past a quoted string starting at `index`.
 * @param {string} text - selector text.
 * @param {number} index - opening quote.
 * @returns {number} position just past the closing quote.
 */
function skipQuoted(text, index) {
  const quote = text[index];
  let i = index + 1;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === quote) return i + 1;
    i += 1;
  }
  return i;
}

/**
 * Whether `token` occurs again at `index` as a whole class token (not as the prefix of a
 * longer class such as `.skc_addMenuItem`).
 * @param {string} text - selector text.
 * @param {number} index - candidate start.
 * @param {string} token - the full `.skc_x` token.
 * @returns {boolean} true when the same complete class starts here.
 */
function sameClassTokenAt(text, index, token) {
  if (!text.startsWith(token, index)) return false;
  const next = text[index + token.length];
  return next === undefined || !/[A-Za-z0-9_-]/.test(next);
}

/**
 * Every occurrence of a primitive class token in a selector prelude that is not immediately
 * doubled (`.skc_x.skc_x`). Used by K154 to prove the built stylesheet doubles every
 * primitive selector; brackets, parentheses and strings are ignored.
 * @param {string} css - stylesheet text.
 * @param {Set<string>|string[]} primitiveSet - primitive class names (with `skc_`).
 * @returns {string[]} one violation string per un-doubled occurrence.
 */
export function primitiveSelectorDoublingViolations(css, primitiveSet) {
  const set = primitiveSet instanceof Set ? primitiveSet : new Set(primitiveSet ?? []);
  const violations = [];
  for (const rule of ruleBlocks(css)) {
    for (const part of rule.selector.split(',')) {
      let i = 0;
      let paren = 0;
      let bracket = 0;
      while (i < part.length) {
        const ch = part[i];
        if (ch === '"' || ch === "'") {
          i = skipQuoted(part, i);
          continue;
        }
        if (ch === '(') {
          paren += 1;
          i += 1;
          continue;
        }
        if (ch === ')') {
          paren = Math.max(0, paren - 1);
          i += 1;
          continue;
        }
        if (ch === '[') {
          bracket += 1;
          i += 1;
          continue;
        }
        if (ch === ']') {
          bracket = Math.max(0, bracket - 1);
          i += 1;
          continue;
        }
        if (ch === '.' && paren === 0 && bracket === 0) {
          const match = /^\.(skc_[A-Za-z0-9_]+)/.exec(part.slice(i));
          const name = match?.[1];
          if (match !== null && name !== undefined && set.has(name)) {
            const base = match[0];
            let j = i + base.length;
            while (sameClassTokenAt(part, j, base)) j += base.length;
            if (j === i + base.length) violations.push(`${part.trim()} (${name})`);
            i = j;
            continue;
          }
        }
        i += 1;
      }
    }
  }
  return violations;
}
