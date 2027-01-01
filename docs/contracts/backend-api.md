# 后端接口：路由、写盘与错误码

> 类型：契约
> 读者：加改路由、错误码、围栏或市场安装链路的人
> 真源：`lib/routes.js`、`lib/routes/**`、`lib/write-skill.js`、`lib/**/errors.js`、`lib/market/**`、`test/routes/**`
> 更新触发：改路由表、访问策略、错误码、body 上限、写盘或市场源时改本文件
> 规模上限：300

## 范围

Host 半部接口：路由、守卫、详情直读、添加/卸载/开关写入、市场源与安装链路。字段见
[data-model.md](data-model.md)，前端 [client.md](client.md)，索引源 [index-sources.md](index-sources.md)。

## 路由清单

本地面七条与市场面九条共用同一个 `guard()`；路径见 `lib/routes.js` 的 `ROUTES`。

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

市场面九条与本地七条共用同一个 `guard()`。
市场面九条路径注册为 16 条（15 exact + 1 prefix）：market/sources 整条路径是一条 prefix 路由，GET 列表 / POST 添加 / PATCH 显隐 / DELETE 删除按方法分派。
宿主 `match` 只看 pathname、exact 先于 prefix。

| 方法 + 路径 | 说明 |
| --- | --- |
| `GET /api/dsh-skill-panel/market/bootstrap` | 首屏与筛选元数据 |
| `GET /api/dsh-skill-panel/market/list` | scope、keyword、category、sort、cursor |
| `GET /api/dsh-skill-panel/market/detail` | 源与身份 ⇒ `MarketDetail` |
| `GET /api/dsh-skill-panel/market/installed` | 已安装列表与认领表 |
| `POST /api/dsh-skill-panel/market/install` | 安装身份与版本 |
| `GET /api/dsh-skill-panel/market/versions` | 源与身份 ⇒ `MarketVersions` |
| `POST /api/dsh-skill-panel/market/icons` | 按身份批量查图标，按 items 原序 |
| `POST /api/dsh-skill-panel/market/update` | 目标名、路径与上游版本；可协商进度流 |
| `GET /api/dsh-skill-panel/market/sources` | 索引源与上限；prefix 一条，分派 `GET`/`POST`/`PATCH`/`DELETE` |

### 守卫与访问策略

- 逐条 `auth: 'anonymous'`；授权靠 `guard()` 的 loopback 围栏（socket 与 `Host` 回环、无转发头、
  `Sec-Fetch-Site` 非 `cross-site`、`Origin` 同源），顺序 loopback→`mutating` 的 `Origin` 校验→
  方法；跨站 `Origin` ⇒ `403 E_FORBIDDEN` 零副作用。
- body 上限 **64 KiB**（`readBoundedJson` 超 `400`），写路由须对象；信封 `{code:'OK'|'E_…',
  data, message}`，市场失败 `data` 可带小对象。
- 写锁共用 `lib/shared/write-lock.js`：`local:<name>`、市场身份、`github:<owner>/<repo>`、
  `__provider_toggles__`、`market-sources`，同 key 或满 2 路即 `429 E_INSTALL_BUSY`；
  `route()` 支持 `kind`/`method`/`parseBody`，`mutating` 覆盖 `PATCH`（`wrapper.js`）。

## 详情直读

### 详情直读的围栏与出参

- 白名单只有 `name`（`isSkillName` 不过 `400 E_BAD_NAME`）；`rowByName` 依次 registry
  snapshot→`readSkillCandidate`→`collect`+`findRow`，仍无 `404 E_NOT_FOUND`；软链行读
  `realPath`，`lstat` 见 `SKILL.md` 是软链即不跟随，回 `body: null`、`size: null`。
- `MAX_TEXT_BYTES = 262144`：超限只读前 256 KiB、`truncated: true`，`size` 取截断前值。
- 文件清单递归 `readdir`（深度 ≤4、条目 ≤200，跳过点开头、`node_modules` 与软链，超限
  `filesTruncated: true` 并停）；出参见 `src/client/shared/types.ts` 与 `readSkillContent`。

## 添加与卸载

### 添加与卸载的守卫与不变式

`classifyAddSpec` 先判 path（`/`、`~`）再判 github（`github:o/r` 或 `https?://` 且 host
`github.com`），否则 `400 E_GIT_SPEC_INVALID`/`400 E_GIT_NOT_SUPPORTED`；判据 `lib/local/rules.js`。顺序不可换：

- **`add` 路径形态 S0–S12**：S0 body→S1 绝对路径→S2–S4 `lstat`/目录/`SKILL.md`→S5 声明名→
  S6 已存在拒→S7 同名低 rank 行拒→S8 写锁→S9 清点→S10 临时目录+`rename`→S11 回读→S12 写台账。
