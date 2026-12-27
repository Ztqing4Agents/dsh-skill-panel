# 调用流程：读侧与写侧

> 类型：契约
> 读者：要跟一次读/写完整调用顺序、副作用与失败跳转的人
> 真源：`lib/routes.js`、`lib/routes/{wrapper,context,skills,market,local}.js`、`lib/scan.js`、`lib/market/install*.js`、`lib/local/index.js`、`src/client/app/runtime.ts`、`src/client/app/coordinator.ts`
> 更新触发：改读/写侧调用顺序、缓存与初始化时机或失败处理路径时同步改本文件
> 规模上限：300

## 范围

读侧与写侧的步骤顺序、谁调谁、副作用与失败跳转。入参白名单、错误码与阶段细节不在此复抄，按 [routes.md](routes.md)、[market.md](market.md)、[data-model.md](data-model.md) 与 [client.md](client.md) 的对应标题查阅。

## 读侧流程

### 打开与刷新

1. 用户点侧栏「技能」→ `selectPanel('dsh-skill-panel')` → `renderSlot('main')` 挂载 `SkillsPage`。
2. `PageStore.actions.loading()` 上屏骨架 → `SkillCenterApi.list()` 发 `GET api/dsh-skill-panel/list`。
3. `guard()` 先做 loopback 围栏（不过即 `403 E_FORBIDDEN`），再进 `createSkillsRoutes`。
4. 路由并行收集三份事实：`scanUserSkills`（自扫描，含 `symlink`/`realPath`/frontmatter）、`readLedger`（四台账只读，损坏降级留 diagnostics）、`snapshotRegistry(ctx.skills, cwd)`（附 rank）。
5. `mergeCatalog` 先按 name 取 rank 最小者，再 `classifySkill` 判级、`buildGroups` 分三区；返回 `200 {code:'OK', data:ListPayload}`。
6. 成功 `actions.ready(payload)` 渲染三分区 + 计数 + 页脚；首次失败且无缓存 `actions.failed(err)` 原位错误态 + 重试；刷新失败但已有缓存 `actions.refreshFailed(err)` 保留 payload + 刷新失败 toast。
7. 手动刷新是原子轮次：列表重读 → 逐版检查 → 400ms 下限，进行中再点 early return；进度只由该轮写。

### 开关

