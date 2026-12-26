/**
 * `updateFailText` — the host's update-failure composition.
 *
 * Contract: docs/contracts/market-install.md §7.11 的失败结局、docs/contracts/installed-detail.md
 * 的「更新（11 个）」键组；源头是宿主 `versions.tsx` 的 `outcomeOf`（`updateRemoveFailed` +
 * `updateKeptDetail` 两段），2026-12-15 按 MIT 条款抄入。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { updateFailText } from '../../src/client/domains/market/model.ts';
import { readDictionary, translator } from '../helpers/ssr.mjs';

test('K178 更新失败：旧目录搬不走时是宿主的「无法移除 + 仍在使用」两段', async () => {
  const t = translator(await readDictionary('zh'));
  const text = updateFailText('E_INSTALL_IO', t, { from: '1.2.4', version: '1.2.4', to: '2.0.0', reason: 'x' });
  assert.equal(text, `${t('detail.updateRemoveFailed', { version: '1.2.4' })} ${t('detail.updateKeptDetail', { from: '1.2.4' })}`,
    '两段拼接，中间一个空格');
  assert.match(text, /无法移除 1\.2\.4/, '第一段说清哪一步失败');
  assert.match(text, /仍在使用/, '第二段说清旧版本没丢');
});

test('K178 其它码仍是一把键的一句话（不误伤安装语境）', async () => {
  const t = translator(await readDictionary('zh'));
  assert.equal(updateFailText('E_UPDATE_RESTORED', t, { version: '1.2.4' }), t('detail.updateRolledBack', { version: '1.2.4' }));
  assert.equal(updateFailText('E_UPDATE_LOST', t, {}), t('detail.updateLost'));
  assert.equal(updateFailText('E_UPDATE_UNCONFIRMED', t, {}), t('detail.updateUnknown'));
  assert.equal(updateFailText('E_UNKNOWN', t, {}), t('error.E_UNKNOWN'), '未知码回落通用句');
});
