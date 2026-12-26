/**
 * Shared client CSS helpers (pure ESM, zero dependencies, Node 20+).
 *
 * Three consumers read the same truth:
 *   - `scripts/build-client.mjs` applies `doublePrimitiveSelectors` while bundling
 *     `client.js`;
 *   - `test/helpers/ts-loader.mjs` and `test/helpers/ssr.mjs` apply the same transform
 *     when a test imports a `.css` file;
 *   - `test/helpers/skc-css.mjs` delegates `primitiveClassNames` here and reads the
 *     assembled stylesheet with `readClientCss`.
 *
 * The transform is deliberately textual and conservative: only a selector prelude's
 * own `.skc_x` class tokens (outside strings, attribute selectors and pseudo-class
 * parentheses) are doubled, so `@keyframes` bodies, declarations and `:not()`/`:has()`
 * arguments are never rewritten.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';

/** The only specifier that may reach the host primitive package. */
export const HOST_PRIMITIVES_SPECIFIER = '@deepseek-ai/dsh-client-ui-primitives/client';

/** The three real stylesheets, in assembly order. */
export const CLIENT_CSS_FILES = [
  ['host-shell', 'tokens.css'],
  ['host-shell', 'layout.css'],
  ['shared', 'feature.css'],
];

/**
 * Remove block and line comments from JavaScript/TypeScript text, keeping strings and
 * template literals intact.
 * @param {string} text - source text.
 * @returns {string} text without comments.
 */
