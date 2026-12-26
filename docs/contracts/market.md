# 源适配器与市场数据流

> 类型：契约
> 读者：加改市场源适配器、上游调用、归一化、图标管道，或改市场页视觉刻度的人
> 真源：`lib/market/` 下的模块与 `src/client/domains/market/**` 的实际导出
> 更新触发：加删源适配器、改上游调用、归一化、图标管道、版本列表，或改市场刻度时，同步改 §7 / 附录 F
> 规模上限：300

2026-11-29 拆分：§7.11（覆盖安装）迁入 `docs/contracts/market-install.md`，附录 G（市场半部文件清单）迁入 `docs/contracts/file-map.md`，编号不变。

本文只写市场面（Host 的 `lib/market/**` 与 Client 的 `domains/market/` 组件）的读侧契约。路由表与市场错误码在 `docs/contracts/market-routes.md` §3.7 / §8.6；安装与覆盖安装的算法在 `docs/contracts/market-install.md`；类型与归一化在 `docs/contracts/market-data.md` §3.8；调用顺序在 `docs/contracts/flows.md` §4.5 与 `docs/contracts/flows-write.md` §4.6。

## 范围

市场面的读侧：源适配器契约与四条铁律（§7.1）、三个 scope 的能力对照（§7.2）、加第三个源要动哪几行（§7.3）、归一化字段表与「缺 = null」不变式（§7.4）、图标管道（§7.5）、已退役的收藏（§7.7 只留标题锚点）、镜像单源（§7.8）、三条轴（§7.9）、版本列表（§7.10），以及市场页的视觉刻度（附录 F）。

市场面只连一个 origin：`https://api.skillhub.cn`。浏览器不直连上游（SkillHub 的列表响应没有 `access-control-allow-origin`），一切网络都在 Host 侧的 `lib/market/upstream.js`。

## 条款

### 7 源适配器与市场数据流

#### 7.1 `MarketSource` 契约与四条铁律

```js
/**
 * @typedef {Object} SourceCaps
 * @property {boolean} search       支持关键词检索
 * @property {boolean} paged        list/search 能返回下一页
 * @property {boolean} categories   有稳定分类表
 * @property {'files'|'zip'} package 取包形态：逐文件下载，还是整包 zip
 *   （两源当前都是 'files'：整包 zip 分支已不存在，实现模块一并删除；
 *   联合类型只为类型对齐保留 —— 接入 zip 源时须另立一条契约，不改本字段语义）
 */

/**
 * @typedef {Object} MarketSource
 * @property {string} id                      'skillhub' | 'clawhub'（来源筛选项的机器值）
 * @property {string} labelKey                 'market.source.<id>'（文案只在 locale 里）
 * @property {SourceCaps} caps
 * @property {(q: ListQuery, io: UpstreamIo) => Promise<SourcePage>} list
 * @property {(q: ListQuery, io: UpstreamIo) => Promise<SourcePage>} search
 * @property {(ref: ItemRef, io: UpstreamIo) => Promise<MarketDetail>} detail
 * @property {(ref: ItemRef, io: UpstreamIo) => Promise<SourcePlan>} plan
 * @property {(plan: SourcePlan, path: string, io: UpstreamIo) => Promise<Buffer>} fetchFile
 * @property {(ref: ItemRef, io: UpstreamIo) => Promise<{namespace: string, latest: string|null,
 *   versions: {version: string, publishedAt: number|null}[], total: number}>} versions
 *   // 版本列表（新的在前、不排序不过滤、保留前 50 条）；**不是可选能力**，两源都必有。见 §7.10
 * @property {(io: UpstreamIo, options: {now: () => number, refresh?: boolean}) => Promise<{items: Category[]}>} [categories]
 * @property {(io: UpstreamIo, options: {now: () => number, refresh?: boolean}) => Promise<{counts: Record<string, number|null>, total: number|null, ok: boolean}>} [counts]
 * @property {(refs: {owner: string, slug: string}[], io: UpstreamIo, options: {now?: () => number}) =>
 *   Promise<{icons: Record<string, string|null>, names: Record<string, string|null>}>} [icons]
 *   // 批量图标与上游标题：两图同键（`sourceId:owner:slug`）、同序；值分别是 MarketItem.iconUrl 的编码与上游 displayName
 */
```

`ListQuery` = `{limit, cursor, sort, category, keyword}`，其中 `cursor` 是**已解码**的我们自己的对象（见 §7.2 的游标形状），`null` 表示第一页。`ItemRef` = `{owner, slug, version|null}`。

四条铁律（破一条就会在「加第三个源」时漏东西）：

1. **适配器不碰 `fetch`、不碰文件系统、不碰时钟。** 网络只经注入的 `io`（`{getJson, getBytes}`，由 `lib/market/upstream.js` 的 `createUpstream()` 产出），时间只经 `options.now`（`categories` / `counts` / `icons` 三个可选方法都收它，缺省回落 `Date.now`，测试可注入假时钟）。QA 用假 `io` 就能跑通整条链路，不必起服务器。
2. **适配器只输出归一化后的形状，字段兜底统一在 `normalize.js`。** 每个适配器只提供 `toItem` 需要的映射；跨源字段一律由 `lib/market/normalize.js` 兜底（缺字段 = `null`，绝不写 `0`/`''` 假装有值）。
3. **适配器不知道「来源筛选」「跨源合并顺序」「分页大小」。** 它只接受 `ListQuery` 并返回 `{items, next, total}`；`next` 是它自己的不透明游标（`null` = 没有下一页）。
4. **安装只认清单。** `plan()` 返回的 `files[{path, size, sha256|null}]` 是唯一合法的取文件集合；客户端永远不传文件路径，`install` 的请求体只有 `{source, owner, slug, version}`。

上游超时是**两段式**（`lib/market/upstream.js`）：**连接预算**管「拿到可用通道」为止——https 下以 TLS 握手完成（`secureConnect`）为界，不是 TCP `connect`，否则一个接受连接却卡在握手的服务端会一路拖到总时限才失败；**总时限**管整个响应读完。两者各自映射到 `E_SOURCE_TIMEOUT`，报错文案分别写「connect timed out after N ms」与「no complete response within N ms」。

#### 7.2 三个 scope 的能力对照、游标与 sort 映射

