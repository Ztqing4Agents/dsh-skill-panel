# 市场面：源适配器、数据流与安装链路

> 类型：契约
> 读者：改 `lib/market/**` 源适配器、上游调用、图标/版本/安装链路，或改市场路由语义的人
> 真源：`lib/market/**`、`lib/routes/market.js`、`test/unit/market-*.test.mjs`、`test/routes/market-routes.test.mjs`
> 更新触发：加删源、改上游/scope 映射/游标/排序、图标管道、版本列表、安装阶段与失败码、覆盖安装算法或回滚条件时同步改本文件
> 规模上限：300

## 范围

市场面 Host 侧的读侧与写侧契约。类型见 [data-model.md](data-model.md)，路由见 [routes.md](routes.md)，流程见 [flows.md](flows.md)，刻度见 [visual.md](visual.md)。浏览器半部不直连上游：单上游 `https://api.skillhub.cn`，`lib/market/upstream.js` 是唯一出口。

### MarketSource 契约与四条铁律

`MarketSource` 由 `lib/market/sources/` 提供：`list`/`search`/`detail`/`plan`/`fetchFile`/`versions` 必选，`categories`/`counts`/`icons` 可选。`ListQuery` = `{limit, cursor, sort, category, keyword}`（`cursor` 已解码，`null` 为第一页），`ItemRef` = `{owner, slug, version|null}`。

1. 适配器不碰 `fetch`、文件系统与时钟：网络只经注入的 `io`（`{getJson, getBytes}`，由 `createUpstream()` 产出），时间只经 `options.now`（缺省 `Date.now`）。QA 用假 `io` 跑通链路，不必起服务器。
2. 适配器只输出归一化形状，缺字段兜底统一在 `lib/market/normalize.js`（缺 = `null`）。
3. 适配器不知道来源筛选、跨源合并顺序与分页大小；只收 `ListQuery` 返回 `{items, next, total}`。
4. 安装只认 `plan()` 的 `files` 清单；客户端不传文件路径，`install` 请求体只有 `{source, owner, slug, version}`。

上游超时两段式：连接预算以 TLS `secureConnect` 为界（非 TCP `connect`，避免握手卡死拖到总时限），总时限管响应读完，各自映射 `E_SOURCE_TIMEOUT` 并带不同文案。

### 单一上游与镜像边界

ClawHub 的目录、详情、安装包三条链路都由 SkillHub 镜像接口提供，`clawhub.ai` 不出现在任何代码路径。两源共用 `lib/market/sources/mirror.js`，只差 `source` 查询参数、列表行归一化、`namespace` 解析与图标事实来源四个钩子；`packageKind` 均为 `files`，zip 分支不存在。

- 上游同形：`list`/`search` 为 `GET /api/skills` 带分页/排序/分类/关键词与可选 `source`；`detail` 为 `GET /api/v1/skills/<slug>` 带 `namespace`/`version` 加 `/files` 与 `/file?path=SKILL.md`（可选 `lang=zh`）；`plan`/`fetchFile` 为 `/files` 与 `/file?path=`（302 → COS）。
- URL 拼装七条：参数先过正则且不含 `..`；一律 `new URL(path, ORIGIN)` + `searchParams.set`，禁止字符串拼接；拼完断言 `origin === ORIGIN`；302 手动跟最多 1 跳，`location` 须 `https:` 且 host 命中 `^[a-z0-9-]+\.cos\.accelerate\.myqcloud\.com$`，否则 `422 E_PACKAGE_INVALID`；客户端不传路径、清单路径过 `isSafeRelativePath`；响应先过形状断言，不合即 `502 E_SOURCE_BAD_RESPONSE`；日志只记 `{route, code}`，不记响应正文。

### 范围、身份与目录查询

| 轴 | 取值 | 出现在哪 | 谁决定 |
| --- | --- | --- | --- |
| 范围 scope | `all`（默认）/ `skillhub` / `clawhub` | `market/list`、`market/bootstrap` 的 `?source=` | 用户下拉选择 |
| 身份 `sourceId` | `skillhub` / `clawhub`（不含 `all`） | `MarketItem.sourceId`、`marketKeyOf`、图标键、`detail`/`install` | 上游每行的 `source` 字段按行折叠 |
| 目录查询 `sourceParam` | 不传 / `community` / `clawhub` | 只在上游 URL 里 | scope 映射 |

