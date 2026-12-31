# 后端接口：路由、写盘与错误码

> 类型：契约
> 读者：加改路由、参数白名单、错误码、请求围栏、写盘或市场安装链路的人
> 真源：`lib/routes.js`、`lib/routes/**`、`lib/write-skill.js`、`lib/shared/errors.js`、`lib/local/errors.js`、`lib/market/errors.js`、`lib/market/**`、`test/routes/**`
> 更新触发：改路由表、访问策略、错误码状态、body 上限、写盘步骤、add/remove 判据、市场源或安装阶段时同步改本文件
> 规模上限：300

## 范围

Host 半部接口：路由清单、守卫、详情直读、添加 / 卸载 / 开关写入、市场源与安装链路。字段见 [data-model.md](data-model.md)，前端见 [client.md](client.md)。

## 路由清单

本地面七条与市场面九条共用同一个 `guard()`；路径真源是 `lib/routes.js` 的 `ROUTES`（十六键），出参见 `src/client/shared/types.ts`。

### 本地面路由表

| 方法 + 路径 | 入参要点 |
| --- | --- |
| `GET /api/dsh-skill-panel/list` | 可选 `?cwd=` |
| `POST /api/dsh-skill-panel/toggle` | `{name, path, enabled}` |
| `POST /api/dsh-skill-panel/provider-toggle` | `{provider, name, enabled}` |
| `GET /api/dsh-skill-panel/health` | 无 |
| `GET /api/dsh-skill-panel/detail` | `?name=<kebab>`（必填，过 `isSkillName`；只收 name，没有任何路径 / 目录参数） |
| `POST /api/dsh-skill-panel/add` | `{spec}`（对象且 ≤ 64 KiB，唯一字段） |
| `POST /api/dsh-skill-panel/remove` | `{name, path}`（≤ 64 KiB；`path` 为当场扫描的 `SKILL.md` 路径） |

### 市场路由表

市场面九条与本地七条共用同一个 `guard()`；路径与入参见 `lib/routes.js` 与 `lib/routes/market.js`。市场面九条路径注册为 16 条（15 exact + 1 prefix）：market/sources 整条路径是一条 prefix 路由，GET 列表 / POST 添加 / DELETE 删除按方法分派；宿主 `match` 只看 pathname、exact 恒先于 prefix 且不看方法。

| 方法 + 路径 | 说明 |
| --- | --- |
| `GET /api/dsh-skill-panel/market/bootstrap` | 首屏与筛选元数据 |
| `GET /api/dsh-skill-panel/market/list` | scope、keyword、category、sort、cursor |
| `GET /api/dsh-skill-panel/market/detail` | 源与身份 ⇒ `MarketDetail` |
| `GET /api/dsh-skill-panel/market/installed` | 已安装列表与认领表 |
| `POST /api/dsh-skill-panel/market/install` | 安装身份与版本 |
| `GET /api/dsh-skill-panel/market/versions` | 源与身份 ⇒ `MarketVersions` |
| `GET /api/dsh-skill-panel/market/icons` | 按身份批量查图标，按 items 原序 |
| `POST /api/dsh-skill-panel/market/update` | 目标名、路径与上游版本；可选 `Accept` 协商进度流 |
| `GET /api/dsh-skill-panel/market/sources` | 索引源与上限；同路径一条 prefix，按方法分派 `GET`/`POST`/`DELETE /<id>` |

### 守卫与访问策略

- 逐条 `auth: 'anonymous'`；授权来自 `guard()` 的 loopback 围栏：socket 回环、无转发头、`Host` 回环、`Sec-Fetch-Site` 非 `cross-site`、`Origin` 与 `Host` 同源；顺序 loopback → `mutating` 的 `Origin` 校验 → 方法判定，跨站 `Origin` ⇒ `403 E_FORBIDDEN` 零副作用。
- 请求体上限 **64 KiB**（`readBoundedJson`，超限 `400`）；写路由要求 body 为对象。
- 写锁共用 `lib/shared/write-lock.js`（`local:<name>` / 市场身份 / `github:<owner>/<repo>` / `__provider_toggles__` / `market-sources`），同 key 或全局满 2 路即 `429 E_INSTALL_BUSY`，覆盖查→校验→写整段。
- `wrapper.js` 的 `route()` 支持 `kind`（`exact` / `prefix`）、`method` 数组与 `parseBody` 谓词；既有 exact 路由行为不变。
- 信封：成功 `200 {code:'OK', data, message:''}`；失败 `{code:'E_…', data:null, message}`（市场失败 `data` 可带小对象）；失败日志见 `lib/routes/wrapper.js`，一行 `{route, code}`，仅 `E_INTERNAL` 附 `error`。

## 详情直读

### 详情直读的围栏与出参