| 能力 | `all`（默认） | `skillhub` | `clawhub` |
| --- | --- | --- | --- |
| `list` | `GET /api/skills?page&pageSize&sortBy&order`（**不带 `source`** = 站点的「所有来源」，实测 224,219） | 同端点 + `source=community`（实测 160,838，**含 `enterprise`**） | 同端点 + `source=clawhub`（实测 63,381） |
| `search` | 同一端点 + `keyword=` | 同一端点 + `keyword=` | 同一端点 + `keyword=` |
| 游标形状 | `{page: number}`（1 起） | 同上（三档共用 `query.js` 的 `pageOf`） | 同上 |
| `detail` | `GET /api/v1/skills/<slug>?namespace=&version=` + 清单 + `SKILL.md`（**身份按行判定**，与 scope 无关；见 §7.9） | 同左（`namespace` = 行的 `namespace.handle`） | 同左，`namespace` 由一次 `keyword=<slug>` 的列表查询按 `slug`+`upstream_owner_login` 双匹配解析（**不猜前缀**；评分也用那一行补，见 §7.8） |
| `plan` / `fetchFile` | `GET …/files?namespace=&version=` + `GET …/file?path=`（302 → COS，见 `docs/contracts/market-routes.md` §3.7.3 第 4 条） | 同左 | 同左（version 由镜像 detail 解析；清单无 `SKILL.md` ⇒ `E_PACKAGE_INVALID`） |
| `categories` | `GET /api/v1/categories`（不带 `source`），滤 `pay-skill`，10 分钟内存缓存 | 同一张表 | 同一张表（`caps.categories` 恒 `true`） |
| `caps` | `{search:true, paged:true, categories:true, package:'files'}` | 同左 | 同左 |
| `total` | `data.total`（实测 224,219） | `data.total`（实测 160,838） | `data.total`（实测 63,381） |
| 图标 | `iconUrl`：实测前 `100` 个条目约 **八成**有图（COS 的 `/skill-icons/uploads/…` 与 `cloudcache.tencent-cloud.com` 的 `other_external_resource/…` **两者都是该技能自己的图**），其余为空 ⇒ **绝对 `https:` 即接受，不做 host/path 白名单**；列表阶段直接带出 | **镜像列表行的 `iconUrl`（cloudcache 的绝对 `https:`，与 SkillHub 同一判据）**；`icons()` 只服务已安装行（§7.5） |
| 图标补齐 | 市场列表**自带** `iconUrl`；已安装行只有身份 ⇒ 走一次 detail 单查（§7.5） | 市场列表**自带** `iconUrl`；已安装行 ⇒ 每条一次 `keyword=<slug>` 列表查询（§7.5、§7.8） |
| 计数 | **每个 scope 各算各的**：13 次 `GET /api/skills?page=1&pageSize=1(&category=)[&source=]` 取 `data.total`（12 分类 + 1 个「全部」），并发 6、单项 6s、整体 10s、10 分钟缓存，**缓存 key = `sourceParam`（`all` 用空串）**；同一分类三档数字天然不同（`ai-agent` → 23,193 / 10,145 / 13,048），共用一份必有一处是假的。**每个 `count` 是该过滤条件的独立总数，不保证 12 类相加等于 `total`**（一条技能可归属多个分类），界面不得用「合计」校验它 | 同左，`source=community` | 同左，`source=clawhub` |
| 一次 `list` 的上游请求数 | 1 | 1 | 1 |
| 一次 `POST icons` 的上游请求数 | 每条一次 detail（**不带 `version`**，实测 0.26s）或一次列表查询，并发 6、6s 整批 | 同左（detail） | 同左（列表查询，行同时带图与标题） |
| 一次 `detail` 的上游请求数 | **3–4**（详情 + 清单 + `SKILL.md`，`contentZhAvailable` 为真时多一次 `lang=zh`）；`hasOverview` 为真且有短稿再 **+2** ⇒ **5**，短稿读不到而回落译本时最多 **6**（见 §7.8 硬规矩 5） | 同左 | **4–5**（多一次解析 namespace）；有短稿 **6**、回落最多 **7** |
| 一次 `bootstrap?source=<scope>` 的上游请求数 | 冷缓存 **14**（分类表 1 + 计数 13），10 分钟内 0；**只算被问的那一档** | 同左 | 同左 |

sort 映射（`sort` 四个值，路由层已白名单化；**默认仍是 `recommended`**，即站点的 `score`）：

| `sort` | 三档共用一张表（`query.js` 的 `SORT_PARAMS` 一处定义） |
| --- | --- |
| `recommended`（默认，显示「默认排序」） | `sortBy=score&order=desc` |
| `updated` | `sortBy=updated_at&order=desc`（页内再按 `updatedAt` 降序） |
| `downloads`（显示「下载量」） | `sortBy=downloads&order=desc` |
| `stars`（显示「收藏量」） | `sortBy=stars&order=desc` |

**`updated` 不做跨页边界归并**：排序由上游 `sortBy=updated_at&order=desc` 决定，服务端那一页本身就是全局有序的；客户端只按页码翻页（不是 keyset，不会重复取到同一条），`sortByUpdatedDesc` 在页内只做一件事——把 `updatedAt: null` 的条目挪到页尾。即使跨页边界出现错序也不可感知：`updatedAt` 按 §7.4 的约定**不上屏**。

**`paged` 的分裂不特殊处理**：clawhub 的 list 与 search **都能翻页**（镜像同一端点），统一由「本次 `next` 是否为 `null`」表达；客户端只问一句「还有 next 吗」，不读 `caps.paged`。

**三个 scope 都有分类表**（同一张：**12 类**——上游 `/api/v1/categories` 给 13 个 key，商业档 `pay-skill` 被 `HIDDEN_CATEGORIES` 滤掉；表本身不带 `source`），计数按 scope 各自算；`caps.categories` 恒 `true`，chips 行恒渲染（三个 scope 都如此）。

**声明名为什么是硬约束**：安装目录名取包内 `SKILL.md` 的 `name`，而宿主的技能加载器用 `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`（`EX/dsh-skill/lib/index.js`，与 `lib/names.js` 的 `isSkillName` 同一文法）判定一个目录能不能成为技能。声明 `Design` 的包即使被强行写进 `skills/`，宿主也不会加载它——所以 `422 E_SKILL_NAME_INVALID` 是**对齐宿主**，不是保守：改名或用 slug 顶替只会产出一个"看得见、永远不生效"的目录。

#### 7.3 加第三个源要动哪几行

| # | 动什么 | 量级 |
| --- | --- | --- |
| 1 | 在 `lib/market/sources/` 下新增一个 `<id>.js`：**配置** `createMirrorAdapter(config)`（`id` / `source` / 归一化 / `resolve` / `facts` / `caps` / `counts`），不用重写 HTTP 那半 | 单个文件，约 60–130 行 |
| 2 | `lib/market/sources/index.js` 的 `SOURCES` 数组加一项 | **1 行** |
| 3 | `locale/zh.json` 与 `locale/en.json` 各加一条 `market.source.<id>` | **1 键 × 2 文件** |
| 4 | （只在要加**筛选范围**时）`SCOPES` 加一项 + 一个文案键；`all` 这类跨身份的范围**永远不进 `SOURCES`**（它没有身份） | **1 行 + 1 键 × 2 文件** |
| 5 | 源的启停与排序（设置面）不做，也不预留占位 UI（只收内置源，理由见本节下文「自定义源不做」） | 0 |

**自定义源不做**：`SOURCES` 只收本仓库内置的适配器，没有「用户填一个源地址」的入口——浏览器半部不直连上游（`AGENTS.md` 硬约束 13），origin 由 `lib/market/upstream.js` 固定。加一个源的代价必须停在「仓库里加一个文件 + 一行注册」，而不是运行时可配置项：后者会把白名单、错误码、图标与详情链路全部变成需要用户自己保证的东西。

页面骨架、卡片渲染、合并逻辑、安装流程、路由**一行都不用改**：来源筛选项由 `market/bootstrap` 返回的 `sources[]`（三个 scope）渲染，`caps.categories` 恒 `true`，包形态由 `caps.package` 决定（两源都只给 `files` 形态，`install.js` 只走清单那条路）。

#### 7.4 归一化字段表与「缺 = null」不变式

