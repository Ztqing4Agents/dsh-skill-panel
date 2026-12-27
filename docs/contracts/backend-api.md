# 后端接口：路由、写盘与错误码

> 类型：契约
> 读者：加改路由、参数白名单、错误码、请求围栏、写盘实现或市场安装链路的人
> 真源：`lib/routes.js`、`lib/routes/{wrapper,context,skills,market,local}.js`、`lib/write-skill.js`、`lib/loopback.js`、`lib/shared/errors.js`、`lib/local/errors.js`、`lib/market/errors.js`、`lib/market/**`、`test/routes/*.test.mjs`
> 更新触发：改路由表、访问策略、错误码状态、body 上限、写盘步骤、add/remove 判据、市场源适配器、安装阶段或回滚条件时同步改本文件
> 规模上限：300

## 范围

Host 半部全部接口：路由清单、守卫与访问策略、详情直读、添加/卸载/开关写入、市场源与安装链路、错误码分组指针。字段见 [data-model.md](data-model.md)，前端状态流见 [client.md](client.md)。路径与状态映射的唯一真源是 `lib/routes.js` 的 `ROUTES` 与源码错误表。

## 路由清单

本地面七条与市场面八条均为 `kind:'exact'` 路由，共用同一个 `guard()`；出参字段以 `lib/routes.js` 与 `src/client/shared/types.ts` 为准。

### 本地面路由表

| 方法 + 路径 | 入参要点 |
| --- | --- |
| `GET /api/dsh-skill-panel/list` | 可选 `?cwd=` |
| `POST /api/dsh-skill-panel/toggle` | `{name, path, enabled}` |
| `POST /api/dsh-skill-panel/provider-toggle` | `{provider, name, enabled}` |
| `GET /api/dsh-skill-panel/health` | 无 |
| `GET /api/dsh-skill-panel/detail` | `?name=<kebab>`（必填，过 `isSkillName`；只收 name，没有任何路径 / 目录参数） |
| `POST /api/dsh-skill-panel/add` | `{spec}`（对象且 ≤ 64 KiB；只有这一个字段） |
| `POST /api/dsh-skill-panel/remove` | `{name, path}`（≤ 64 KiB；`path` 是当场扫描的 `SKILL.md` 路径） |

### 市场路由表

市场面八条与本地七条共用同一个 `guard()`；路径与入参以 `lib/routes.js` 的 `ROUTES` 与 `lib/routes/market.js` 为准，语义见「市场面接口」。

| 方法 + 路径 | 说明 |
| --- | --- |
| `GET /api/dsh-skill-panel/market/bootstrap` | 首屏、分类与筛选元数据 |
| `GET /api/dsh-skill-panel/market/list` | scope、keyword、category、sort、cursor |
| `GET /api/dsh-skill-panel/market/detail` | 源与身份 ⇒ `MarketDetail` |
| `GET /api/dsh-skill-panel/market/installed` | 已安装列表与认领表 |
| `POST /api/dsh-skill-panel/market/install` | 安装身份与版本 |
| `GET /api/dsh-skill-panel/market/versions` | 源与身份 ⇒ `MarketVersions` |
| `GET /api/dsh-skill-panel/market/icons` | 批量按身份查图标，按 items 原序 |
| `POST /api/dsh-skill-panel/market/update` | 目标名、路径与上游版本 |

### 守卫与访问策略

- 逐条显式 `auth: 'anonymous'`（宿主缺省 `required` 会对无凭据请求回 `401`）；真正授权来自 `guard()` 的 loopback 围栏：socket 回环、无转发头、`Host` 回环、`Sec-Fetch-Site` 非 `cross-site`、`Origin` 与 `Host` 同源。顺序固定：loopback → `mutating` 的 `Origin` 校验 → 方法判定；跨站 `Origin` ⇒ `403 E_FORBIDDEN`、零副作用，不带 `Origin` 的本机请求放行。
- 请求体上限 **64 KiB**（`readBoundedJson`，超限 `400`）；写路由要求 body 为对象。
- 所有写共用 `lib/shared/write-lock.js`（`local:<name>` / 市场身份 / `github:<owner>/<repo>` / `__provider_toggles__`），同 key 或全局满 2 路立即 `429 E_INSTALL_BUSY`，覆盖查→校验→写整段。
- 统一信封：成功 `200 {code:'OK', data, message:''}`；失败 `{code:'E_…', data:null, message}`（市场路由失败 `data` 可带小对象）；界面按 `code` 取 i18n。失败日志走 `lib/routes/wrapper.js`，每次失败恰好一行、只记 `{route, code}`，仅 `E_INTERNAL` 附 `error`。

## 详情直读

### 详情直读的围栏与出参