- 入参白名单只有 `name`；`isSkillName` 不过即 `400 E_BAD_NAME`。
- `rowByName` 依次 registry snapshot → `readSkillCandidate` → `collect` + `findRow`，仍无 `404 E_NOT_FOUND`。
- 软链行读 `realPath`；`lstat` 见 `SKILL.md` 自身是软链则不跟随，返回 `body: null`、`size: null`。
- `MAX_TEXT_BYTES = 262144`：超限只读前 256 KiB，`truncated: true`，`size` 为截断前真实大小；正文走 `stripFrontmatter`。
- 文件清单递归 `readdir`，深度 ≤4、条目 ≤200，跳过点开头、`node_modules` 与软链；超限 `filesTruncated: true` 并停；路径稳定排序、以 `/` 分隔。
- 出参见 `src/client/shared/types.ts` 的 `SkillContent` 与 `lib/scan.js` 的 `readSkillContent`；`repoUrl` 由宿主按 `upstream` 身份经 `publicUrlOf` 委托给出。

## 添加与卸载

### 添加与卸载的守卫与不变式

判据见 `lib/local/rules.js` 与 `lib/local/index.js`。`classifyAddSpec` 先判 path（`/` 或 `~`）再判 github（`github:o/r` 或 `https?://` 且 host 为 `github.com`），否则 `400 E_GIT_SPEC_INVALID` / `400 E_GIT_NOT_SUPPORTED`。阶段顺序不可换：

- **`add` 路径形态 S0–S12**：S0 body 校验 → S1 绝对路径 → S2–S4 `lstat` / 目录 / `SKILL.md` 普通文件 → S5 声明名 → S6 已存在即拒 → S7 同名低 rank 行即拒 → S8 写锁 → S9 清点 → S10 临时目录 + `rename` → S11 回读断言 → S12 仅 GitHub 形态写台账。
- **`add` GitHub 形态 G0–G5 → S5–S12**：G3 浅克隆到 `.skc-clone-*`；G4 `locateSkillDir` 判 `422 E_ADD_AMBIGUOUS_SKILL` / `422 E_ADD_NOT_SKILL_DIR`；`finally` 必删 `.skc-clone-*` 与 `.skc-install-*`。
- **`add` 不变式**：GitHub 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ 台账有该条 ∧ ∄ .skc-clone-* ∧ ∄ .skc-install-* ∧ 副本无 .git`；path 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ ∄ .skc-install-*`；两者 `fail ⇔ ∄ <skillsRoot>/<name> ∧ 清理都在 ∄ 里 ∧ 台账逐字节未变`。
- **`remove` D0–D9**：D1 `isSkillName` → D2 重扫定位行 → D3 软链 → D4 无路径 → D5 `row.path !== path` → D6 目录逐字等于 `skillsRoot` 且非软链 → D7 共用写锁 → D8 递归删目录 → D9 清台账；**先删目录后清台账**，删除侧 `ok ⇔ ∄ <skillsRoot>/<name>`。

## 开关写入实现