`MarketItem`（`market/list` 与 `market/detail` 的渲染输入，也是去重键的来源）：

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `sourceId` | 本地算（**按行折叠**） | `community`/`enterprise` → `skillhub`，`clawhub` → `clawhub`，缺/不认识 ⇒ **丢条目**（`fromMirrorRow`）；它是 `marketKeyOf`、图标缓存与已安装 `_meta.source` 的键，**跨 scope 必须逐字相同**（§7.9） |
| `id` | 本地算 | `${sourceId}:${owner}:${slug}`，去重键与 React key（上游 id 两源不通用） |
| `owner` | 上游 | SkillHub `namespace.handle`（实测含下划线）／ClawHub **镜像行的 `upstream_owner_login`**（原生 handle；缺则剥 `clawhub_` 前缀，剥不出来整条丢弃，见 §7.8）。这是**当前 handle**，是请求参数、`id` 与三处缓存键的组成部分 |
| `publisherId` | 上游 | 发布者的**稳定 id**，由 `publisherIdOf(raw)` 一处取值：SkillHub 行取 `namespace.displayName`（`user_…` / `org-…`）；ClawHub 行取 `upstream_owner_login`（原生 login，认领前后都不变），缺才回落 `displayName`；两处都没有 ⇒ `null`。**不进任何键**，只给卡片认领（`claimsById`）与写路径落盘用 |
| `slug` | 上游 | 两源的 `slug`；ClawHub 为空即**丢弃该条**（拼不出身份就装不上） |
| `displayName` | 上游 | `name`／`displayName`；缺则回落 `slug`，再缺为空串 |
| `iconUrl` | 上游 / 本地算 | 绝对 `https:` 或 `null`；形态判定（不做 host/path 白名单、`http:` 与相对路径归 `null`）与降级（缺值 / 加载失败都回落首字母，破图由 `onError` 兜住）见 `docs/contracts/market-data.md` §3.8.1 第 4 条 |
| `summary` | 上游 | 折叠成一行、≤ 400 字符（超长截断）的**单字符串**；两槽位的形状与取值顺序见 `docs/contracts/market-data.md` §3.8.1 第 2 条，为什么本地化优先见本文件「`summary` 为什么本地化优先」那一段 |
| `author` | 上游 | 四级回落，**与站点同一顺序**（站点 `skillAuthor` 取 `publisher?.name`，否则 `ownerName`；详情状态卡取 `publisher?.name`，否则 `owner.displayName`）：`publisher.name`（仅 enterprise 行有 `publisher`）→ 列表 `ownerName` / 详情 `owner.displayName` → `namespace.displayName` → `namespace.handle` |
| `version` | 上游 | **缺失如实为 `null`**。ClawHub 卡片用列表行的 `version` 过 `versionLike()`（像 id 的串 ⇒ `null`）；**卡片 / 详情 / 安装三处都取镜像口径**，代价是可能滞后上游真最新（`decisions.md` 附录 N 的 N-10） |
| `downloads` | 上游 | SkillHub `downloads`／ClawHub **镜像 `downloads`**（口径见 §7.8 第 2 条）；缺失 `null` |
| `saves` | 上游 | SkillHub `stars`（小整数，实测 37 / 99 / 158）／ClawHub **镜像 `stars`**（同一列，不另立字段）。**卡片把它显示成「收藏」**——这是上游的收藏数；缺失 `null`，绝不补 `0`，上游真给 `0` 就显示 `0` |
| `score` | 上游 | SkillHub `score`（0–100000 连续分，实测 `95757.41562195931`）／ClawHub **镜像 `score`**（同口径）。**只作原料**：卡上的 4.0–5.0 是客户端 `ratingOf()` 的折算，Host 不解释、不格式化 |
| `tags` | 上游 | **`string[]`，≤ 3 条、单条 ≤ 24 字符**；两源都取 `subCategories[].name`（保留大小写，中文分类名照用）；不保证有 ⇒ **`[]`**（列表型字段的缺值是空数组，不是 `null`） |
| `updatedAt` | 上游 | epoch 毫秒，**只用于排序，不上屏**。详情链是 `latestVersion.createdAt`（版本发布时间，与站点语义一致）→ `skill.updatedAt`；**下划线的 `updated_at` 只存在于列表行**，详情体里没有这一格 |
| `category` | 上游 | 两源都有：SkillHub 自带；ClawHub 来自镜像（详情端点没有，由适配器那次覆盖补上，见 §7.8） |
| `packageKind` | 本地算 | 来自 `caps.package`，决定详情页「文件」从哪来 |

**`summary` 为什么本地化优先**：站点自己的前端按 `description_zh || description`、`summary_zh || summary` 取值（实测其产物 bundle），本插件跟同一条顺序，不另立一套（两槽位的形状与取值链见 `docs/contracts/market-data.md` §3.8.1 第 2 条）。中文槽位是**始终填满**的那一个：2026-11-21 复算（口径：三 scope 各 200 行、按 `score` 降序、按 `source`+`namespace`+`slug` 去重得 400 行）里 `description_zh` 非空 400、`description` 非空 388（12 行空的全在 community），`description_en` 这个键不存在（0 行）；只读原文会让 `ppt-generator-skill` 这类卡片的描述行整段不渲染，详情路径同一条也是 `summary` 空、`summary_zh` 有值。详情侧的 `summary_zh` 在 enterprise 的样本行里实测会空（那几行的 `summary` 本身已是中文），所以链尾保留 `summary` 不删。代价写明：两槽位措辞不同者 208/400 ≈ 52%，**改序会让这 52% 的卡片显示另一段文字**（中文槽位更短、更接近站点上那一句；连续三次抽样均得 208，同分行在两次请求间的次序会浮动，故百分比只记到「过半」这一档）；反向个案也在（`han-deck-context` 的 `description_zh` 是英文、原文才是中文），这类行只能跟上游走。`MarketItem.summary` 是**单字符串**（形状见 `docs/contracts/market-data.md` §3.8.1 第 2 条），Host 侧也没有 locale——所以上屏用哪一句只由取值链决定，界面语言不参与；要按语言挑字段就得改数据形状（`MarketItem` 加字段），本仓不做这个改动。

**站点读法与本站的未对齐处（逐条记录：①②④⑤ 有意不改，③ 已按用户裁决接上）**：① 卡片那颗 chip 站点取 `category`（分类表的 `name`），本站取 `subCategories[].name`（本表 `tags`）——要对齐是前端的呈现选择，不动取值链；② 来源徽标站点按 `claim_state === 'claimed'`（缺该键时看 `verified`）把 ClawHub 行标成 SkillHub（clawhub 样本 200 行里 3 行），而本站 `sourceId` 同时是去重键、图标键与安装路由，只改徽标会拆坏身份；③ **概览两条通道都已接（2026-11-27 用户裁决「与上游保持一致」）**：站点原文是 `TabOverview = skill.hasOverview ? CustomOverview : SkillFileOverview`，本站照此——`skill.hasOverview === true` 时先读 `/api/v1/skills/<slug>/overview`，正文不在 `content`（实测恒为空）而在该应答的 `url` 指向的 COS 对象里，**该 `url` 只在过既有 COS 白名单时才跟随**（不放宽）；拿到非空正文即用它，`/overview` 失败、无 `url`、`url` 未过白名单、正文为空时依次回落 `lang=zh` 译本 → 作者原文 → `summary`（见 `MarketDetail` 的 `overview` 与 §7.8 第 5 条），所有失败吸收成回落、不向上抛；④ 徽标与评分站点读 `labels`（`pricing_type` / `requires_api_key`）、`publisher.verified`、`securityReports.keen/sanbu.status`，评分读评测接口（`calcTotalScore` 五维均值）；本站这些键都不读，评分由 `score` 折算。⑤ **分类名：站点自己只读 `name`**（`nameEn` 只写不读，站点 bundle 里连「Office Efficiency」都 0 命中，i18n 词典也没有分类名），**本站英文界面取 `nameEn`**——`en` 走 `nameEn → name → key`，其余语言走 `name → nameEn → key`；上游 13 项分类全带真英文名（`办公效率 → Office Efficiency`、`开发编程 → Development`）。这是**本站有意偏离**（2026-11-27 用户裁决「英文界面分类名要显示英文」），语言取自宿主 `ctx.locale.getLocale().active` 并跟随 `subscribe`，不是按请求或按条目挑字段。另：`installs` 站点只在排序参数里出现，任何界面都不显示（本站不读，不算漏）。这条分界的口径裁决（数据层跟站点、显示层跟产品）见 `docs/contracts/decisions.md` 附录 B 的 AB 组。