- 入参白名单只有 `name`；`isSkillName` 不过即 `400 E_BAD_NAME`。`lib/routes/context.js` 的 `rowByName` 先读 registry snapshot（命中 `rank < 400` 的行按 `classifySkill` + `buildRow` 裁决），否则 `readSkillCandidate` 直读同名候选，再回退一次完整 `collect` + `findRow`，仍未命中回 `404 E_NOT_FOUND`。
- 软链行读 `realPath`；`lstat` 末端发现 `SKILL.md` 自身仍是软链则**不再跟随**，返回 `body: null`、`size: null`（内置行 `body: null`、`files: null`），都不是错误。
- `MAX_TEXT_BYTES = 262144`（256 KiB）：超限只读前 256 KiB，`truncated: true`，`size` 为截断前真实大小；正文走 `stripFrontmatter`。
- 文件清单递归 `readdir`，深度 ≤4、条目 ≤200，跳过点开头、`node_modules` 与符号链接；超限 `filesTruncated: true` 并停，不报错；路径稳定排序、相对技能目录以 `/` 分隔；正文读失败 `500 E_INTERNAL`。
- 出参 `SkillContent` 字段以 `src/client/shared/types.ts` 与 `lib/scan.js` 的 `readSkillContent` 为准；`path` 是本次实际读的文件；`repoUrl` 由宿主按 `upstream` 身份拼好，没有身份时为 `null`。

## 添加与卸载

### 添加与卸载的守卫与不变式

判据真源是 `lib/local/rules.js` 与 `lib/local/index.js`。`classifyAddSpec` 先判 path（`/` 或 `~`）再判 github（`github:o/r` 或 `https?://` 且 host 为 `github.com`），其余 `400 E_GIT_SPEC_INVALID`，不在支持面 `400 E_GIT_NOT_SUPPORTED`。阶段顺序不可换：

- **`add` 路径形态 S0–S12**：S0 body 校验 → S1 路径绝对（`400 E_BAD_PATH`）→ S2–S4 `lstat`/目录/`SKILL.md` 普通文件（`404 E_ADD_NOT_FOUND` / `422 E_ADD_NOT_SKILL_DIR`）→ S5 声明名 `isSkillName`（`422 E_SKILL_NAME_INVALID`，不改名不顶替）→ S6 已存在即拒（`409 E_ALREADY_INSTALLED`）。
- S7 同名注册表行 `rank < rankOf('user-dsh')` 即拒（`409 E_ADD_SHADOWED`）→ S8 写锁（`429 E_INSTALL_BUSY`）→ S9 清点（`422 E_PACKAGE_INVALID`）→ S10 临时目录 + `rename`（`500 E_INSTALL_IO`）→ S11 回读断言 `name` → S12 仅 GitHub 形态写台账。
- **`add` GitHub 形态 G0–G5 → S5–S12**：G3 浅克隆到 `.skc-clone-*`（禁用交互凭据，60s 超时 `SIGKILL`）；G4 `locateSkillDir` 判 `422 E_ADD_AMBIGUOUS_SKILL` 或 `422 E_ADD_NOT_SKILL_DIR`；`finally` 必删 `.skc-clone-*` 与 `.skc-install-*`。
- **`add` 不变式**：GitHub 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ 台账有该条 ∧ ∄ .skc-clone-* ∧ ∄ .skc-install-* ∧ 副本无 .git`，`fail ⇔ ∄ <skillsRoot>/<name> ∧ 两条清理都在 ∄ 里 ∧ 台账逐字节未变`；path 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ ∄ .skc-install-*`，`fail ⇔ ∄ <skillsRoot>/<name> ∧ ∄ .skc-install-* ∧ 台账逐字节未变`。
- **`remove` D0–D9**：D1 `isSkillName` → D2 重扫定位行 → D3 软链 `409 E_SYMLINK_READONLY` → D4 无路径 `409 E_NOT_WRITABLE` → D5 `row.path !== path`（严格相等）`409 E_STALE_PATH` → D6 目录逐字等于 `skillsRoot` 且非软链 → D7 共用写锁 → D8 递归删目录（`500 E_DELETE_IO`）→ D9 清台账同名一条（失败仍 `200`，`data.ledger:'kept'`）。**先删目录后清台账**；删除侧 `ok ⇔ ∄ <skillsRoot>/<name>`。

## 开关写入实现