- **`add` GitHub 形态 G0–G5→S5–S12**：G3 浅克隆到 `.skc-clone-*`，G4 `locateSkillDir` 判
  `422 E_ADD_AMBIGUOUS_SKILL` / `422 E_ADD_NOT_SKILL_DIR`，`finally` 必删两种临时目录。
- **`add` 不变式**：GitHub 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ 台账有该条 ∧
  ∄ .skc-clone-* ∧ ∄ .skc-install-* ∧ 副本无 .git`（path 形态去台账与 clone）；两者
  `fail ⇔ ∄ <skillsRoot>/<name> ∧ 清理都在 ∄ 里 ∧ 台账逐字节未变`。
- **`remove` D0–D9**：D1 `isSkillName`→D2 重扫定位行→D3 软链→D4 无路径→D5 行路径不符→
  D6 目录等于 `skillsRoot` 且非软链→D7 写锁→D8 删目录→D9 清台账；**先删目录后清台账**。

## 开关写入实现

内置（`R1`）写 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`；本地与已安装（真目录）就地改
`SKILL.md` 的 `disable-model-invocation`，软链**不写**；frontmatter 只走 `lib/frontmatter.js`
（只换或追加一行，保留 BOM、换行、行尾注释与行序）。

- **原子落盘+指纹+回读（`lib/write-skill.js`）**：`lstat` 拒软链 → 记指纹 → 同目录 `wx` 临时
  文件 + `fsync` → 重取指纹（变即 `409 E_FILE_CHANGED`）→ `rename` → 回读断言，不一致写回原
  字节，仍失败 `500 E_VERIFY_FAILED`；**不保 mode**。
- `provider-toggles.json` 形如 `{version: 1, disabled: [{provider, name}]}`（缺失 / 非法 / 超
  64 KiB ⇒ 全启用并留 `provider-toggles:unreadable`）；别人存储只读：`~/.dsh/skills-manager/state.json`、
  `$DSH_HOME/skill-market/*`、`.skills-lock.json`。

## 市场面接口

### MarketSource 契约与四条铁律

`MarketSource` 真源在 `lib/market/sources/`：适配器不碰 `fetch` 与文件系统（网络经注入 `io`、
时间经 `options.now`）；Git 只读缓存句柄、git 经注入的 `run`（不 import `node:child_process`）；
输出归一化形状，不知筛选、合并与分页；安装只认 `plan()` 的 `files`，请求体只
`{source, owner, slug, version}`，超时 ⇒ `E_SOURCE_TIMEOUT`。

### 单一上游与镜像边界

- ClawHub 的目录、详情与安装包走 SkillHub 镜像接口，`clawhub.ai` 不在代码路径；两源共用
  `mirror.js`，差 `source`、行归一化、`namespace` 解析与图标源。
- URL 拼装：参数过正则且不含 `..`；`new URL(path, ORIGIN)`+`searchParams.set` 断言
  `origin === ORIGIN`；302 手动跟最多 1 跳（`https:` 且 COS 域，否则 `422 E_PACKAGE_INVALID`），
  清单路径过 `isSafeRelativePath`，形状不对 `502 E_SOURCE_BAD_RESPONSE`。

### 范围、身份与目录查询

- 范围轴（`SCOPES_OF_LIST`）与身份轴只看 `skillhub`/`clawhub` 与已注册自定义源，`source=all` ⇒
  `400 E_BAD_QUERY`；未传 `source` 的 `bootstrap` 与 `list` 落**当前第一个可见来源**
  （`registry.defaultScopeId()`），`bootstrap` 回显 `data.source`，`data.sources` 只含可见源；
  隐藏的内置源仍注册（`sourceById` 恒命中、`bootstrap?source=skillhub` 仍 200，隐藏≠断联）。
- 计数按 scope 各算、缓存 key 用 `sourceParam`，结果集变化清游标与 items；`namespace` 不可猜：
  `detail`/`plan` 双匹配 `slug` 与 `upstream_owner_login` 取首条读 `namespace.handle`（零命中
  `502 E_SOURCE_BAD_RESPONSE`）。

### 列表、排序、图标与版本

- 排序：`sort` 四值见 `lib/market/query.js` 的 `SORT_PARAMS`，客户端只看 `next === null` 判末页；
  分类表各 scope 共用、滤 `pay-skill`；图标两段式，**任何列表路径都不许等第二段**。
- 列表自带 `iconUrl` 直接用，已安装行经 `POST /market/icons` 按身份补充，按 `source` 分组
  并行、按 `items` 原序出 `{icons, names}`。
- `versions` 服务端**不缓存**；只留 `{version, publishedAt}`、前 50 条，`latest` 取首条；
  磁盘 `publisherId` 空则按 `local:<name>` 锁填空回写 `_meta.json` 与台账。