`MarketDetail`（`market/detail` 的 `data`）：`item`（上表）、`overview`（`stripFrontmatter` 后的正文，≤ 8000 字符。**取哪一份**：`skill.hasOverview === true` 时先取 `GET /api/v1/skills/<slug>/overview?namespace=` 并按应答的 `url` 取短稿（上段 ③ 的次序与白名单）；短稿拿不到（请求失败 / 无 `url` / `url` 未过白名单 / 正文为空）则回落到 `contentZhAvailable === true` 的 `GET /api/v1/skills/<slug>/file?path=SKILL.md&lang=zh`（302 → `<version>/skill_zh.md`，平台中文译本），再取不到（404 / 空正文）或该标志缺失、不是 boolean 时用作者原文 `SKILL.md`，三份都空时回落 `summary`；`lang` 只是**读数开关**，`declaredName` 恒从作者原文的 frontmatter 读，安装取件（`fetchFile`）永不带 `lang`）、`declaredName`（`parseFrontmatter(<作者原文 SKILL.md>).name`，不合规也原样给出）、`nameValid`（`isSkillName(declaredName)`）、`installTo`（`nameValid ? join(skillsRoot, declaredName) : skillsRoot`，由路由补，适配器不碰磁盘）、`files[{path, size}]`（按清单顺序，`sha256` 不下发）、`filesComplete`（`files` 形态恒 `true`；zip 读不全的 `false` 分支不存在（zip 读取模块已随之一并删除），客户端的既有分支保留不动）。

`SourcePage`（`list`/`search` 的返回）：`{items: MarketItem[], next: string|null, total: number|null}`。`next` 是 `encodeCursor()` 产出的不透明串，客户端原样回传。

**不变式（逐条可断言）**：

1. 「缺 = null」与「不上屏时间」以 `docs/contracts/market-data.md` §3.8.1 的那一组逐条不变式为唯一真源（哪些字段不许补值、`tags` 的缺值、`id` 唯一性、`overview` 与时间的规则都在那里），本节不复述；本面只多一句：确认弹窗的事实表同样不上屏任何时间。
2. `files` 里 `path` 一律通过 `isSafeRelativePath`；`path` 与 `size` 是详情页唯一需要的两项。

#### 7.5 图标管道（两段式，列表永不等补齐）

图标分两段拿，**任何列表路径都不许等第二段**：

1. **随列表拿**：两个源的列表条目都自带 `iconUrl`（SkillHub 是 COS/cloudcache 的绝对 `https`，ClawHub 是镜像同样是绝对 `https`），直接用，零额外请求。
2. **已安装行按身份查**：已安装行手上只有 `_meta.json` 的身份（`Row.upstream`），没有市场列表载荷，所以 `POST /market/icons` 是它唯一的补图通道：SkillHub 每条一次 detail（`namespace=<owner>`，实测 0.26s），ClawHub 每条一次 `keyword=<slug>` 的列表查询（按 `slug` + `upstream_owner_login` 双匹配取那一行）。并发 6、整批 6s、单条 5s、正向 10min / 负向 60s 缓存，键 `<sourceId>:<owner>:<slug>`；**四个内存缓存都是有界 LRU（各 1000 条），namespace 条目带 10 分钟 TTL**（`lib/shared/bounded-cache.js`；`cacheLimit` 是测试接缝）；失败只让该条 `null`，**绝不抛**。

**没有第三段**：两张图标代理路由（`market/lucide` #10 与 `market/clawhub-icon` #12）与它们的上游 `clawhub.ai` 都已不存在——镜像给的是可直连的绝对 `https`，`<img>` 能画，不需要本机转发。

#### 7.7 收藏（已退役）

本标题只作历史锚点。本地收藏曾由自有文件 `$DSH_HOME/dsh-skill-panel/favorites.json` 承载；2026-12-20（阶段 A）正式全链路退役：收藏存储、写路由、`bootstrap` 的 `favorites` / `favoritesOk` 两键、两个 `error.E_FAVORITE_*` 码与文案、前端状态一并删除（决策见 `docs/contracts/decisions.md` 附录 L 的 L-5）。卡片上的「收藏 N」仍是上游 `saves`（§7.4），与本功能无关。

#### 7.8 ClawHub 全部走 SkillHub 镜像（单源）

ClawHub 的**目录、详情、安装包**三条链路都由 SkillHub 的镜像接口提供（`api.skillhub.cn`），`clawhub.ai` 不再出现在任何代码路径上。两个源共用 `lib/market/sources/mirror.js` 的同一份实现，只差四个钩子：`source` 查询参数、列表行归一化、`namespace` 解析、图标事实来源（见 `docs/contracts/file-map.md` 附录 G）。

| 方法 | 端点（两源同形，ClawHub 多 `source=clawhub`） | 备注 |
| --- | --- | --- |
| `list` / `search` | `GET /api/skills?page&pageSize&sortBy&order&category&keyword[&source=]` | 同一端点带 `keyword` ⇒ 搜索也能翻页 |
| `detail` | `GET /api/v1/skills/<slug>?namespace=&version=` + `/files` + `/file?path=SKILL.md[&lang=zh]`；`skill.hasOverview` 为真时先加 `/overview` + 它 `url` 指的对象 | 概览优先作者短稿，取不到才读 `SKILL.md`（`contentZhAvailable` 为真时多取一次 `lang=zh`，见硬规矩 5） |
| `plan` / `fetchFile` | `GET /api/v1/skills/<slug>/files?namespace=&version=` + `/file?path=&namespace=&version=`（302 → COS） | `package: 'files'`，与 SkillHub 同一套安装链路 |

五条硬规矩（破一条就是事故或撒谎）：

1. **安装只认清单，四道闸都得在**：空清单 / 无 `SKILL.md` / 路径不安全（`..`、绝对路径、逃逸临时目录）/ 同一路径两次 ⇒ 一律 `E_PACKAGE_INVALID`（422），绝不许装出空壳目录。上游 `files` 不是数组属**上游违约**，报 `E_SOURCE_BAD_RESPONSE`（502）。`sha256` 为 `null` 时跳过校验（镜像目前不给）。
2. **`namespace` 不能猜**：认领过的 ClawHub namespace 没有 `clawhub_` 前缀（实测 `find-skills` 在 `indiv-guipi` 里）。`detail`/`plan` 先做**一次** `keyword=<slug>&pageSize=20&source=clawhub` 的列表查询，按 **`slug` 与 `upstream_owner_login` 同时相等**取第一条，读它的 `namespace.handle`；零命中报 `E_SOURCE_BAD_RESPONSE`（502）——**宁可不给详情，也不把别人的包装到自己名下**。**唯一的开口子只在两条读路由上**：`versions` 与图标事实在严格解析失败时，去掉 `upstream_owner_login` 这一半再查一次，由 `pickRow` 判——先看候选行的命名空间稳定 id（`namespace.displayName`，跨 source 的**精确**匹配、依据是同一发布者 + 同一 slug），没有才退回「候选集内唯一」（`docs/contracts/market-data.md` §3.8.2）；这不是按 slug 猜，页面原样交给判据、多条命中一律拒绝。`detail`/`install`/`plan` **一律不放宽**——更新能成功不是因为 `plan` 松了，而是因为请求里的 `owner` 已经是当前 handle，`plan` 的双匹配仍然逐字严格。
3. **`score` 只有列表有**：镜像 detail 的 `stats` 是 `{comments, downloads, installs, stars, versions}`。详情页的 `score` 用第 2 条那次查询的同一行补上（0 额外请求）；事实表不显示评分。
4. **`version` 三处同源**：卡片用列表行的版本、详情用 detail 的版本、安装用 `plan()` 解析的版本，全部来自镜像。代价是可能**滞后上游真最新**（`decisions.md` 附录 N 的 N-10）；一致性优先于新鲜度。
5. **`lang` 只给概览，永不进安装**：`lang=zh` 让 `/file` 改答 `<version>/skill_zh.md`（平台译文，**不在清单里**）。它只出现在 `detail` 的概览读数路径上（且仅在 `contentZhAvailable === true` 时），取不到就回落作者原文；安装走 `fetchFile`，签名里没有 `lang`，装进 `skills/<name>` 的永远是作者自己的文件。一次 `detail` 的上游请求数因此是 **3**（无中文）或 **4**（有中文）；`skill.hasOverview === true` 的短稿再 **+2**（`/overview` + 它 `url` 指的对象）⇒ **5**，短稿读不到而回落译本时最多 **6**；ClawHub 再加第 2 条那次解析（**4 / 5**，有短稿 **6 / 7**）。