四条规矩：`all` 只属范围轴，传到 `detail`/`install`/`icons` 即 `400 E_BAD_QUERY`；身份按行折叠只在 `fromMirrorRow` 一处（`community`/`enterprise` → `skillhub`），折叠写两处会导致键空间漂移；计数按 scope 各算、缓存 key 用 `sourceParam`（`all` 用空串），同一分类三档数字天然不同，不得用「合计」校验；任何让结果集变化的输入（scope/category/sort/keyword）必须清游标与 items。

`namespace` 不能猜：`detail`/`plan` 先做一次 `keyword=<slug>&pageSize=20&source=clawhub` 列表查询，按 `slug` 与 `upstream_owner_login` **同时相等**取第一条读 `namespace.handle`；零命中 `502 E_SOURCE_BAD_RESPONSE`。仅 `versions` 与图标事实在严格解析失败时去掉 `upstream_owner_login` 再查一次并交 `pickRow` 判；`detail`/`install`/`plan` 一律不放宽。
卡片、详情、安装三处版本都取镜像口径（一致性优先于新鲜度）；`lang=zh` 只给概览读数、永不进安装；`score` 仅列表有，详情用同一次查询的行补上。

### 列表、分页、排序与跨源搜索

`sort` 四值映射见 `lib/market/query.js` 的 `SORT_PARAMS`（`recommended` 默认 `score desc`、`updated` `updated_at desc`、`downloads`、`stars`），三档共用一张表。`updated` 不做跨页归并，页内 `sortByUpdatedDesc` 只把 `updatedAt: null` 挪到页尾；`updatedAt` 不上屏。`paged` 分裂不特殊处理，客户端只看 `next === null`。分类表三档共用，滤 `pay-skill`；`caps.categories` 恒 `true`。一次 `list` 上游 1 请求；`bootstrap` 冷缓存算被问那一档（分类表 + 按 scope 计数），10 分钟内 0。

### 图标管道

两段式，**任何列表路径都不许等第二段**：列表条目自带绝对 `https` 的 `iconUrl` 直接用；已安装行只有 `_meta.json` 身份，走 `POST /market/icons` 按身份补图与标题（SkillHub 每条一次 detail、ClawHub 一条 `keyword=<slug>` 列表双匹配）。并发 6、整批 6s、单条 5s、正向 10min / 负向 60s 缓存，四个有界 LRU（各 1000 条，namespace 条目 10 分钟 TTL）；失败只让该条 `null`、绝不抛。图标代理路由已退役，没有第三段。

### 版本列表

`versions` 端点为 `GET /api/v1/skills/<slug>/versions?namespace=<ns>[&source=clawhub]`，`namespace` 由 `resolveRef` 给（SkillHub 零额外请求；ClawHub 首次双匹配、之后命中 `namespaceCache`）。服务端**不缓存**（否则「重新检查」在 TTL 内说谎），客户端 10 分钟 TTL 另算。

归一：只留 `{version, publishedAt}`（`publishedAt` = 上游 `createdAt`，不可解析 `null`，不补 `0`/`now`）；丢弃空 version、重复保第一、保留前 50（`VERSIONS_LIMIT`），`total` 记上游原始条数，`latest` 取首条，空则 `null`。不排序不过滤；`changelog`/`versionId`/`securityReports` 不下发。`Array.isArray(body.versions)` 不成立 ⇒ `502 E_SOURCE_BAD_RESPONSE`。

`versions` 解析成功后若磁盘 `publisherId` 为空，按 `local:<name>` 锁回写 `_meta.json` 与台账：只填空、不改版本/名字/其它文件、响应先写失败不影响响应、软链与只读跳过、幂等；回写前用磁盘 `_meta.json` 的 `ownerHandle` 与请求的 `owner` 或 `resolvedOwner` 认人。`market/icons` 不做回写。

## 市场路由语义

### 列表与计数查询

`market/bootstrap` 按 scope 算分类与计数；`market/list` 按 scope、keyword、category、sort、cursor 返回 `SourcePage`；`market/installed` 返回已安装列表与 `claims`/`claimsById` 两张认领表（`source:slug`、`publisherId:slug`）。
`market/detail` 的 `overview` 优先 `hasOverview === true` 的短稿（`url` 须过 COS 白名单），回落 `lang=zh` 译本 → 作者原文 → `summary`；`declaredName` 从作者原文读，`nameValid === false` 时 `installTo` 等于 `skillsRoot`。

### 参数白名单与 URL 拼接

`owner`/`slug`/`version` 过正则且不含 `..`，见「单一上游与镜像边界」七条。所有上游调用都经 `ORIGIN` 断言与 `searchParams.set`，禁止字符串拼接。

### 图标的双源分发

