#!/usr/bin/env node
/**
 * Zero-dependency architecture check for the v2 client layout (--root <dir>, --help).
 * rule-1 host-shell must not import/export from src/client/domains/; rule-2 domains must not import
 * @deepseek-ai/dsh-client-ui-primitives (root/subpath, incl. type-only); rule-3 domain slice A must not import
 * slice B != A at store.* or store/**. Checks static import/export ... from and pure-string import('x');
 * comments/strings/templates/regex are tokenized away. Boundaries: require(), template-interpolated import,
 * export * names. Missing side dir = 0 files, exit 0; violations print rel:line [rule-N] "<specifier>" exit 1.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
const PRIM = '@deepseek-ai/dsh-client-ui-primitives'; const EXT = /\.(?:js|jsx|mjs|cjs|ts|tsx|mts|cts)$/;
const RE_AFTER_WORD = /^(?:return|case|throw|else|do|typeof|instanceof|in|of|new|delete|void|yield|await)$/;
const ABORT = new Set(['import', 'export', 'const', 'let', 'var', 'function', 'class', 'return']);
const args = process.argv.slice(2); let rootArg = process.cwd();
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--help' || a === '-h') { console.log('用法：node scripts/check-arch.mjs [--root <dir>]'); process.exit(0); }
  if (a === '--root' && args[i + 1] && !args[i + 1].startsWith('--')) { rootArg = args[++i]; continue; }
  console.error(a === '--root' ? 'check-arch: --root 后面要跟一个目录' : `check-arch: 未知参数 ${JSON.stringify(a)}`); process.exit(1);
}
const ROOT = resolve(rootArg);
if (!existsSync(ROOT) || !statSync(ROOT).isDirectory()) { console.error(`check-arch: 根目录不存在或不是目录：${ROOT}`); process.exit(1); }
const HOST = join(ROOT, 'src', 'client', 'host-shell'); const DOM = join(ROOT, 'src', 'client', 'domains');

/** Lightweight lexer: drop comments/numbers/regex/templates, keep strings, words and punctuation. */
function lex(src) {
  const out = []; let i = 0; let line = 1; const push = (type, value) => out.push({ type, value, line });
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line += 1; i += 1; continue; } if (/\s/.test(c)) { i += 1; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const stop = e < 0 ? src.length : e + 2; line += src.slice(i, stop).split('\n').length - 1; i = stop; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1; let v = ''; while (j < src.length) { const ch = src[j]; if (ch === '\\') { v += src[j + 1] ?? ''; if (src[j + 1] === '\n') line += 1; j += 2; continue; } if (ch === c) { j += 1; break; } if (ch === '\n') line += 1; v += ch; j += 1; }
      push(c === '`' ? 'template' : 'string', v); i = j; continue;
    }
    const prev = out[out.length - 1]; const regexOk = !prev || (prev.type === 'punct' && !')]}'.includes(prev.value)) || (prev.type === 'word' && RE_AFTER_WORD.test(prev.value));
    if (c === '/' && regexOk) { let j = i + 1; let cls = false; for (; j < src.length; j += 1) { const ch = src[j]; if (ch === '\\') { j += 1; continue; } if (ch === '\n') break; if (cls) { if (ch === ']') cls = false; continue; } if (ch === '[') cls = true; else if (ch === '/') { i = j + 1; break; } } if (i === j + 1) continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i + 1; while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j += 1; push('word', src.slice(i, j)); i = j; continue; }
    if (/[0-9]/.test(c)) { let j = i + 1; while (j < src.length && /[0-9A-Za-z_.]/.test(src[j])) j += 1; i = j; continue; }
    push('punct', c); i += 1;
  }
  return out;
}
/** Static import/export and pure-string dynamic import specifiers. */
function specifiers(src) {
  const t = lex(src); const out = [];
  const fromAt = (start) => {
    let d = 0;
    for (let j = start; j < t.length && j < start + 300; j += 1) {
      const x = t[j]; if (x.type === 'punct') { if (x.value === '{') d += 1; else if (x.value === '}') d -= 1; else if (x.value === ';' && d <= 0) return null; }
      if (d === 0) { if (x.type === 'word' && x.value === 'from' && t[j + 1]?.type === 'string') return t[j + 1]; if (j > start && x.type === 'word' && ABORT.has(x.value)) return null; }
    }
    return null;
  };
  for (let i = 0; i < t.length; i += 1) {
    const tok = t[i]; const next = t[i + 1]; if (tok.type !== 'word') continue;
    if (tok.value === 'import') { if (next?.type === 'punct' && next.value === '(') { if (t[i + 2]?.type === 'string' && t[i + 3]?.value === ')') out.push(t[i + 2]); } else if (next?.type === 'string') out.push(next); else if (!(next?.type === 'punct' && next.value === '.')) { const s = fromAt(i + 1); if (s) out.push(s); } }
    else if (tok.value === 'export' && next) { const clause = next.value === '{' || next.value === '*' || (next.value === 'type' && (t[i + 2]?.value === '{' || t[i + 2]?.value === '*')); if (clause) { const s = fromAt(i + 1); if (s) out.push(s); } }
  }
  return out;
}
/** Recursively list matching files (missing directory -> []). */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const p = join(dir, e.name); if (e.isDirectory()) walk(p, out); else if (e.isFile() && EXT.test(e.name)) out.push(p); }
  return out;
}

const inside = (parent, child) => child === parent || child.startsWith(`${parent}${sep}`);
const posix = (p) => p.split(sep).join('/'); const relRoot = (p) => posix(relative(ROOT, p));
const sliceOf = (p) => { const parts = posix(relative(DOM, p)).split('/'); return parts.length > 1 ? parts[0] : null; };
const hostFiles = walk(HOST); const domainFiles = walk(DOM);
const files = [...hostFiles.map((f) => [f, 'host']), ...domainFiles.map((f) => [f, 'domain'])].sort((a, b) => (relRoot(a[0]) < relRoot(b[0]) ? -1 : 1));
const bad = [];
for (const [file, side] of files) {
  const rel = relRoot(file); const sliceA = side === 'domain' ? sliceOf(file) : null; let text;
  try { text = readFileSync(file, 'utf8'); } catch (error) { console.error(`check-arch: 无法读取 ${rel}：${error?.message ?? error}`); process.exit(1); }
  for (const spec of specifiers(text)) {
    const target = spec.value.startsWith('./') || spec.value.startsWith('../') ? resolve(dirname(file), spec.value.replace(/[?#].*$/, '')) : null;
    const hit = (rule) => bad.push(`${rel}:${spec.line} [${rule}] "${spec.value}"`);
    if (side === 'host' && target && inside(DOM, target)) hit('rule-1');
    if (side === 'domain' && (spec.value === PRIM || spec.value.startsWith(`${PRIM}/`))) hit('rule-2');
    if (side === 'domain' && sliceA && target && inside(DOM, target)) { const b = sliceOf(target); if (b && b !== sliceA && /^store(?:\.[^/]*)?(?:\/|$)/.test(posix(relative(join(DOM, b), target)))) hit('rule-3'); }
  }
}
if (bad.length > 0) { for (const line of bad) console.error(line); process.exit(1); }
console.log(`check-arch: OK (${files.length} files scanned: host-shell ${hostFiles.length}, domains ${domainFiles.length})`);