**ClawHub 的分类与计数走同一条路**：`bootstrap?source=<scope>` 只算被问的那一档（14 次请求，与今天同一价钱），缓存按 `sourceParam` 分开（§7.9 第 3 条）；切 scope 才补算，首屏成本零回归。

**「不限 API Key」过滤不做**（站点有，用户明确排除，也不预留占位 UI；理由见 `docs/contracts/decisions.md` 附录 O-6）。

#### 7.9 三条轴：范围 / 身份 / 目录查询

筛选与请求里有三个**不同**的东西，混用就是错的：

| 轴 | 取值 | 出现在哪 | 谁决定 |
| --- | --- | --- | --- |
| **范围** scope | `all`（默认，= 站点「所有来源」）/ `skillhub` / `clawhub` | `market/list`、`market/bootstrap` 的 `?source=` | 用户的下拉选择 |
| **身份** `sourceId` | `skillhub` / `clawhub`（**两个，不含 `all`**） | `MarketItem.sourceId`、`marketKeyOf`、图标键、`market/detail`、`market/install` | **上游每一行的 `source` 字段**（按行折叠） |
| **目录查询** `sourceParam` | 不传 / `community` / `clawhub` | 只出现在上游 URL 里 | scope 映射 |

四条规矩：

1. **`all` 只属于范围轴**：它到不了 `detail`/`install`/`icons`（那三处的白名单只有两个身份 id，传 `all` 就是 `400 E_BAD_QUERY`）。
2. **身份按行折叠、只在一处**：`community`/`enterprise` → `skillhub`，`clawhub` → `clawhub`（`normalize.js` 的 `fromMirrorRow`）。折叠写两处 = 键空间漂移 = 装过的技能显示成未安装。
3. **计数按 scope 算、缓存按 `sourceParam` 存**（`all` 用空串）：三个 scope 的同一个分类计数天然不同（`ai-agent` → 23,193 / 10,145 / 13,048），共用一份必然有一处是假数字。
4. **任何让结果集合变化的输入（scope / category / sort / keyword）都必须清 `cursor` 与 `items`**：游标只有页码，不带筛选签名；跨筛选复用属于客户端 bug。

#### 7.10 版本列表 `versions(ref, io)`

- 端点 `GET /api/v1/skills/<slug>/versions?namespace=<ns>[&source=clawhub]`，`ORIGIN` 仍是唯一出口；`namespace` 由 `resolveRef` 给（SkillHub 的 owner 就是它，零额外请求；ClawHub 首次仍要那一次 `keyword=<slug>` 双匹配，之后命中 `namespaceCache`，条目 10 分钟 TTL，过期重解析），不猜前缀。
- **不缓存**（与 `latestVersion` 同档）：服务端缓存会让「重新检查」在一个 TTL 内说谎，而那正是用户点它的理由；10 分钟窗口在客户端（`docs/contracts/client.md` §3.10）。
- 归一在适配器内：只留 `{version, publishedAt}`（`publishedAt` = 上游 `createdAt`，过 `timestampOrNull`，不可解析 ⇒ `null`，**绝不补 0、也绝不补 now**）；`version` 不是非空字符串的条目丢弃，同一版本号出现两次保留第一次；保留前 **50** 条（`VERSIONS_LIMIT`），`total` 记上游本次返回的原始条数；`latest` = 首条版本，一条都没有时为 `null`。`changelog`/`versionId`/`securityReports` **不下发**（changelog 实测全是 `New version` 这类占位，上屏是噪声）。
- **不排序、不过滤**：上游新的在前就照发；预发布、降级、日期式版本号一条不筛——候选判据是客户端的「第一条」（`docs/contracts/installed-detail.md`），Host 半部不做任何版本比较。
- 形状：`Array.isArray(body.versions)` 不成立 ⇒ `502 E_SOURCE_BAD_RESPONSE`；上游 404（技能已下架）走 `io` 的既有映射，不新增码。类型见 `docs/contracts/market-data.md` §3.8.1；路由见 `docs/contracts/market-routes.md` §3.7.1 #15。

### 附录 F 市场视觉刻度

> **阶段 3（0.4.0-alpha.1 对齐）**：市场页签默认 **list**（0.4 Discover `.cards` / `.card` 行式刻度），可选 **grid** 保留原 `repeat(auto-fill, minmax(280px,1fr))` 三列网格（下方旧表保留作为 grid 口径）。容器 `.skc_tabPanel` 宽上限 1000px（960 + 2×20）居中，padding `20px 20px 48px`，内部 gap 16；工具栏 `.skc_marketToolbar` 为 `flex-wrap:wrap; align-items:center; gap:8px`，来源 / 排序 / 刷新均 `ghost/sm`、搜索容器 `flex:1; min-width:120px` 且输入高 32px、分类 chips gap 6；`.skc_marketViewSwitch` 右对齐，两个图标按钮带 `aria-pressed` / `aria-label` / Tooltip，偏好存独立键 `dsh.skill-panel.market-view`（仅 `'list'|'grid'`，默认 list，读写 try/catch，非法值回退 list）。
>
> **list 行（默认）**：`.skc_marketGrid` 为 `display:flex; flex-direction:column; gap:2px`；`.skc_marketRow` 为 `flex-direction:row; align-items:center; gap:14px; margin:0 -8px; padding:8px; border-radius:var(--dsw-radius-xl)`，无边框，hover 只在 `@media (hover:hover)` 用 `interactive-bg-hover`；左侧 `.skc_marketRowIcon` 48×48 `box-sizing:border-box` + `.5px solid border-l3` + `radius-lg`，内图 `.skc_marketRowIconImg` 100% `cover`；中间标题 14/20/500 单行省略（`.skc_marketCardOpen`）、描述 13/18 tertiary 单行（`.skc_marketRowDesc`）、元数据 12/18 tertiary 单行（`.skc_marketMeta` 的版本 / 来源 / 精简统计）；右侧 `.skc_marketCardEnd` `position:relative; z-index:1` 垂直居中 `Button size="sm"`（高 28px）。整行点击仍只靠 `.skc_marketCardOpen::after{inset:0; border-radius:var(--dsw-radius-xl)}`。list 骨架 4 行（48 图标 + 两条骨架 bar）；grid 骨架保留首屏 6 卡与尾部 3 卡，骨架分段 12px 高。
>
> **市场详情**：原 `.skc_marketDetailSection` 概览正文改由 primitives `DetailDocument` + `detailDocumentState` + `useDetailDocumentLabels` 渲染，外层保留 `MarkdownBoundary` 兜底（`.skc_marketDetailDocument` 摊平内部滚动区），加载为骨架、失败为 `FailureNotice` + `useRetryNotice`；删除旧 `.skc_marketFailure` 容器与重复发丝线。操作按钮：已安装 / 已是最新（有台账且不在安装/更新中）为可点 `ghost/sm`，`aria-label` 用 `market.openInstalled`「在我的技能中查看 {name}」，点击切到已安装页签并选中该技能，详情返回可回市场列表（保留原搜索 / 筛选 / 排序 / 滚动）。新增文案键 `market.refresh`、`market.viewList`、`market.viewGrid`、`market.openInstalled`（终版精修后 zh/en 217 键总数）。
>
市场样式全部落在 `src/client/shared/feature.css`（文案/工具栏/详情）与 `src/client/host-shell/layout.css`（骨架）的 `skc_market*` 类里，取值逐字取自宿主插件市场的 `DiscoverSection` 规则体（宿主类名是构建哈希，只作证据，不进选择器）；**三处例外**（搜索框容器 / 搜索框 / 框内清除按钮）取自 `dsh-market` 的 `SearchInput`，每行都标了理由。市场**不新增任何颜色字面量**。

