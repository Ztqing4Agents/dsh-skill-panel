/**
 * Self-test for `scripts/host-drift.mjs` that stays safe on a host-less CI.
 *
 * Two layers:
 *  - unconditionally: without a host asar the gate must skip with exit 3 and a readable
 *    message (never a crash, never exit 0);
 *  - only when this machine has a host asar that still matches the committed baseline
 *    (otherwise the test skips): the old schemaVersion 1 baseline string form is normalized
 *    to schemaVersion 2 objects before comparing, drift is still reported at sub-key
 *    granularity, and `--update-baseline` migrates a v1 baseline into v2.
 *
 * Every baseline the test writes lives under mkdtemp; the repo baseline is only read.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tempDir } from '../helpers/tree.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'host-drift.mjs');
const BASELINE_PATH = join(ROOT, 'docs', 'reference', 'host-baseline.json');

/** Run host-drift from the repo root with optional env overrides. */
function runDrift(args = [], env = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Escape a literal string for use inside a RegExp. */
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Convert a schemaVersion 2 baseline into the legacy v1 `a | key:b` string form. */
function toV1(baseline) {
  const v1 = structuredClone(baseline);
  v1.schemaVersion = 1;
  const scales = v1.cssScales;
  scales.detailColumns = `${scales.detailColumns.gridTemplateColumns} | gap:${scales.detailColumns.gap} | margin-top:${scales.detailColumns.marginTop}`;
  scales.tabs = `height:${scales.tabs.height} | gap:${scales.tabs.gap}`;
  scales.marketCard = `gap:${scales.marketCard.gap} | margin:${scales.marketCard.margin} | padding:${scales.marketCard.padding}`;
  return v1;
}

test('无宿主 asar 时 host-drift 跳过（exit 3）并给出可读提示', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const missing = join(dir, 'no-such.asar');
    const result = runDrift([], { DSH_APP_ASAR: missing });
    assert.equal(result.code, 3, result.stderr || result.stdout);
    assert.match(result.stderr, /host-drift: 跳过——未找到宿主 asar/);
    assert.ok(result.stderr.includes(missing));
  } finally {
    await cleanup();
  }
});

test('v1 基线归一化、子键粒度漂移与 --update-baseline 迁移（无可用宿主则 skip）', async (t) => {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
  assert.equal(baseline.schemaVersion, 2);

  // Only run the host-dependent half when the installed host still matches the committed
  // baseline: a drifted machine skips instead of producing a false red here.
  const probe = runDrift();
  if (probe.code !== 0 || !/分级：L1/.test(probe.stdout)) {
    t.skip('本机无宿主 asar 或宿主已相对基线漂移，跳过 v1 归一化的实机复核');
    return;
  }

  const { dir, cleanup } = await tempDir();
  try {
    const v1 = toV1(baseline);
    const v1Path = join(dir, 'baseline-v1.json');
    await writeFile(v1Path, JSON.stringify(v1, null, 2));
    const repoTextBefore = await readFile(BASELINE_PATH, 'utf8');

    const normalized = runDrift([], { DSH_HOST_BASELINE: v1Path });
    assert.equal(normalized.code, 0, normalized.stdout + normalized.stderr);
    assert.match(normalized.stdout, /分级：L1/);
    assert.match(normalized.stdout, /变化项：\n  无/);

    // Drift at sub-key granularity: one changed v1 sub-field is reported and exits 1.
    const drifted = structuredClone(v1);
    const gap = baseline.cssScales.detailColumns.gap;
    drifted.cssScales.detailColumns = drifted.cssScales.detailColumns.replace(`gap:${gap}`, 'gap:99px');
    const driftedPath = join(dir, 'baseline-v1-drifted.json');
    await writeFile(driftedPath, JSON.stringify(drifted, null, 2));
    const red = runDrift([], { DSH_HOST_BASELINE: driftedPath });
    assert.equal(red.code, 1, red.stdout + red.stderr);
    assert.match(
      red.stdout + red.stderr,
      new RegExp(`\\[L3\\] 关键 CSS 刻度变化：detailColumns\\.gap "99px" → "${escapeRegExp(gap)}"`),
    );

    // --update-baseline rewrites the v1 file in place as schemaVersion 2 objects.
    await writeFile(v1Path, JSON.stringify(v1, null, 2));
    const migrated = runDrift(['--update-baseline'], { DSH_HOST_BASELINE: v1Path });
    assert.equal(migrated.code, 0, migrated.stdout + migrated.stderr);
    const written = JSON.parse(await readFile(v1Path, 'utf8'));
    assert.equal(written.schemaVersion, 2);
    for (const key of ['detailColumns', 'tabs', 'marketCard']) {
      assert.equal(typeof written.cssScales[key], 'object', `${key} 迁移后应为对象`);
      assert.ok(!Array.isArray(written.cssScales[key]));
    }
    assert.equal(typeof written.cssScales.mobileRule, 'string');
    assert.deepEqual(written, baseline, '迁移结果应与当前 v2 基线等价');

    const repoTextAfter = await readFile(BASELINE_PATH, 'utf8');
    assert.equal(repoTextAfter, repoTextBefore, '测试不应改写仓库基线');
  } finally {
    await cleanup();
  }
});