1. 用户点开关 → `onToggle(row, !row.enabled)` → `actions.pending(identityKey)`（不做乐观 UI，开关 disabled + `StateDot ongoing`）。
2. `POST api/dsh-skill-panel/toggle` → `guard()` loopback + `mutating` Origin 校验 → `withWriteLock('local:<name>')`（锁忙 `429 E_INSTALL_BUSY`）。
3. 锁内重新扫描（磁盘是唯一真源）：行不存在 `404 E_NOT_FOUND` → 软链 `409 E_SYMLINK_READONLY` → `row.path !== path` `409 E_STALE_PATH` → `isWithin` 不通过 `409 E_NOT_WRITABLE`。
4. 身份通过：`setDisableModelInvocation` 算 `next` → `writeDisableFlag` 指纹（size/mtimeMs/ino/dev）→ 临时文件 `wx` + `fsync` + `rename` → 回读逐字节校验；校验失败回滚原字节报 `500 E_VERIFY_FAILED`。
5. 成功 `actions.commit` 写 `payload.enabled`；失败 `actions.fail` 开关回弹 + 行内 `.skc_reason`。
6. 内置行走 `POST provider-toggle`：固定写锁 `__provider_toggles__` → 重扫断言仍是 `builtin`/`provider-store` → 写 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`，不碰任何技能文件。软链行前端根本不发请求，服务端拒绝是双保险。

### Host 初始化

`index.js` 的 `apply(ctx)` 用 `WeakSet<ctx>` 守重入；装配 `ctx.webServer.register` 全部 15 条 exact 路由（返回 disposer），注入 `slots`/`locale`/`uiWorkspace` 与 `ctx.effect` 释放；`makeRoutes` 按 `skills → market → local` 顺序装配并共享同一路由上下文。`ClientPlugin.apply` 依次注册字典、注入样式、挂侧栏行 / 主区 / overlay；`createAppRuntime()` 每 apply 建一套 store，`dispose()` 收尾。

### 市场浏览与跨源搜索

1. `market/bootstrap?source=<scope>` 取分类表与该 scope 的计数（10 分钟缓存，只算被问那一档）。
2. `market/list` 按 scope/keyword/category/sort/cursor 走 `parseQuery` 白名单 → `market/list` 适配器 → `lib/market/upstream.js` 唯一出口 → `normalize.js` 兜底 → 返回 `SourcePage`。
3. 列表自带 `iconUrl` 直接渲染；已安装行由 `syncIcons` 收进下一批 `POST market/icons`，按 `source` 分组并行、按 items 原序出 `{icons, names}`。
4. `market/detail` 按 `detail` 端点 + `/files` + `/file?path=SKILL.md` 读概览与清单（短稿优先、回落译本/原文/summary）；`market/versions` 不缓存、解析后按 `local:<name>` 锁只填空 `publisherId`。
5. 任何筛选变化清游标与 items；`updated` 排序页内 `sortByUpdatedDesc` 只把 `null` 时间挪页尾，不跨页归并。

## 写侧流程

### 市场安装

1. 用户点「安装」→ 确认弹窗 → `POST market/install`（body 只有 `{source, owner, slug, version}`）。
2. `guard()` + 参数白名单 + `source` 在注册表 → `install()` 持市场身份锁 `source:owner:slug`（全局满 2 立即 `429 E_INSTALL_BUSY`）。
3. `plan()` 定版本与清单 → `fetchFile` 只下 `SKILL.md` 比 `size`/`sha256` → `parseFrontmatter.name` 过 `isSkillName` → I6 冲突检查 → `.skc-install-*` 临时目录。
4. 4 路并发写其余文件（逐文件 `isSafeRelativePath` + `wx` + `fsync`）→ 写 `_meta.json` v2 八键 → `mkdir` 占位 + `rename` 落位 → 回读断言 → 写自有台账。
5. 成功卡片转「已安装」、「我的」标脏；任一步失败 `finally` 必删临时目录、不写台账（唯一例外：台账写失败保留目录报 `500 E_INSTALL_IO`）。阶段与失败码见 [market.md](market.md) 的「安装阶段与失败码」。

### 更新检测与覆盖安装

1. 检测对象 `detectionTargets` 按 identity 去重，只取 `installed` 中 `upstream !== null`、`symlink !== true`、`version` 非空的行。桌面侧栏自动检查按会话内 5 分钟 TTL 与在飞去重；手动刷新与「重新检查」强制重查。
2. `checkVersions` 缓存 `{phase:'checking'}` → `{phase:'done', list, checkedAt, installed}`；候选只与 `row.version` 比相等，不排序、不筛预发布；失败在 TTL 内也是答案，一行失败不影响其余行。
3. available 且非软链时点更新 → `UpdateConfirm` → `POST market/update`（不带身份字段，body 只带 `{source, owner, slug, version, name, path}`）。
4. 路由层 P0–P7 顺序校验（重扫、软链、路径、越界、source/slug 逐字相等、版本相等、目录键 `local:<name>` 写锁）→ `update(ref, target)` 的 U1–U10（预取声明名、暂存、元数据、启用状态搬运、交换前回读、两次 rename 原子交换、落位回读、台账、清理备份）。
5. 成功写回版本与 checks；动手前失败 `E_INSTALL_IO` 或上游码；动过后三码区分 `E_UPDATE_RESTORED`、`E_UPDATE_LOST`、`E_UPDATE_UNCONFIRMED`。备份不自动回灌。

### 添加技能

1. 添加弹窗提交一条 `spec` → `POST add`（`{spec}`，≤64 KiB）→ `classifyAddSpec` 分本机路径或 GitHub 形态。
2. path 形态走 S0–S12：路径展开与 `lstat` → 目录与 `SKILL.md` 检查 → 声明名 `isSkillName` → 同名与影子拒 → 写锁 → 源目录清点 → 临时目录复制 → `rename` 落位 → 回读断言；不写台账。
3. GitHub 形态走 G0–G5 再并入 S5–S12：自建 env 浅克隆到 `.skc-clone-*` → `locateSkillDir` 定位 → 并入公共落位段并由 S12 写自有台账；`finally` 必删 `.skc-clone-*` 与 `.skc-install-*`。
4. 成功 `addApplied` + `load('refresh')`，不自动切页签或开详情；失败回 idle、显示 `error.E_*` 且保留输入。守卫与不变式见 [routes.md](routes.md) 的「添加与卸载的守卫与不变式」。

### 卸载技能

1. 详情页头 `.skc_detailActions` 第二位且 `deletable(row)` 为真时点卸载 → `DeleteConfirm`（显示技能目录）→ 先关弹窗再 `POST remove`（`{name, path}`）。
2. D0–D9：body 对象 → `isSkillName` → 重扫定位行 → 软链 `409 E_SYMLINK_READONLY` → `row.path === null` 或没带 `path` `409 E_NOT_WRITABLE` → `row.path !== path` `409 E_STALE_PATH` → 目录是技能根直接子目录且非软链 → 共用写锁 → 递归删目录 → 清台账同名一条（失败仍是 `200`、`data.ledger:'kept'`）。
3. 先删目录后清台账：目录删不掉时台账未动；成功 `closeDetail()` + `load('refresh')` + `marketInstalledStale()`、无成功 toast、`detailSeqRef++` 退欢迎态；失败留详情 `.skc_reason`，`E_STALE_PATH` 重扫。

## 验收

`npm run check`、`npm test`；`test/routes/**` 与 `test/unit/market-install.test.mjs`、`test/unit/market-concurrency.test.mjs` 守各写路径的锁、顺序、回滚与失败码，真机分层见 [architecture.md](architecture.md) 的「测试与验收分层」。