| 类 | 取值（逐字） | 取自宿主哪条 |
| --- | --- | --- |
| `.skc_marketSection` | `flex-direction:column; gap:16px; display:flex` | `.section` |
| `.skc_marketToolbar` | `flex-wrap:wrap; align-items:center; gap:8px; display:flex` | `.toolbar` |
| `.skc_marketSearchField` | `min-width:120px; flex:1; align-items:center; display:flex; position:relative` | **新刻度**：`dsh-market` 的 `SearchInput`（非宿主），理由：× 在框外会挤动工具栏（真机实测框短 44px、按钮落在 1052–1088 即框外） |
| `.skc_marketSearch` | `padding-right:32px; box-sizing:border-box; width:100%; min-width:0` | **新刻度**：`dsh-market` 的 `SearchInput`（非宿主）——给框内的 × 让位，`border-box` 保证 32px 不撑破 100% 宽 |
| `.skc_marketClear` | `display:flex; position:absolute; top:50%; right:5px; transform:translateY(-50%); align-items:center; justify-content:center; width:24px; height:24px; padding:0; border:0; border-radius:var(--dsw-radius-sm); background:0 0; cursor:pointer; color:var(--dsw-alias-label-secondary); font:inherit`；hover `label-primary` + `interactive-bg-hover`；`:focus-visible` 用 `--dsw-focus-ring-width` | **新刻度**：`dsh-market` 的 `SearchInput`（非宿主）；不改颜色字面量，全部走令牌 |
| `.skc_marketSearch input::-webkit-search-cancel-button` | `-webkit-appearance:none; appearance:none; display:none` | **新刻度**：`type=search` 的原生取消按钮会在有词时与自绘的清空按钮并排出现，只留后者（见 `docs/contracts/decisions.md` 附录 K） |
| `.skc_marketSelect` / `Label` | `max-width:240px; font-weight:500` / `text-overflow:ellipsis; white-space:nowrap; overflow:hidden` | `.marketButton` / `.marketName`：宿主的 `margin-left:-8px` 不抄到这一层（全抄会把搜索框边框与第一个菜单贴成 0、有词时清空按钮也贴上去），负边距改由下一行只落一次；两个菜单同带此类 |
| `.skc_marketSelectTrailing` | `margin-left:-8px` | `.marketButton` 的同一条负边距，**只给排序菜单**：ghost 按钮不画盒子，两个菜单之间的空隙会被读成 `gap 8 + 排序菜单自己的 10px 内边距 = 18px`，正好是搜索框那一段（它画边框，读作 8px）的两倍；详见 `docs/contracts/decisions.md` 附录 K K-4 |
| `.skc_marketChips` | `flex-wrap:wrap; align-items:center; gap:6px; display:flex` | `.categories` |
| `.skc_marketScope` | `color:var(--dsw-alias-label-tertiary); margin:0; font-size:13px; line-height:20px` | `.muted` |
| `.skc_marketMore` | `align-self:center` | **新刻度**：列表页脚（「没有更多了」与「加载失败，点此重试」两处 `<p>`），取自面板里那两处的既有实现 |
| `.skc_marketLoadMore` | `align-items:center; justify-content:center; gap:6px; padding-top:8px; display:flex; color:var(--dsw-alias-label-tertiary); font-size:12px; line-height:18px` | **新刻度**：列表底部的「正在加载更多」一行（圆点 + 文案）。它在列表里、不在工具栏里，出现时不再挤窄搜索框——真机量到空态 739px、无圆点 760px（差的 21px 就是 13px 圆点 + 8px gap） |
| `.skc_marketNotice` | `border-radius:var(--dsw-radius-md); background:var(--dsw-alias-state-warn-tertiary); align-items:flex-start; gap:8px; margin:0; padding:10px 12px; font-size:12px; line-height:18px; display:flex` | `.notice` |
| `.skc_marketGrid` | `display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:12px; margin:0; padding:0; list-style:none` | **新刻度** |
| `.skc_marketCard` | `border-radius:var(--dsw-radius-xl); align-items:stretch; gap:8px; padding:14px; display:flex; flex-direction:column; position:relative; min-width:0` + hover `background:var(--dsw-alias-interactive-bg-hover)` | `.card`（**无边框**）；column 下必须 `stretch`——`flex-start` 会让骨架条形段与描述收缩包裹 |
| `.skc_marketMain` / `TitleRow` | `flex-direction:column; flex:1; gap:2px; min-width:0; display:flex` / `flex-wrap:nowrap; align-items:center; gap:8px; min-width:0; align-self:flex-start; max-width:100%; display:flex` | `.main` / `.titleRow`。`align-self:flex-start` 让标题行按**内容宽**排版（不被 column 父级拉满），所以来源品牌图紧跟标题、只隔一个 8px 的 `gap`；`max-width:100%` 把长标题关在卡片内。**`flex-wrap:nowrap` 不可省**：换行容器按 flex base size 先分行、收缩只在同一行内生效，长标题会先把品牌图挤到第二行（实测两张卡：行高 20 → 44px）而不是自己省略；这一行只有「标题 + 品牌图」两个子项，永远不需要换行。**骨架行是唯一例外**：骨架卡这一行里放的是百分比宽的 `.skc_skeletonTitle`，父级收缩包裹时百分比没有可参照的量、条宽解析为 0，所以 `src/client/host-shell/layout.css` 用 `.skc_marketTitleRow:has(> .skc_skeletonTitle){ align-self: stretch }` 只把骨架那一行拉回撑满（真卡这行的 `flex-start` 一字不动）；规则与理由见 `docs/contracts/visual-row.md` A.6 |
| `.skc_marketCardOpen` | `max-width:100%; color:inherit; font:inherit; text-align:left; cursor:pointer; text-overflow:ellipsis; white-space:nowrap; background:0 0; border:0; padding:0; flex:0 1 auto; min-width:0; font-size:14px; font-weight:500; line-height:20px; overflow:hidden` | `.cardOpen`。`flex:0 1 auto` = **grow 0 / shrink 1**：标题只占自己的内容宽（品牌图因此紧跟），长标题靠 `shrink:1` + `min-width:0` 缩成省略号，绝不把品牌图或安装位挤到第二行（`flex:1` 会把品牌图推到文本块最右端，与草图不符） |
| `.skc_marketCardOpen::after` | `content:""; border-radius:var(--dsw-radius-xl); position:absolute; inset:0` | `.cardOpen:after`（整卡可点的唯一手段） |
| `.skc_marketCardOpen:focus-visible` | `outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset:2px` | `.cardOpen:focus-visible` |
| `.skc_marketDesc` | `margin:0; color:var(--dsw-alias-label-tertiary); -webkit-line-clamp:3; -webkit-box-orient:vertical; display:-webkit-box; overflow:hidden; font-size:13px; line-height:20px` | `.description`。**上边距必须归零**：它是 `<p>`，UA 默认 `margin:1em`（13px 字号下上下各 13px）曾让整块读起来发松，而表里其它 `<p>`（`.skc_marketMeta` / `.skc_marketStats` / `.skc_reason`）与 `<ul>`（`.skc_marketTags` / `.skc_marketFiles`）都写了自己归零。上下都归零之后，描述与上下两块的间距完全由 `gap` 决定（卡内三处都是 8px），空摘要的卡也一样 |
| `.skc_marketMeta` / `FileSize` | `color:var(--dsw-alias-label-tertiary); margin:0; text-overflow:ellipsis; white-space:nowrap; overflow:hidden; font-size:12px; line-height:18px` | `.meta`。作者行**单行省略**：`@owner/slug` 可到 129 字符，允许换行会让头部从 48px 长到 66px、卡片高度随 owner 长度抖动 |
| `.skc_marketCardEnd` | `z-index:1; flex:none; align-items:center; gap:8px; display:inline-flex; position:relative` | `.cardEnd`（`z-index:1` 让安装按钮浮在点击层之上，**不可省**；它坐在**头部右侧**，`align-self:flex-end` 那一版不存在） |
| `.skc_marketEmpty` / `EmptyTitle` | `text-align:center; flex-direction:column; align-items:center; gap:8px; padding:64px 0; display:flex` / `margin:8px 0 0; font-size:14px; font-weight:500; line-height:20px` | `.empty` / `.emptyTitle` |
| `.skc_marketError` / `Failure` / `More` | `color:var(--dsw-alias-state-error-primary); align-items:center; gap:6px; margin:0; font-size:13px; line-height:20px; display:inline-flex` / `align-items:center; gap:10px; display:flex` / `align-self:center` | `.error` / `.failure` / `.more` |
| `.skc_marketDetail` / `Crumb` / `CrumbIcon` | `flex-direction:column; gap:32px; display:flex`（**单一来源**：区块之间 32 由父级 gap 给，区块自己 `margin:0`） / `color:var(--dsw-alias-label-tertiary); font:inherit; cursor:pointer; background:0 0; border:0; align-self:flex-start; align-items:center; gap:6px; padding:0; font-size:12.5px; display:inline-flex` / `transform:rotate(90deg)` | `.detail` / `.crumb` / `.crumbIcon` |
| `.skc_marketDetailHead` / `DetailTitle` / `DetailDesc` | `align-items:center; gap:14px; display:flex` / `margin:0; font-size:20px; font-weight:500; line-height:28px` / `color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; margin:0; font-size:14px; line-height:22px` | `.detailHead` / `.detailTitle` / `.detailDescription` |
| `.skc_marketDetailSection` / `SectionTitle` | `flex-direction:column; gap:12px; display:flex`（区块不再自带 `margin-top`，间距只由父级 `gap:32` 给） / `margin:0; font-size:14px; font-weight:500; line-height:20px` | `.detailSection` / `.sectionTitle` |
| `.skc_marketFacts` | `div`：`border-bottom:.5px solid var(--dsw-alias-border-l2); justify-content:space-between; align-items:center; gap:16px; padding:8px 2px; display:flex`（无 `min-height`：长路径自己折行，宿主实测行高 60.5）；`dt`：`color:var(--dsw-alias-label-secondary); flex:none; font-size:13px; line-height:20px`；`dd`：`text-align:end; overflow-wrap:anywhere; min-width:0; margin:0; font-size:13px; line-height:20px`；`code`：`background:var(--dsw-alias-bg-module-platform); font-family:var(--ds-font-family-code); border-radius:4px; padding:2px 6px; font-size:12px` | `.facts` |
| `.skc_marketFiles` | `li`：`border-bottom:.5px solid var(--dsw-alias-border-l2); justify-content:space-between; align-items:center; gap:16px; min-height:32px; padding:6px 2px; display:flex; font-size:13px; line-height:20px` | **新刻度**（行配方取自 `.facts div`，行高与内边距压密） |
| `.skc_marketFileName` | `overflow-wrap:anywhere; min-width:0; font-family:var(--ds-font-family-code); font-size:12px; line-height:18px` | `.facts code` 的字体族 |
| `.skc_marketDialog` / `ConfirmBody` / `ConfirmHead` | `width:min(480px, 100vw - 32px)` / `flex-direction:column; gap:12px; display:flex` / `align-items:center; gap:14px; display:flex` | `.dialog` / `.dialogBody` / `.confirmHead` |
| `.skc_marketSkeletonChip` | `border-radius:var(--dsw-radius-lg); width:64px; height:26px` | 分类 chips 占位（对齐 `Button size="sm"` 的静态尺寸） |
| `.skc_marketSkeletonAction` | `border-radius:var(--dsw-radius-md); width:64px; height:24px` | 安装按钮占位（同上） |
| `.skc_marketToastHint` | `color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; margin-top:2px; font-size:12px; line-height:18px; display:block` | 安装 toast 的副行（安装路径），12/18 secondary |
| `.skc_marketStats` / `.skc_marketStat` / `StatValue` | **顺序是 评分 · 下载 · 收藏**（`MARKET_STAT_SLOTS`；三格轨道与 `tabular-nums` 与顺序无关，对齐照旧）`grid-template-columns:repeat(3, minmax(0, 72px)); gap:8px; justify-content:start; margin:0; color:var(--dsw-alias-label-tertiary); font-variant-numeric:tabular-nums; font-size:12px; line-height:18px; display:grid` / `align-items:center; gap:3px; min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; display:inline-flex`（`> svg` 13×13、`opacity:.75`）/ `min-width:0; overflow:hidden; text-overflow:ellipsis` | **新刻度** ⑦（见下） |
| `.skc_marketSourceMark` | `border-radius:var(--dsw-radius-sm); width:16px; height:16px; flex:none; display:block` | **新刻度** ⑧（见下） |
| `.skc_marketHead` | `align-items:center; gap:12px; min-width:0; display:flex` | **新刻度** ③（就地改写，见下：安装位坐在头部右侧；`nowrap` 是 flex 默认） |
| `.skc_marketBody` | `flex-direction:column; gap:8px; min-width:0; display:flex` | **新刻度** ⑪：正文三块的节奏 **8px**。卡内三处间距因此都是 8px、且各自只有一个来源：① 头→描述 = `.skc_marketCard` 的 `gap` 8px；② 描述→标签 = 本例 8px；③ 标签→三段 = 本例 8px |
| `.skc_marketSkeletonStat` | `border-radius:var(--dsw-radius-xs); width:56px; height:12px`；底色复用既有 `.skc_skeletonFill` | **新刻度** ⑩（见下） |
| `.skc_marketTags` / `Tag` | `flex-wrap:wrap; gap:6px; min-width:0; margin:0; padding:0; display:flex; list-style:none` / `border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-sm); color:var(--dsw-alias-label-tertiary); max-width:100%; padding:1px 6px; font-size:11px; line-height:16px; white-space:nowrap; text-overflow:ellipsis; overflow:hidden` | **新刻度** ⑫（`0.5px` 描边 chip：**19（DPR 2）/ 20（DPR 1）**，见下面的量取口径；与 `.skc_roTag` 同档字号、不同材质） |
| `.skc_marketSkeletonTag` | `border-radius:var(--dsw-radius-sm); width:48px; height:19px`；底色复用既有 `.skc_skeletonFill` | **新刻度** ⑬（声明固定高 48×19：Retina（DPR 2）与真件同盒，DPR 1 下真件 20、骨架 19 差 1px——骨架是声明高、不随 DPR 走，取舍见量取口径） |