function stripComments(text) {
  const out = text.split('');
  let i = 0;
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipStringLiteral(text, i);
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/**
 * Index just past one string or template literal starting at `index`.
 * @param {string} text - source text.
 * @param {number} index - opening quote position.
 * @returns {number} position just after the closing quote.
 */
function skipStringLiteral(text, index) {
  const quote = text[index];
  let j = index + 1;
  while (j < text.length) {
    const c = text[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (quote === '`' && c === '$' && text[j + 1] === '{') {
      j = skipBracedExpression(text, j + 1);
      continue;
    }
    if (c === quote) return j + 1;
    j += 1;
  }
  return j;
}

/**
 * Index just past the `}` matching the `{` at `openIndex`, skipping comments and
 * nested strings/templates.
 * @param {string} text - source text.
 * @param {number} openIndex - index of the opening `{`.
 * @returns {number} position just after the matching `}`.
 */
function skipBracedExpression(text, openIndex) {
  let depth = 0;
  let j = openIndex;
  while (j < text.length) {
    const c = text[j];
    if (c === '/' && text[j + 1] === '/') {
      const end = text.indexOf('\n', j);
      j = end < 0 ? text.length : end;
      continue;
    }
    if (c === '/' && text[j + 1] === '*') {
      const end = text.indexOf('*/', j + 2);
      j = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      j = skipStringLiteral(text, j);
      continue;
    }
    if (c === '{') {
      depth += 1;
      j += 1;
      continue;
    }
    if (c === '}') {
      depth -= 1;
      j += 1;
      if (depth === 0) return j;
      continue;
    }
    j += 1;
  }
  return j;
}

/**
 * The names re-exported by `src/client/host-shell/primitives.ts` from the host package.
 * @param {string} clientDir - `src/client` directory.
 * @returns {string[]} exported names in source order.
 */
export function readPrimitiveNames(clientDir) {
  const file = join(clientDir, 'host-shell', 'primitives.ts');
  const text = stripComments(readFileSync(file, 'utf8'));
  const pattern = new RegExp(
    `export\\s*\\{([\\s\\S]*?)\\}\\s*from\\s*['"]${HOST_PRIMITIVES_SPECIFIER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`,
    'g',
  );
  const matches = [...text.matchAll(pattern)];
  if (matches.length === 0) {
    throw new Error(`client-css: no re-export from ${HOST_PRIMITIVES_SPECIFIER} found in ${file}`);
  }
  const names = [];
  for (const match of matches) {
    for (const part of match[1].split(',')) {
      const piece = part.trim();
      if (piece === '' || /^type\s/.test(piece)) continue;
      const exported = piece.split(/\s+as\s+/).pop()?.trim() ?? '';
      if (exported !== '') names.push(exported);
    }
  }
  if (names.length === 0) throw new Error(`client-css: ${file} re-exports no primitive names`);
  return names;
}

/**
 * Mask comments, string literals and template literals with spaces so a tag search
 * cannot match inside them. Newlines are preserved.
 * @param {string} text - source text.
 * @returns {string} masked text of the same length.
 */
function maskNonCode(text) {
  const out = text.split('');
  let i = 0;
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const stop = skipStringLiteral(text, i);
      blank(i, stop);
      i = stop;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/**
 * Parse one import/export specifier list into `local -> host name` entries.
 * @param {string} list - the text between `{` and `}`.
 * @param {Set<string>} whitelist - host names allowed.
 * @param {(local: string, host: string) => void} add - receiver.
 * @returns {void}
 */
function collectNamed(list, whitelist, add) {
  for (const part of list.split(',')) {
    const piece = part.trim();
    if (piece === '' || /^type\s/.test(piece)) continue;
    const [hostPart, localPart] = piece.split(/\s+as\s+/);
    const host = (hostPart ?? '').trim();
    const local = (localPart ?? hostPart ?? '').trim();
    if (host === '' || local === '') continue;
    if (!/^[A-Za-z_$][\w$]*$/.test(local)) continue;
    if (!whitelist.has(host)) continue;
    add(local, host);
  }
}

/**
 * The `skc_` classes handed to a host primitive anywhere under `src/client`.
 *
 * Files are scanned recursively (`.js/.jsx/.ts/.tsx`, skipping `.d.ts`, dot directories
 * and `node_modules`). A tag is recognised when its name was imported from the host
 * package or from `host-shell/primitives` (named, aliased or namespace import), and its
 * own tag-level `className` / `listClassName` (literal or `cn(...)` string) is read.
 *
 * @param {string} clientDir - `src/client` directory.
 * @returns {string[]} sorted class names, `skc_` prefix included.
 */
export function primitiveClassNames(clientDir) {
  const root = resolvePath(clientDir);
  const whitelist = new Set(readPrimitiveNames(root));
  const primitivesBase = resolvePath(root, 'host-shell', 'primitives');
  const allowedRelative = new Set([primitivesBase, `${primitivesBase}.ts`, `${primitivesBase}.tsx`, `${primitivesBase}.js`]);
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.') || entry === 'node_modules') continue;
      const full = join(dir, entry);
      let info;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (info.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(?:js|jsx|ts|tsx)$/.test(entry) || entry.endsWith('.d.ts')) continue;
      files.push(full);
    }
  };
  walk(root);
  files.sort();

  const found = new Set();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const code = stripComments(text);
    /** @type {Map<string, string>} local name -> host name */
    const named = new Map();
    /** @type {Map<string, Set<string>>} namespace local -> allowed member names */
    const namespaces = new Map();
    const accepts = (source) => {
      if (source === HOST_PRIMITIVES_SPECIFIER) return true;
      if (!source.startsWith('.')) return false;
      const resolved = resolvePath(dirname(file), source.replace(/[?#].*$/, ''));
      return allowedRelative.has(resolved);
    };
    const recordClause = (clause, source) => {
      if (!accepts(source)) return;
      const trimmed = clause.trim();
      const ns = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      if (ns !== null && ns[1] !== undefined) {
        namespaces.set(ns[1], whitelist);
        return;
      }
      const brace = /\{([\s\S]*)\}/.exec(trimmed);
      if (brace === null || brace[1] === undefined) return;
      collectNamed(brace[1], whitelist, (local, host) => named.set(local, host));
    };
    for (const match of code.matchAll(/\bimport\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
      if (match[1] !== undefined) continue;
      recordClause(match[2] ?? '', match[3] ?? '');
    }
    for (const match of code.matchAll(/\bexport\s+(type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g)) {
      if (match[1] !== undefined) continue;
      recordClause(`{${match[2] ?? ''}}`, match[3] ?? '');
    }
    if (named.size === 0 && namespaces.size === 0) continue;

    const masked = maskNonCode(text);
    const alternatives = [
      ...[...named.keys()].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      ...[...namespaces.keys()].map((name) => `${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[A-Za-z_$][\\w$]*`),
    ];
    if (alternatives.length === 0) continue;
    const tagPattern = new RegExp(`<(${alternatives.join('|')})(?=[\\s/>])`, 'g');
    for (const match of masked.matchAll(tagPattern)) {
      const tagName = match[1] ?? '';
      const start = match.index ?? 0;
      const nameStart = start + 1;
      let hostName = named.get(tagName) ?? null;
      if (hostName === null) {
        const dot = tagName.indexOf('.');
        if (dot > 0) {
          const member = tagName.slice(dot + 1);
          if (namespaces.get(tagName.slice(0, dot))?.has(member) === true) hostName = member;
        }
      }
      if (hostName === null) continue;
      const end = findTagEnd(text, nameStart + tagName.length);
      if (end < 0) continue;
      for (const raw of readOwnClassAttributes(text, nameStart + tagName.length, end)) {
        for (const token of raw.split(/\s+/)) {
          if (token === '') continue;
          if (/^[A-Za-z][\w-]*$/.test(token)) found.add(`skc_${token}`);
          else if (/^skc_[A-Za-z0-9_]+$/.test(token)) found.add(token);
        }
      }
    }
  }
  return [...found].sort();
}

/**
 * Index of the `>` that closes the opening tag, tracking comments, strings, template
 * literals and brace depth.
 * @param {string} text - source text.
 * @param {number} from - index just after the tag name.
 * @returns {number} index of the closing `>` or -1.
 */
function findTagEnd(text, from) {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipStringLiteral(text, i);
      continue;
    }
    if (ch === '{') {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      i += 1;
      continue;
    }
    if (ch === '>' && depth === 0) return i;
    i += 1;
  }
  return -1;
}

/**
 * Extract the string-literal tokens of one attribute value expression.
 * @param {string} expression - text inside `{...}`.
 * @returns {string[]} the literal values.
 */
function literalsOfExpression(expression) {
  const values = [];
  let i = 0;
  while (i < expression.length) {
    const ch = expression[i];
    if (ch === '/' && expression[i + 1] === '/') {
      const end = expression.indexOf('\n', i);
      i = end < 0 ? expression.length : end;
      continue;
    }
    if (ch === '/' && expression[i + 1] === '*') {
      const end = expression.indexOf('*/', i + 2);
      i = end < 0 ? expression.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const stop = skipStringLiteral(expression, i);
      const body = expression.slice(i + 1, stop - 1);
      if (ch === '`' && body.includes('${')) {
        i = stop;
        continue;
      }
      values.push(body);
      i = stop;
      continue;
    }
    i += 1;
  }
  return values;
}

/**
 * Read the tag-level `className` and `listClassName` values of one opening tag.
 * @param {string} text - source text.
 * @param {number} from - index just after the tag name.
 * @param {number} to - index of the closing `>`.
 * @returns {string[]} whitespace-separated candidate class tokens.
 */
function readOwnClassAttributes(text, from, to) {
  const tokens = [];
  let depth = 0;
  let i = from;
  while (i < to) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? to : Math.min(end, to);
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? to : Math.min(end + 2, to);
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i = Math.min(skipStringLiteral(text, i), to);
      continue;
    }
    if (ch === '{') {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth !== 0) {
      i += 1;
      continue;
    }
    const attribute = text.startsWith('listClassName=', i)
      ? 'listClassName='
      : (text.startsWith('className=', i) ? 'className=' : null);
    if (attribute === null) {
      i += 1;
      continue;
    }
    const before = i === 0 ? '' : text[i - 1];
    if (before !== '' && /[\w$]/.test(before)) {
      i += attribute.length;
      continue;
    }
    let valueAt = i + attribute.length;
    while (valueAt < to && /\s/.test(text[valueAt] ?? '')) valueAt += 1;
    const first = text[valueAt];
    if (first === '"' || first === "'") {
      const stop = skipStringLiteral(text, valueAt);
      tokens.push(text.slice(valueAt + 1, stop - 1));
      i = stop;
      continue;
    }
    if (first === '{') {
      const stop = skipBracedExpression(text, valueAt);
      const inner = text.slice(valueAt + 1, stop - 1);
      for (const literal of literalsOfExpression(inner)) tokens.push(literal);
      i = Math.min(stop, to);
      continue;
    }
    i = valueAt;
  }
  return tokens;
}

/** At-rules whose bodies are never selector preludes. */
const RAW_AT_RULES = new Set([
  'keyframes',
  '-webkit-keyframes',
  '-moz-keyframes',
  '-o-keyframes',
  'font-face',
  'page',
  'property',
  'counter-style',
  'font-feature-values',
]);

/**
 * Whether `token` occurs again at `index` as a whole class token (not as the prefix of a
 * longer class such as `.skc_addMenuItem`).
 * @param {string} text - selector prelude.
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
 * Double `.skc_x` class tokens inside one selector prelude when `x` is a primitive
 * class, leaving strings, attribute selectors, pseudo-class parentheses, comments and
 * already-doubled runs untouched.
 * @param {string} prelude - selector-list text.
 * @param {Set<string>} primitiveClassSet - primitive class names (with `skc_`).
 * @returns {string} the transformed prelude.
 */
function transformPrelude(prelude, primitiveClassSet) {
  let out = '';
  let i = 0;
  let paren = 0;
  let bracket = 0;
  while (i < prelude.length) {
    const ch = prelude[i];
    if (ch === '/' && prelude[i + 1] === '*') {
      const end = prelude.indexOf('*/', i + 2);
      const stop = end < 0 ? prelude.length : end + 2;
      out += prelude.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const stop = skipStringLiteral(prelude, i);
      out += prelude.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '(') {
      paren += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ')') {
      paren = Math.max(0, paren - 1);
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '[') {
      bracket += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ']') {
      bracket = Math.max(0, bracket - 1);
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '.' && paren === 0 && bracket === 0 && prelude.startsWith('.skc_', i)) {
      const match = /^\.(skc_[A-Za-z0-9_]+)/.exec(prelude.slice(i));
      const name = match?.[1];
      if (match !== null && name !== undefined && primitiveClassSet.has(name)) {
        const base = match[0];
        let j = i + base.length;
        let repeats = 1;
        while (sameClassTokenAt(prelude, j, base)) {
          repeats += 1;
          j += base.length;
        }
        out += repeats === 1 ? base + base : base.repeat(repeats);
        i = j;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Index just past the `}` matching the `{` at `openIndex` in CSS text, respecting
 * comments and strings.
 * @param {string} text - CSS text.
 * @param {number} openIndex - index of `{`.
 * @param {number} end - scan limit.
 * @returns {number} index just past the matching `}`.
 */
function findMatchingBrace(text, openIndex, end) {
  let depth = 0;
  let i = openIndex;
  while (i < end) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? end : close + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = skipStringLiteral(text, i);
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return end;
}

/**
 * Walk CSS text, doubling primitive class tokens in selector preludes.
 * @param {string} text - CSS text.
 * @param {number} start - start offset.
 * @param {number} end - end offset.
 * @param {Set<string>} primitiveClassSet - primitive class names.
 * @param {boolean} selectors - whether this level contains selector preludes.
 * @returns {string} transformed slice.
 */
function walkCss(text, start, end, primitiveClassSet, selectors) {
  let out = '';
  let i = start;
  let preludeStart = start;
  while (i < end) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? end : Math.min(close + 2, end);
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = Math.min(skipStringLiteral(text, i), end);
      continue;
    }
    if (ch === '{') {
      const prelude = text.slice(preludeStart, i);
      const trimmed = prelude.trim();
      if (trimmed.startsWith('@')) {
        const name = /^@([-\w]+)/.exec(trimmed)?.[1]?.toLowerCase() ?? '';
        const close = findMatchingBrace(text, i, end);
        if (RAW_AT_RULES.has(name)) {
          out += prelude + text.slice(i, close);
        } else {
          out += prelude + '{' + walkCss(text, i + 1, close - 1, primitiveClassSet, true) + '}';
        }
        i = close;
        preludeStart = i;
        continue;
      }
      const close = findMatchingBrace(text, i, end);
      const selector = selectors ? transformPrelude(prelude, primitiveClassSet) : prelude;
      out += selector + text.slice(i, close);
      i = close;
      preludeStart = i;
      continue;
    }
    if (ch === ';') {
      out += text.slice(preludeStart, i + 1);
      i += 1;
      preludeStart = i;
      continue;
    }
    i += 1;
  }
  out += text.slice(preludeStart, end);
  return out;
}

/**
 * Double every primitive class token in every selector prelude of a stylesheet.
 * Idempotent: `.skc_x.skc_x` stays `.skc_x.skc_x`; already-doubled runs are skipped.
 * @param {string} css - stylesheet text.
 * @param {Set<string>|string[]} primitiveClassSet - primitive class names (with `skc_`).
 * @returns {string} transformed stylesheet.
 */
export function doublePrimitiveSelectors(css, primitiveClassSet) {
  const set = primitiveClassSet instanceof Set ? primitiveClassSet : new Set(primitiveClassSet ?? []);
  if (set.size === 0) return css;
  return walkCss(css, 0, css.length, set, true);
}