内置（`R1`）写 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`，本面板即读即生效；本地与已安装（真目录）就地改写 `SKILL.md` 的 `disable-model-invocation`；软链行**不写**（路由 `409 E_SYMLINK_READONLY`）。

- **frontmatter 改写只走 `lib/frontmatter.js`**：字节手术只替换或追加一行，保留 BOM、CRLF/LF、行尾注释与行序；启用写 `false` 不删键，未变化不写盘。
- **原子落盘 + 指纹 + 回读（`lib/write-skill.js`）**：`lstat(entryDir)` 拒软链 → 记指纹 → 同目录 `wx` 临时文件写入 + `fsync` → 重取指纹（变化即 `409 E_FILE_CHANGED`）→ `rename` + 目录 `fsync` → 回读逐字节比较并断言目标值，不一致写回原字节，仍失败 `500 E_VERIFY_FAILED`。**不保 mode**（`rename` 换 inode 后 `mode & ~umask`，明确接受）。
- **`WRITE_STATUS`（`lib/shared/errors.js`）**：四个 409（`E_SYMLINK_READONLY`/`E_STALE_PATH`/`E_FILE_CHANGED`/`E_NOT_WRITABLE`）与两个 500（`E_VERIFY_FAILED`/`E_WRITE_FAILED`）。
- **`provider-toggles.json`**：`{version: 1, disabled: [{provider, name}]}`，`name` 过 `isSkillName`；缺失 / 非法 / 超 64 KiB ⇒ 视为全启用并留 `provider-toggles:unreadable`，绝不令 `list` 失败；写按路径串行 + `fsync` + `rename`，固定锁 `__provider_toggles__`。别人的存储只读：`~/.dsh/skills-manager/state.json`、`$DSH_HOME/skill-market/*`、`.skills-lock.json` 一律不写。

## 市场面接口

### MarketSource 契约与四条铁律

`MarketSource` 由 `lib/market/sources/` 提供：不碰 `fetch`、文件系统与时钟（网络只经注入 `io`，时间只经 `options.now`）；只输出归一化形状；不知道来源筛选、合并顺序与分页大小；安装只认 `plan()` 的 `files` 清单，请求体只有 `{source, owner, slug, version}`；上游超时两段式映射 `E_SOURCE_TIMEOUT`。

### 单一上游与镜像边界

ClawHub 的目录、详情、安装包三条链路都由 SkillHub 镜像接口提供，`clawhub.ai` 不出现在任何代码路径；两源共用 `mirror.js`，只差 `source` 参数、行归一化、`namespace` 解析与图标事实来源。URL 拼装铁律：参数先过正则且不含 `..`；一律 `new URL(path, ORIGIN)` + `searchParams.set` 并断言 `origin === ORIGIN`；302 手动跟最多 1 跳且 `location` 须 `https:` 命中 COS 域，否则 `422 E_PACKAGE_INVALID`；清单路径过 `isSafeRelativePath`；响应过形状断言，不合即 `502 E_SOURCE_BAD_RESPONSE`。

### 范围、身份与目录查询

`all` 只是范围轴（`SCOPES_OF_LIST`），`skillhub`/`clawhub` 是身份（`SOURCE_IDS`，`enterprise` 按行折叠进 `skillhub`）。规矩：`all` 传到 `detail`/`install`/`icons` 即 `400 E_BAD_QUERY`；身份折叠只在 `fromMirrorRow` 一处；计数按 scope 各算、缓存 key 用 `sourceParam`；结果集变化的输入必须清游标与 items。`namespace` 不能猜：`detail`/`plan` 双匹配 `slug` 与 `upstream_owner_login` 取第一条读 `namespace.handle`，零命中 `502 E_SOURCE_BAD_RESPONSE`。

### 列表、排序、图标与版本

排序：`sort` 四值见 `lib/market/query.js` 的 `SORT_PARAMS`；客户端只看 `next === null` 判末页；分类表三档共用、滤 `pay-skill`。
图标两段式，**任何列表路径都不许等第二段**：列表自带 `iconUrl` 直接用，已安装行走 `POST /market/icons` 按身份补图与标题（并发 6、整批 6s、单条 5s、正 10min / 负 60s 缓存，四个有界 LRU，失败只让该条 `null`），按 `source` 分组并行、按 `items` 原序出 `{icons, names}`。
`versions` 服务端**不缓存**；只留 `{version, publishedAt}`、保留前 50，`latest` 取首条；解析成功后若磁盘 `publisherId` 为空，按 `local:<name>` 锁只填空回写 `_meta.json` 与台账。

### 覆盖安装的前置校验

P0–P7 顺序不可换：P0 `parseUpdateBody` → P1 按 `name` **重新扫描**定位行（`404 E_NOT_FOUND`）→ P2 软链 `409 E_SYMLINK_READONLY` → P3 `row.path !== path` `409 E_STALE_PATH` → P4 越界 `409 E_NOT_WRITABLE` → P5 `source`/`slug` 与 `_meta.json` 逐字相等、`ownerHandle` 允许漂移，否则 `409 E_NOT_MARKET_INSTALLED`（`sameSkill`，不比较稳定 id）。
P6 `row.version === version` `409 E_ALREADY_UP_TO_DATE` → P7 共用写锁表（update `local:<name>`、install `source:owner:slug`）→ `429 E_INSTALL_BUSY`。

### 安装阶段与失败码

实现拆为 `install.js`（装配/锁）、`install-fetch.js`（取包校验）、`install-stage.js`（`stagePackage()`）、`install-swap.js`（落位交换回滚）；I0–I13 与 S0–S12 独立编号。

主链：I0 入参白名单 → I1 写锁 → I2 `plan()` 定版本/清单 → I3–I4 取 `files` 与 `SKILL.md`（比 `size`/`sha256`）→ I5 声明名 `isSkillName` → I6 冲突拒（`409 E_ALREADY_INSTALLED`）→ I7 `.skc-install-*` 临时目录 → I8 其余文件 4 并发写入 → I9 `_meta.json` 八键 → I11 `mkdir` + `rename` + `fsync` → I12 回读断言 → I13 写自有台账（目录不回滚）。

刻意顺序：回读（I12）在写台账（I13）之前，台账写失败是唯一允许「目录在、台账不在」的窗口；包闸三态（空清单 / 无 `SKILL.md` / 路径不安全）一律 `422 E_PACKAGE_INVALID`；绝不执行包内文件、不跟随软链、不写包外路径；`finally` 必删临时目录。

### 覆盖安装与回滚

`update(ref, target)` 与 `install()` 共用锁表但持目录键 `local:<name>`；owner 漂移不影响阶段。

主链：U1 `plan()` → U2 只下 `SKILL.md` 且声明名逐字等于现有目录名（`E_SKILL_NAME_MISMATCH`）→ U3 `.skc-update-*` 暂存 → U4 `writeMeta` → U5 启用状态搬运 → U6 交换前回读 → U7 两次 `rename`（`.skc-backup-*`）→ U8 `verifyLanded` → U9 `store.append()` 同名覆盖（不回滚目录）→ U10 删备份。

两次 rename 保证交换窗口磁盘永远存在一个完整目录；动过后三码区分 `E_UPDATE_RESTORED`（旧版完整）、`E_UPDATE_LOST`（旧版在 `.skc-backup-*`）、`E_UPDATE_UNCONFIRMED`（新版完整、台账旧）。

## 错误码分组

### 本地面错误码

码 → HTTP 状态的唯一真源是 `lib/shared/errors.js`（`SHARED_STATUS`、`WRITE_STATUS`）、`lib/local/errors.js`（`LOCAL_STATUS`）与 `lib/routes.js` 的 `statusOf()`；逐条码表以源码与 `test/routes/routes.test.mjs` 为准，不在此手抄。
分组：访问与方法（403 `E_FORBIDDEN`、405 `E_METHOD`）；请求与名字（400 `E_BAD_REQUEST`/`E_BAD_NAME`/`E_BAD_PATH`）；目标与并发（404 `E_NOT_FOUND`、409 `E_STALE_PATH`/`E_SYMLINK_READONLY`/`E_NOT_WRITABLE`、429 `E_INSTALL_BUSY`）；写盘（409 `E_FILE_CHANGED`、500 `E_WRITE_FAILED`/`E_VERIFY_FAILED`）。
- 添加与删除独有码在 `LOCAL_STATUS`（如 `E_ADD_NOT_FOUND`、`E_ADD_NOT_SKILL_DIR`、`E_ADD_SHADOWED`、`E_DELETE_IO`），兜底 `E_INTERNAL` 500。

### 市场错误码

市场面错误码全集由 `lib/market/errors.js` 的 `MARKET_STATUS` 定义，码 → HTTP 状态查该表，由 `statusOfMarketError()` 与 `test/unit/market-errors.test.mjs` 守。
分组：共享与请求（`SHARED_STATUS` + `E_BAD_QUERY`、`E_SOURCE_UNKNOWN`）；上游与下载（`E_SOURCE_UNAVAILABLE`、`E_SOURCE_TIMEOUT`、`E_SOURCE_BAD_RESPONSE`、`E_DOWNLOAD_FAILED`）；安装与更新（`E_SKILL_NAME_MISMATCH`、`E_NOT_MARKET_INSTALLED`、`E_ALREADY_UP_TO_DATE`、`E_UPDATE_RESTORED`、`E_UPDATE_LOST`、`E_UPDATE_UNCONFIRMED`）。信封例外：市场路由失败 `data` 可带小对象（其余恒 `null`）。

## 验收

`npm run check`、`npm test`；`test/routes/**` 守路由清单、围栏与写盘错误码，`test/unit/local-rules.test.mjs`、`local-spec.test.mjs` 守纯判据，`write-skill.test.mjs` 守原子写与回滚，`market-install.test.mjs` 守安装阶段与回滚，`market-errors.test.mjs` 守 `MARKET_STATUS` 与代码同源。