**新刻度共十二条在用**（编号只增不复用；**⑨ 空缺不复用**——卡片上没有收藏按钮，本地收藏已全链路退役，见 `docs/contracts/decisions.md` 附录 L 的 L-5）：① 网格 `minmax(280px, 1fr)` + `gap:12px`（960px 内容宽正好 3 列、<600px 一行 1 列）；② 卡片竖向排布、`padding` 8 → 14、`align-items:stretch`（column 下 `flex-start` 会让骨架条形段与描述收缩包裹）；**③ 头部行 `.skc_marketHead`**（`align-items:center; gap:12px`，`nowrap` 是 flex 默认——动作位文案变宽（安装 → 已是最新版本）只让标题收缩成省略号，动作位永不换行；原「动作靠右下」随底行作废）；④ 骨架占位 `SkeletonChip` 64×26；⑤ 骨架占位 `SkeletonAction` 64×24（④⑤ 都对齐 `Button size="sm"`，骨架与真件同宽同高）；⑥ 安装 toast 副行 `ToastHint` 12/18 secondary（与元信息行同刻度）；⑦ 三段 `marketStats`：三格轨道恒为 `repeat(3, minmax(0,72px))`、左对齐、`tabular-nums`、**槽位顺序 评分·下载·收藏**，缺值的格留空——**三格固定宽度是三段在任何两张卡上落到同一 x 的唯一办法**，`tabular-nums` 让 `1` 与 `8` 同宽；⑧`.skc_marketSourceMark` 16×16 品牌位图 + `radius-sm`（与标题 14/20 同一视觉重量，再大就抢标题）；⑩`.skc_marketSkeletonStat` 56×12 + `radius-xs`（与真件三段同节奏）；**⑪** `.skc_marketBody` 的 `gap` 是 **8px**，与 `.skc_marketCard` 的 `gap` 同值：卡内三处间距因此**全为 8px**，且各只有一个来源——**① 头→描述** 来自卡片 `gap`，**② 描述→标签**、**③ 标签→三段** 来自正文 `gap`；与 ② 的卡片 `padding` 14px 是不同用途的值，别互相套。描述自身是 **13/20**（20 本来就在字阶上——标题 14/20），三行描述盒 **60px**，`margin: 0`（UA `1em` 必须归零）。实测口径（真机 `getBoundingClientRect`）：`head.bottom → body.top` = 8、`desc.bottom → tags.top` = 8、`tags.bottom → stats.top` = 8，卡高 **198（DPR 2）/ 200（DPR 1）**（旧值 197 / 198；2026-11-28 图标盒由 `border-box` 改回 content-box 后各 +1 / +2）；**⑫** `.skc_marketTags`/`Tag` 是 `0.5px` 描边 chip（`border-l2` 令牌，零色值；单条 `max-width:100%` + 省略，长 topic 撑不宽卡片），盒高随 DPR 走 19 / 20；**⑬** `.skc_marketSkeletonTag` 48×19（固定高：Retina 与真件同盒，DPR 1 下矮 1px）。骨架/副行/图形/标签类只在市场页出现，**不碰已安装页签的任何既有类**；`.skc_marketDesc` 由 1 行改 3 行是**改值**（见上表那一行），不算新刻度。