内置（`R1`）写 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`；本地与已安装（真目录）就地改写 `SKILL.md` 的 `disable-model-invocation`；软链行**不写**。frontmatter 只走 `lib/frontmatter.js`：只替换或追加一行，保留 BOM、换行风格、行尾注释与行序。
- **原子落盘 + 指纹 + 回读（`lib/write-skill.js`）**：`lstat` 拒软链 → 记指纹 → 同目录 `wx` 临时文件 + `fsync` → 重取指纹（变即 `409 E_FILE_CHANGED`）→ `rename` → 回读断言，不一致写回原字节，仍失败 `500 E_VERIFY_FAILED`；**不保 mode**。
- **`provider-toggles.json`**：`{version: 1, disabled: [{provider, name}]}`，`name` 过 `isSkillName`；缺失 / 非法 / 超 64 KiB ⇒ 视为全启用并留 `provider-toggles:unreadable`，不令 `list` 失败；写串行 + `fsync` + `rename`。
- 别人的存储只读：`~/.dsh/skills-manager/state.json`、`$DSH_HOME/skill-market/*`、`.skills-lock.json`。

## 市场面接口

### MarketSource 契约与四条铁律

`MarketSource` 真源在 `lib/market/sources/`：上游适配器不碰 `fetch` 与文件系统（网络经注入 `io`，时间经 `options.now`）；Git 适配器只读注入的缓存句柄、git 经注入的 `run`（不 import `node:child_process`）；输出归一化形状；不知来源筛选、合并与分页；安装只认 `plan()` 的 `files`，请求体只有 `{source, owner, slug, version}`；超时两段式映射 `E_SOURCE_TIMEOUT`。

### 单一上游与镜像边界

- ClawHub 的目录、详情、安装包走 SkillHub 镜像接口，`clawhub.ai` 不在代码路径；两源共用 `mirror.js`，差 `source`、行归一化、`namespace` 解析与图标事实来源。
- URL 拼装：参数过正则且不含 `..`；`new URL(path, ORIGIN)` + `searchParams.set` 断言 `origin === ORIGIN`；302 手动跟最多 1 跳（`https:` 且 COS 域，否则 `422 E_PACKAGE_INVALID`）；清单路径过 `isSafeRelativePath`；形状断言失败 `502 E_SOURCE_BAD_RESPONSE`。

### 范围、身份与目录查询

- `all` 是范围轴（`SCOPES_OF_LIST`），`skillhub`/`clawhub` 是身份（`SOURCE_IDS`，`enterprise` 按行折叠进 `skillhub`）。
- `all` 传到 `detail`/`install`/`icons` 即 `400 E_BAD_QUERY`；身份折叠只在 `fromMirrorRow`；计数按 scope 各算、缓存 key 用 `sourceParam`；结果集变化清游标与 items。
- `namespace` 不能猜：`detail`/`plan` 双匹配 `slug` 与 `upstream_owner_login` 取第一条读 `namespace.handle`，零命中 `502 E_SOURCE_BAD_RESPONSE`。

### 列表、排序、图标与版本

- 排序：`sort` 四值见 `lib/market/query.js` 的 `SORT_PARAMS`；客户端只看 `next === null` 判末页；分类表三档共用、滤 `pay-skill`。
- 图标两段式，**任何列表路径都不许等第二段**：列表自带 `iconUrl` 直接用，已安装行走 `POST /market/icons` 按身份补图与标题，按 `source` 分组并行、按 `items` 原序出 `{icons, names}`。
- `versions` 服务端**不缓存**；只留 `{version, publishedAt}`、保留前 50，`latest` 取首条；解析成功后磁盘 `publisherId` 为空则按 `local:<name>` 锁填空回写 `_meta.json` 与台账。

### 索引源管理

- `market/sources` 只注册一条 prefix 路由：`GET` 只读 `sources.json`（不联网、不跑 git），返回 `{sources: [row], limits: {maxSources: 20, maxUrl: 512}}`；`POST`（body `{url}` ⇒ `{source: row}`）与 `DELETE /<id>`（id 取 pathname，形状不过 `400 E_BAD_QUERY`，⇒ `{removed: id}`）按方法分派，共用写锁 key `market-sources`。
- 添加校验链顺序不可换：`parseSourceInput` → 查重 `E_SOURCE_DUPLICATE` → 上限 `E_SOURCE_LIMIT` → 主机解析（私网 / 回环字面量与 DNS lookup ⇒ `E_SOURCE_PRIVATE_ADDRESS`）→ `ls-remote`（可达且 ref 存在，否则 `E_SOURCE_UNREACHABLE`）→ 临时夹克隆 + 稀疏扫描（至少一个合法 `SKILL.md`，否则 `E_SOURCE_EMPTY`）→ 写 `sources.json` → reload；任一步失败不写配置、删缓存。
- 删除：id 形状 → 存在性 `E_SOURCE_NOT_FOUND` → 写锁 → 删 `git-cache/<id>/` → 写 `sources.json` → reload；绝不触碰 `$DSH_HOME/skills/`。
- 已删源：`src-<12hex>` 未注册 ⇒ `404 E_SOURCE_GONE`，其余未知 id 仍 `400 E_BAD_QUERY`；`E_ALREADY_INSTALLED` 的 `data.existing` 增补 `sourceId` / `ownerHandle`（无 `_meta.json` 时为空串）。
- 读取语义、缓存与 Git 适配器（TTL、降级、`bootstrap`、`plan` / `fetchFile`、`publicUrlOf` 委托）见 [data-model.md](data-model.md) 的索引源与 Git 缓存。

### 覆盖安装的前置校验

- P0–P7 顺序不可换：P0 `parseUpdateBody` → P1 按 `name` **重新扫描**定位行 → P2 软链 `409 E_SYMLINK_READONLY` → P3 `row.path !== path` `409 E_STALE_PATH` → P4 越界 `409 E_NOT_WRITABLE`。
- P5 `source`/`slug` 与 `_meta.json` 逐字相等（`ownerHandle` 可漂移），否则 `409 E_NOT_MARKET_INSTALLED`。
- P6 `row.version === version` `409 E_ALREADY_UP_TO_DATE` → P7 共用写锁表（update `local:<name>`、install `source:owner:slug`）→ `429 E_INSTALL_BUSY`。

### 安装阶段与失败码

实现拆为 `install.js`、`install-fetch.js`、`install-stage.js`、`install-swap.js`；I0–I13 与 S0–S12 独立编号。

- 主链：I0 入参白名单 → I1 写锁 → I2 `plan()` → I3–I4 取 `files` 与 `SKILL.md` → I5 声明名 → I6 冲突拒 → I7 `.skc-install-*` 临时目录 → I8 其余文件 4 并发写入 → I9 `_meta.json` 八键 → I11 `mkdir` + `rename` + `fsync` → I12 回读断言 → I13 写自有台账。
- 刻意顺序：回读（I12）先于写台账（I13），台账写失败是唯一允许「目录在、台账不在」的窗口；包闸三态一律 `422 E_PACKAGE_INVALID`。
- 绝不执行包内文件、不跟随软链、不写包外路径；`finally` 必删临时目录。

### 覆盖安装与回滚

`update(ref, target, updateOptions)` 与 `install()` 共用锁表但持目录键 `local:<name>`；owner 漂移不影响阶段。

- 主链：U1 `plan()` → U2 只下 `SKILL.md` 且声明名等于现有目录名（`E_SKILL_NAME_MISMATCH`）→ U3 `.skc-update-*` 暂存 → U4 `writeMeta` → U5 启用状态搬运 → U6 交换前回读 → U7 两次 `rename`（`.skc-backup-*`）→ U8 `verifyLanded` → U9 `store.append()` 同名覆盖 → U10 删备份。
- 两次 rename 保证交换窗口磁盘始终有完整目录；动过后三码区分 `E_UPDATE_RESTORED`（旧版完整）、`E_UPDATE_LOST`（旧版在 `.skc-backup-*`）、`E_UPDATE_UNCONFIRMED`（新版完整、台账旧）。

### market/update 进度流协商

- `Accept` 含 `text/event-stream`（优先，标准 SSE）或 `application/x-ndjson` 时启用进度流；请求体白名单与普通响应不变，其它路由不协商；守卫与 P0–P6 前置拒绝仍在流启动前以 `application/json` 返回，不发进度帧。
- 宿主 gzip 中间件只豁免 `text/event-stream`，故前端优先协商 SSE：流响应 `200 text/event-stream; charset=utf-8` + `no-store` + `x-accel-buffering: no`，首帧前 `flushHeaders()`，逐帧 `data: <json>\n\n`（ndjson 为逐行 JSON）；进度帧 `{type:'progress', step}`，终帧与 `ok()` / `fail()` 同形；`headersSent` 后绝不二次写响应体。
- `onProgress` 由 `installer.update` 透传 `updateLocked`，按真实阶段发开始标记（`checking` / `removing` / `installing` / `restoring`，`restoring` 仅需要时）；失败步骤由最后的 `step` 推断；未流式调用回调为空操作，前端缺流回落到单个 JSON 终帧。

## 错误码分组

### 本地面错误码

码 → HTTP 状态查 `lib/shared/errors.js`（`SHARED_STATUS`、`WRITE_STATUS`）、`lib/local/errors.js`（`LOCAL_STATUS`）与 `lib/routes.js` 的 `statusOf()`。

- 分组：访问与方法（403 / 405）、请求与名字（400）、目标与并发（404 / 409 / 429）、写盘（409 / 500）。
- 添加与删除独有码在 `LOCAL_STATUS`（`E_ADD_NOT_FOUND`、`E_ADD_NOT_SKILL_DIR`、`E_ADD_SHADOWED`、`E_DELETE_IO`），兜底 `E_INTERNAL` 500。

### 市场错误码

市场面错误码全集见 `lib/market/errors.js` 的 `MARKET_STATUS`（码 → HTTP 状态），由 `statusOfMarketError()` 与 `test/unit/market-errors.test.mjs` 守。

- 分组：共享与请求（`SHARED_STATUS` + `E_BAD_QUERY`、`E_SOURCE_UNKNOWN`）、上游与下载、安装与更新。
- 索引源十一码：`E_SOURCE_INPUT_INVALID` / `E_SOURCE_SCHEME_FORBIDDEN` / `E_SOURCE_PRIVATE_ADDRESS` / `E_SOURCE_NOT_GIT`（400）、`E_SOURCE_DUPLICATE` / `E_SOURCE_LIMIT`（409）、`E_SOURCE_UNREACHABLE`（502）、`E_SOURCE_EMPTY`（422）、`E_SOURCE_SAVE_FAILED`（500）、`E_SOURCE_NOT_FOUND` / `E_SOURCE_GONE`（404）。
- 信封例外：市场路由失败 `data` 可带小对象（其余恒 `null`）。

## 验收

`npm run check`、`npm test`；`test/routes/**` 守路由、围栏与写盘错误码，`test/unit/**` 守判据、原子写、安装回滚与 `MARKET_STATUS`。