### 索引源管理

- `market/sources` 一条 prefix 路由（写锁 `market-sources`）：`GET` 不联网回
  `{sources, builtins, limits}`，`POST {url}` ⇒ `{source: row}`，`PATCH {id, hidden}` 写
  `hiddenBuiltins` 并 reload（可见来源 < 1 ⇒ `409 E_SOURCE_LAST_VISIBLE`）。
- 账本、Git/JSON 引擎与增删显隐链路见 [index-sources.md](index-sources.md)。

### 覆盖安装的前置校验

- P0–P7 顺序不可换：P0 `parseUpdateBody`→P1 按 `name` **重新扫描**定位行→P2 软链
  `409 E_SYMLINK_READONLY`→P3 `row.path !== path` `409 E_STALE_PATH`→P4 越界 `409 E_NOT_WRITABLE`。
- P5 `source`/`slug` 等同 `_meta.json`（`ownerHandle` 可漂移）否则 `409 E_NOT_MARKET_INSTALLED`，
  P6 `row.version === version` `409 E_ALREADY_UP_TO_DATE`，P7 共用写锁表（update `local:<name>`、
  install `source:owner:slug`）→`429 E_INSTALL_BUSY`。

### 安装阶段与失败码

`install*.js` 四件；I0–I13 与 S0–S12 独立编号。主链：I0 白名单→I1 写锁→I2 `plan()`→
I3–I4 `files` 与 `SKILL.md`→I5 声明名→I6 冲突拒→I7 `.skc-install-*`→I8 其余文件 4 并发→
I9 `_meta.json` 八键→I11 `mkdir`+`rename`+`fsync`→I12 回读→I13 写自有台账。

- 回读先于写台账，台账写失败是唯一「目录在、台账不在」窗口；包闸三态 `422 E_PACKAGE_INVALID`，
  不执行包内文件、不跟软链、不写包外，`finally` 必删临时目录。

### 覆盖安装与回滚

`update(ref, target, updateOptions)` 与 `install()` 共用锁表，持目录键 `local:<name>`。

- 主链：U1 `plan()`→U2 只下 `SKILL.md` 且声明名等于目录名（`E_SKILL_NAME_MISMATCH`）→
  U3 `.skc-update-*` 暂存→U4 `writeMeta`→U5 状态搬运→U6 交换前回读→U7 两次 `rename`
  （`.skc-backup-*`，交换窗口始终完整）→U8 `verifyLanded`→U9 `store.append()`→U10 删备份。
- 三码 `E_UPDATE_RESTORED`、`E_UPDATE_LOST`（旧版在 `.skc-backup-*`）、`E_UPDATE_UNCONFIRMED`
  （新版完整、台账旧）。

### market/update 进度流协商

- `Accept` 含 `text/event-stream`（优先）或 `application/x-ndjson` 时启用进度流；请求体与响应
  不变，其它路由不协商；前置拒绝以 `application/json` 返回。
- 宿主 gzip 只豁免 `text/event-stream`，故前端优先 SSE：流响应
  `200 text/event-stream; charset=utf-8`、`no-store`、`x-accel-buffering: no`，逐帧
  `data: <json>\n\n`；进度帧 `{type:'progress', step}`，终帧与 `ok()`/`fail()` 同形。
- `onProgress` 由 `installer.update` 透传 `updateLocked` 按真实阶段发标记（`checking`/`removing`/
  `installing`/`restoring`），失败步骤由最后的 `step` 推断。

## 错误码分组

### 本地面错误码

码→HTTP 状态查 `lib/shared/errors.js`（`SHARED_STATUS`、`WRITE_STATUS`）、`lib/local/errors.js`
（`LOCAL_STATUS`）与 `lib/routes.js` 的 `statusOf()`。分组：访问与方法（403/405）、请求与名字
（400）、目标与并发（404/409/429）、写盘（409/500）；添加删除独有码见 `LOCAL_STATUS`
（`E_ADD_NOT_FOUND`、`E_ADD_NOT_SKILL_DIR`、`E_ADD_SHADOWED`、`E_DELETE_IO`），兜底 `E_INTERNAL`。

### 市场错误码

市场面错误码全集见 `lib/market/errors.js` 的 `MARKET_STATUS`（码 → HTTP 状态），由
`statusOfMarketError()` 与 `test/unit/market-errors.test.mjs` 守；分组：共享与请求（`SHARED_STATUS`
+ `E_BAD_QUERY`、`E_SOURCE_UNKNOWN`）、上游与下载、安装与更新。索引源核心码见
[index-sources.md](index-sources.md)。

## 验收

`npm run check`、`npm test`；`test/routes/**` 守路由与写盘错误码，`test/unit/**` 守判据与
`MARKET_STATUS`。