**0.5px 描边的量取口径**：`border: .5px` 是「一个设备像素」的写法——浏览器把边框取整到整设备像素，所以 computed 宽 = **1 / DPR**（2026-11-27 在 Chromium 152 逐档实测：DPR 1 → 1px、1.5 → 0.667px、2 → 0.5px、3 → 0.333px）。因此「0.5px 描边参与盒尺寸」的读数必须连同 DPR 一起记，跨 DPR 天然差 1px；把上下两条 `0.5px` 手算成 1px 得到的正是 **DPR 2** 的答案（Retina 下 0.5 CSS px 就是 1 个设备像素），所以旧读数 19 / 197 / 47 不是推算错，而是「只在 DPR 2 成立」，到 DPR 1 三处各 +1。已知三处成对读数：真件 tag **19（DPR 2）/ 20（DPR 1）**、卡高 **198 / 200**、`.skc_cardIcon` 外框 **49 / 50**（内容盒恒 48，绘画区 48）——后两项比旧读数大，是因为 2026-11-28 把图标盒从 `border-box` 改回宿主原样的 content-box（卡片头与详情头同理：**行高 65（DPR 2）/ 66（DPR 1）**）。**量取手法**：取整跟着实例的**基线 DPR**（`--force-device-scale-factor` 设的那个，headless 默认 1）走，`Emulation.setDeviceMetricsOverride` 只改 `devicePixelRatio` 与视觉缩放、不参与取整——基线 1 的实例设 1 / 2 / 3，computed 恒 1px、盒高恒 20；基线 2 的实例设 1 / 2 / 3，仍恒 0.5px、恒 19。所以量 Retina 读数必须 `--force-device-scale-factor=2` 起实例，拿 `Emulation` 判 DPR 只会得到假的一致值。反过来，`.5px` 只出现在 `border-radius: calc(… - .5px)` 的圆角修正或绝对定位的装饰线里时它不参与任何盒尺寸，读数照旧（`.skc_marketFacts` 的 60.5 就是量出来的值）。

三条不可协商的纪律：

1. 市场**不新增任何颜色字面量**：色值只来自 `--dsw-*` 令牌与 `src/client/shared/avatar.ts` 的 6 组粉彩。
2. 全仓库**仍然只有三份 CSS 文件与 `src/client/shared/avatar.ts` 两处**有颜色字面量（`test/client/styles.test.mjs` 会查）；两枚来源品牌图形是**位图**（`src/client/domains/market/marks.tsx` 的两段 `data:image/png;base64`），其颜色是品牌自带的像素、不是可写的样式值——不得据此在样式表里补任何色值。
3. 市场卡片**复用** `.skc_iconTile`（原 `.skc_cardIcon` 已随阶段 2 改名；48 内容盒、外框 49 / 50、`radius-lg`、`background-clip:padding-box`），声明不变。

卡片**无描边**：描边只出现在头像框上；卡面靠 `radius-xl` + hover 底色表达可点性（依据见 `docs/contracts/decisions.md` 附录 E）。

**头像位的两种内容**：`iconUrl !== null` 时头像盒里渲染 `<img src={iconUrl}>`——占满盒子（`width:100%; height:100%`）、`object-fit:contain`（图标常带透明边或非正方形，`cover` 会裁掉形状）、圆角 `calc(var(--dsw-radius-lg) - .5px)` 即落在 0.5px 描边**内侧**（与既有 `background-clip:padding-box` 是同一套几何，改错会在描边处露出 1px 白边）；`iconUrl === null` 与**图片加载失败**（`onError`，按 URL 记录、不重试）都回落 `src/client/shared/avatar.ts` 的首字母头像。两种内容共用同一个 48×48 盒子，切换**不改变**行高、节距与网格列宽——「有图标」只是换盒内内容，不新增容器。两个源的 `iconUrl` 都是上游的绝对 `https` 图片，走同一个 `<img>`；`lucide:` 与 `/skill-icons/…` 两种旧形态不存在（随 `clawhub.ai` 与两条代理路由一起退场），图标不再需要本机转发或额外着色逻辑。

## 验收

市场面的验收不另建表（避免两份口径）：用例编号 K28–K51 与 K75–K81 与 PRD 的 A1–A17 对照登记在 `docs/contracts/acceptance-cases.md` 的附录 D.5；路由与错误码的契约面见 `docs/contracts/market-routes.md` §3.7 与 §8.6，覆盖安装见 `docs/contracts/market-install.md`。