`market/icons` 按 `source` 分组并行，按 `items` 原序写入 `{icons, names}` 同键图；单源失败只让该源条目 `null`、整批仍 `200`。每条 `source` 优先、缺省用顶层 `source`（兼容旧页面），两者都缺 `400 E_BAD_QUERY`；每源每批 12 是客户端选批口径，服务端认合计 ≤ 24。

### 版本查询的回写副作用

见「版本列表」末段：只填空 `publisherId`、按 `local:<name>` 加锁、响应先写、失败不影响响应。

### 覆盖安装的前置校验

P0–P7 顺序不可换：
- P0 `parseUpdateBody` 白名单 → P1 按 `name` **重新扫描**定位行（`404 E_NOT_FOUND`）→ P2 软链 `409 E_SYMLINK_READONLY` → P3 `row.path !== path` `409 E_STALE_PATH`（`path` 是 `skillFile`，由 Host 拼、浏览器原样回传）→ P4 越界 `409 E_NOT_WRITABLE`。
- P5 `_meta.json` 的 `source` 与 `slug` 与请求逐字相等、`ownerHandle` 允许不等（漂移），否则 `409 E_NOT_MARKET_INSTALLED`；判据用 `lib/market/identity.js` 的 `sameSkill`，**不比较稳定 id**（请求体不许带身份字段，Host 自取 id 只能排在 `plan()` 之后，且认领会改写 id）。
- P6 `row.version === version` `409 E_ALREADY_UP_TO_DATE`（只比相等不排序）→ P7 共用写锁表，update 持 `local:<name>`、install 持 `source:owner:slug` → `429 E_INSTALL_BUSY`。

## 安装链路

### 安装阶段与失败码

实现拆为 `install.js`（装配/锁）、`install-fetch.js`（取包校验）、`install-stage.js`（`stagePackage()` 共用暂存）、`install-swap.js`（落位交换回滚）。I0–I13 与本地添加 S0–S12 是独立编号，不混读：

| 阶段 | 动作 | 失败 → 码 |
| --- | --- | --- |
| I0 入参 | `source/owner/slug/version` 过白名单，`source` 在注册表 | `400 E_BAD_QUERY` |
| I1 互斥 | 写锁 `source:owner:slug`，同 key 或全局满 2 立即拒 | `429 E_INSTALL_BUSY` |
| I2 解析 | `plan()` 定版本、包形态、清单；包内 `_meta.json` 版本与请求不符即拒 | `502/503/504` / `422 E_PACKAGE_INVALID` |
| I3 清单 | `GET …/files`，仅 `files` 形态 | `502 E_DOWNLOAD_FAILED` / `422 E_PACKAGE_INVALID` |
| I4 取 `SKILL.md` | 只下此文件，比 `size`/`sha256`（`null` 时只比 `size`） | `502 E_DOWNLOAD_FAILED` / `422 E_PACKAGE_INVALID` |
| I5 名字 | `parseFrontmatter().name` trim 后过 `isSkillName` | `422 E_SKILL_NAME_INVALID`（不改名不顶替） |
| I6 冲突 | `lstat(skillsRoot/<name>)` 存在即拒；台账有记录但目录不存在允许 | `409 E_ALREADY_INSTALLED` |
| I7 临时目录 | `.skc-install-<pid>-<rand6>`（点开头，扫描层跳过） | `500 E_INSTALL_IO` |
| I8 写其余文件 | 4 并发，`isSafeRelativePath` → `wx` → 写 → `fsync` → 比 `size`/摘要 | `422 E_PACKAGE_INVALID` / `500 E_INSTALL_IO` |
| I9 元数据 | `_meta.json` 一层平铺 `schemaVersion: 2` 八键，其余上游键原样保留；`publisherId` 取 `plan()` | `500 E_INSTALL_IO` |
| I10 fsync | 目录 fsync（best-effort） | —— |
| I11 原子落位 | `mkdir` 占位 → `rename` → `fsync(skillsRoot)` | `409 E_ALREADY_INSTALLED` / `500 E_INSTALL_IO` |
| I12 回读 | 读 `SKILL.md` 断言 `name`、`_meta.json` 断言 `source`；失败删落位目录 | `500 E_INSTALL_IO` |
| I13 台账 | 自有台账追加一条（`installedAt` epoch 毫秒），**目录不回滚** | `500 E_INSTALL_IO` |

