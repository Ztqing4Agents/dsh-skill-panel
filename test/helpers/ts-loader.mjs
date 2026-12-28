/**
 * Node 20.6+ ESM loader used by the test runner (`test/helpers/register-ts.mjs`).
 *
 * Runs on the loader thread with only Node 20.6+ APIs:
 *   - maps `@deepseek-ai/dsh-client-ui-primitives/client` to the existing
 *     `test/helpers/primitives-stub.mjs`;
 *   - transforms `.ts` / `.tsx` with the repo's esbuild (`transformSync`, loader ts/tsx,
 *     format esm, target node20, jsx automatic, sourcefile), preserving query/hash by
 *     inspecting `new URL(url).pathname`;
 *   - turns `.css` into `export default <JSON.stringify(file text)>;` (same text as the SSR text loader);
 *   - resolves relative `.js -> .ts/.tsx` and extensionless -> `.ts/.tsx` fallbacks, but
 *     only after `nextResolve` actually failed and a real candidate file exists;
 *   - delegates everything else to `nextResolve` / `nextLoad`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { transformSync } from 'esbuild';

import { doublePrimitiveSelectors, primitiveClassNames } from '../../scripts/client-css.mjs';

const PRIMITIVES_CLIENT = '@deepseek-ai/dsh-client-ui-primitives/client';
const STUB_URL = new URL('./primitives-stub.mjs', import.meta.url).href;
const CLIENT_DIR = fileURLToPath(new URL('../../src/client/', import.meta.url));

/** Primitive class names, scanned once per loader thread. */
let primitiveClasses = null;

/** The primitive class set used by the CSS transform. */
function primitiveClassSet() {
  if (primitiveClasses === null) primitiveClasses = new Set(primitiveClassNames(CLIENT_DIR));
  return primitiveClasses;
}

/** Split a relative specifier into its path part and its `?query#hash` suffix. */
function splitSpecifier(specifier) {
  const cut = specifier.search(/[?#]/);
  return cut < 0 ? { path: specifier, suffix: '' } : { path: specifier.slice(0, cut), suffix: specifier.slice(cut) };
}

/**
 * Candidate `.ts` / `.tsx` paths for a missing relative specifier.
 * @param {string} specifier - relative specifier.
 * @returns {string[]} candidate paths (path part only, with suffix re-appended).
 */
function fallbackCandidates(specifier) {
  const { path: rawPath, suffix } = splitSpecifier(specifier);
  let bases = [];
  if (rawPath.endsWith('.js')) {
    const stem = rawPath.slice(0, -3);
    bases = [`${stem}.ts`, `${stem}.tsx`];
  } else if (extname(rawPath) === '') {
    bases = [`${rawPath}.ts`, `${rawPath}.tsx`];
  }
  return bases.map((candidate) => ({ path: candidate, suffix }));
}

const HOOK_SWAP_SUFFIX = '/lib/market/install-swap.js';

export async function resolve(specifier, context, nextResolve) {
  if (specifier === PRIMITIVES_CLIENT) return { url: STUB_URL, shortCircuit: true };
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    const relative = specifier.startsWith('./') || specifier.startsWith('../');
    if (!relative || typeof context.parentURL !== 'string' || !context.parentURL.startsWith('file:')) throw error;
    const parentDir = fileURLToPath(new URL('.', context.parentURL));
    for (const candidate of fallbackCandidates(specifier)) {
      const absolute = resolvePath(parentDir, candidate.path);
      if (!existsSync(absolute)) continue;
      return { url: `${pathToFileURL(absolute).href}${candidate.suffix}`, shortCircuit: true };
    }
    throw error;
  }
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:')) {
    const parsed = new URL(url);
    const pathname = decodeURIComponent(parsed.pathname);
    if (pathname.endsWith('.ts') || pathname.endsWith('.tsx') || pathname.endsWith('.css') || pathname.endsWith(HOOK_SWAP_SUFFIX)) {
      const clean = new URL(url);
      clean.search = '';
      clean.hash = '';
      const filePath = fileURLToPath(clean);
      if (pathname.endsWith('.css')) {
        const cssText = doublePrimitiveSelectors(readFileSync(filePath, 'utf8'), primitiveClassSet());
        return { format: 'module', source: `export default ${JSON.stringify(cssText)};`, shortCircuit: true };
      }
      const source = readFileSync(filePath, 'utf8');
      if (pathname.endsWith(HOOK_SWAP_SUFFIX)) {
        const { withInstallSwapHooks } = await import(new URL('./install-swap-hook.mjs', import.meta.url).href);
        const hooked = transformSync(withInstallSwapHooks(source), {
          loader: 'js', format: 'esm', target: 'node20', sourcefile: filePath,
        });
        return { format: 'module', source: `globalThis.__SKC_TEST_HOOKS__ ??= {};\n${hooked.code}`, shortCircuit: true };
      }
      const transformed = transformSync(source, {
        loader: pathname.endsWith('.tsx') ? 'tsx' : 'ts',
        format: 'esm',
        target: 'node20',
        jsx: 'automatic',
        sourcefile: filePath,
      });
      return { format: 'module', source: transformed.code, shortCircuit: true };
    }
  }
  return nextLoad(url, context);
}