**刻意顺序**：回读（I12）在写台账（I13）之前；台账写失败是唯一允许「目录在、台账不在」的窗口。包闸三态：空清单 / 无 `SKILL.md` / 路径不安全（含重复路径、逃逸临时目录）一律 `422 E_PACKAGE_INVALID`；清单 `files` 不是数组属上游违约 `502 E_SOURCE_BAD_RESPONSE`。绝不执行包内任何文件、不跟随包内软链、不写包外路径。`stagePackage()` 私有收口与 `finally` 清理保证失败时临时目录必删。

### 覆盖安装与回滚

`lib/market/install.js` 的 `update(ref, target)` 与 `install()` 共用锁表但持目录键 `local:<name>`，与 remove/backfill 共享目录槽；owner 漂移不改变任何阶段（请求里的 `owner` 已是当前 handle，不参与 U2 判据）。

| 阶段 | 动作 | 失败 → 码 |
| --- | --- | --- |
| U1 计划 | `source.plan()` 定版本与清单，空清单/无 `SKILL.md` 拒 | `502/503/504` / `422 E_PACKAGE_INVALID` |
| U2 预取 + 声明名 | 只下 `SKILL.md` 比 `size`/`sha256`；声明名过 `isSkillName` **且逐字等于现有目录名** | `422 E_SKILL_NAME_INVALID` / `E_SKILL_NAME_MISMATCH` / `502 E_DOWNLOAD_FAILED` |
| U3 暂存 | `.skc-update-<pid>-<rand6>`，逐文件 `writePackageFile`（4 并发） | `422 E_PACKAGE_INVALID` / `500 E_INSTALL_IO` |
| U4 元数据 | `writeMeta` 只写自己的键；`publisherId` 取 `plan()` | `500 E_INSTALL_IO` |
| U5 启用状态搬运 | 读旧 `disableModelInvocation`，经 `lib/frontmatter.js` 写到新包暂存字节 | `500 E_INSTALL_IO` |
| U6 交换前回读 | 暂存 `SKILL.md` 的 `name` 与启用状态、`_meta.json` 六字段与保留上游键核对 | `500 E_INSTALL_IO` |
| U7 原子交换 | `rename(target, .skc-backup-*)` → `rename(temp, target)` → `syncDirectory` | `500 E_INSTALL_IO` / `E_UPDATE_RESTORED` / `E_UPDATE_LOST` |
| U8 落位回读 | `verifyLanded(target, name, sourceId)` | `E_UPDATE_RESTORED` / `E_UPDATE_LOST` |
| U9 台账 | `store.append()`，同名覆盖，**不回滚目录** | `500 E_UPDATE_UNCONFIRMED` |
| U10 收尾 | `rm(backup)`，失败只记日志 | —— |

两次 rename 保证交换窗口磁盘永远存在一个完整目录。动手前失败一律 `E_INSTALL_IO` 或上游码；动过后三码区分「回滚成功旧版完整」（`E_UPDATE_RESTORED`）、「目录不在、旧版在 `.skc-backup-*`」（`E_UPDATE_LOST`）、「新版完整但台账旧」（`E_UPDATE_UNCONFIRMED`）。备份不自动回灌（进程恰在 U7① 与 U7② 之间被杀时从市场重装即可）。

### 台账与来源元数据

`_meta.json` 一层平铺、`schemaVersion: 2` 八键（`schemaVersion`/`source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt` epoch 毫秒），上游数值 `ownerId`、`publishedAt` 与未知键原样只读、不生成 `_meta.upstream.json`；自有台账 `$DSH_HOME/dsh-skill-panel/installed.json` 为 `{version: 2, installs: [{source, publisherId, ownerHandle, slug, name, version, installedAt, files, bytes}]}`。

## 决策与边界

- 显示层自有（英文分类名取 `nameEn`、计数后缀跟界面语言），数据层以站点取值表达式为真源；卡片 chip 取 `subCategories[].name`，分类名英文走 `nameEn → name → key`，其余走 `name → nameEn → key`。
- 不做本地收藏、自定义源、zip、「不限 API Key」过滤、SSH/非 github.com/tarball/带凭据 URL、「本会话正在使用」守卫、源启停占位 UI；不采用宿主更新四项分支（技能包无 peer/bundle/预发布/弃用）；平台引导不写「重启 DSH 才能看到上游」；要最新版去官网；`E_SKILL_NAME_INVALID` 不改名、不用 slug 顶替。

## 验收

`npm test`；`test/unit/market-install.test.mjs` 守安装阶段、不留半成品与回滚，`test/unit/market-upstream.test.mjs` 守字节上限，`test/unit/market-clawhub-mirror.test.mjs` 守镜像单源三链路，`test/unit/market-errors.test.mjs` 守 `MARKET_STATUS`，`test/routes/market-routes.test.mjs` 守路由语义。
