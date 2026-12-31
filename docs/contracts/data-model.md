# 数据模型：类型、判据与纯函数

> 类型：契约
> 读者：改 `lib/classify.js`、`lib/scan.js`、`lib/frontmatter.js`、`lib/registry.js`、`lib/market/normalize.js`、`lib/market/query.js` 或读 payload 的人
> 真源：上述模块与 `lib/market/sources/**` 的导出签名、`src/client/shared/types.ts` 与 `test/unit/classify.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`
> 更新触发：改 payload 字段、判据阶梯、rank 反推、frontmatter 读写、身份判据、归一化算法或索引源数据形状时同步改本文件
> 规模上限：300

## 范围

本地面与市场面的数据形状、判据阶梯与纯函数契约。字段清单与类型以源码导出（`src/client/shared/types.ts`、`lib/**`）为唯一真源，本文件只写不变量与边界；接口见 [backend-api.md](backend-api.md)，前端消费见 [client.md](client.md)。

## 本地面类型与判定

### 名称与身份键

`lib/names.js` 定义身份与路径文法：`isSkillName` 文法 `^[a-z0-9]+(?:-[a-z0-9]+)*$`；`isAbsoluteSkillFile` 判绝对路径且以 `SKILL.md` 结尾；`isWithin(root, target)` 判 `path.relative` 不以 `..` 开头且非绝对；`identityKey(provider, name)` 为 `${provider || ''}#${name}`；`isSafeRelativePath` 是安装清单的唯一路径闸（拒绝空、绝对、`..`、反斜杠、盘符、`//`、段长 >100、整体 >240）。
`isUpstreamIdentity` 判上游三段形状（`lib/market/query.js` 复用）；`upstream` 是展示字段不进 `classifySkill`，`sourceId` 只做形状校验，由客户端按 `MARKET_SOURCE_IDS` 兜最后一道。

`Row` 的展示字段（`originPath`、`pluginPackage`、`pluginVersion`、`pluginDescription`、`pluginIcon`、`version`）由同一个包根推导，不进 `classifySkill`、不参与同名裁决：`originPath` 来自 `SkillSummary.resourceBase.path`；`pluginIcon` 由 `lib/plugin-icon.js` 读包根 `package.json` 的 `icon` 或 `exports["./icon"]`（≤256 KiB、svg/png/jpg/jpeg/webp、不跟软链、不出包根、不加载模块），失败为 `null`；`version` 只来自 `_meta.json`，非字符串/空串/>64 字符为 `null`。

### 分级判据

`classifySkill(input)` 首个命中即定，输入字段全部来自真实扫描事实（`provider`、`rank`、`symlink`、`ledgerHit`、`metaSource`、`metaRelease`、`dirName`、`declaredName`），输出 `partition` / `rule` / `confidence` / `evidence`：

| 序 | 条件 | partition | rule |
| --- | --- | --- | --- |
| 1 | `provider !== 'filesystem'` | `builtin` | `R1` |
| 2 | `provider === 'filesystem' && rank === 600` | `builtin` | `R2` |
| 3 | `rank ∈ {100,200,300,500}` | `excluded` | `R3` |
| 4 | `symlink === true` | `local` | `R4` |
| 5 | `ledgerHit` | `installed` | `R5` |
| 6 | `metaSource` | `installed` | `R6` |
| 7 | `metaRelease` | `installed` | `R7` |
| 8 | `dirName` 匹配 `^[a-z0-9][a-z0-9-]*--[a-z0-9][a-z0-9-]*$` 且 `--` 后段 === `declaredName` | `installed`（`confidence:'medium'`） | `R8` |
| 9 | 其余 | `local` | `R9` |

软链 + 来源元数据仍判 `local/R4`；市场装出来的目录靠 R5/R6/R7 命中 `installed`，不加新级别。自有台账的 `source:'local'` 记录**不提供 R5 证据**。

### 合并与裁决

`mergeCatalog({scanned, registry, ledger, skillsRoot})` 先按 name 取 rank 最小者（同 rank 自扫描优先）再对胜者判级；`excluded` 不进三分区、只计 `excludedCount`；`buildGroups` 按 `builtin`/`local`/`installed` 顺序分组，组内按 name 码点排序。输出 name 全局唯一，`excluded + Σ|groups|` 等于输入不同 name 的个数。
**同名裁决取 rank 小者，不设「内置永远胜出」**；`rankOf(level)` 未知返回 600（不是 Infinity）；`rankOfSummary` 反推表见 [architecture.md](architecture.md)，`lib/local/rules.js` 的 `shadowOf` 用同一张表判添加侧是否被同名行压掉。

### 扫描与直读

`lib/scan.js` 的 `scanUserSkills`、`readSkillCandidate`、`readSkillContent` 是磁盘读侧：每个条目先 `lstat` 判软链，再 `realpathSync(entry)` 取 `<realDir>/SKILL.md`；`realPath` 只用于显示 tooltip，不参与写入决策。新鲜扫描不缓存。

### frontmatter 读写

`lib/frontmatter.js` 的 `setDisableModelInvocation(original, disabled)` 只做字节手术：保留 BOM、逐行 CRLF/LF、缩进、行尾注释与行序；目标键存在只替换该行的值，不存在则追加为 frontmatter 块内最后一个顶层键之后的新行；启用写 `false` 不删键；`changed === false` 不写盘；无 frontmatter 抛 `NO_FRONTMATTER`（路由映射 `409 E_NOT_WRITABLE`，绝不新建块）。写侧与读侧是**两套规则**。

`parseFrontmatter` / `stripFrontmatter` 负责读：普通标量 trim、成对引号保留原值不解码、无引号剥行尾注释，`display-name` 优先于 `metadata:` 块内的 `displayName`；折叠块 `>` 正文行以单空格连接、n 个空行折成 n−1 个换行；字面块 `|` 保留换行与空行；chomping `-` 去末尾换行、缺省留一个、`+` 留全部；空正文视作没有 description；布尔字段接受 `true/false/yes/no/on/off/1/0`。

### 台账与自有存储

`lib/ledger.js` 只读四台账（`installed.json`、`repositories.json`、`.skills-lock.json`、自有记录），损坏一律降级不令 `list` 失败；`$DSH_HOME/dsh-skill-panel/provider-toggles.json` 是本插件自己的开关存储。

`_meta.json` 只有一层 `schemaVersion: 2` 平铺八键：`schemaVersion`（恒 `2`）、`source`、`publisherId`、`ownerHandle`、`slug`、`version`、`name`、`installedAt`；上游数值 `ownerId`、`publishedAt` 与未知键原样保留、只读不改，`ownerId` 永不参与身份。写盘只补不改，v2 单一形状无启动迁移、无旧拼法兼容。
自有台账 `$DSH_HOME/dsh-skill-panel/installed.json` 为 `{version: 2, installs: [...]}`，每条是目录的缓存副本、不是真源；`publisherId` 空值由 `lib/market/backfill.js` 在 `market/versions` 响应后补齐（不联网、不改版本、只填空值）。

## 市场面类型与归一化

### MarketItem 与三个返回类型

`MarketItem`、`MarketDetail`、`MarketVersions`、`SourcePage` 的字段清单以 `src/client/shared/types.ts` 与 `lib/market/normalize.js` 的构造器为唯一真源，不变量如下：

- `MarketItem` 的「缺 = null」：每个字段都存在、不出现 `undefined`；上游没给的一律 `null`，`downloads`/`saves`/`score` 不补 `0`、`version` 不补 `'latest'`、`category` 不补 `''`、**`tags` 是 `[]` 不是 `null`**；`id` 全仓唯一、重复保第一条；`installTo` 在 `nameValid === false` 时等于 `skillsRoot` 本身；`overview` 不含 frontmatter。`SourcePage` 的 `next` 由 `encodeCursor` 产出、客户端原样回传，`total` 只有 SkillHub 给。
- 描述两槽位由 `summaryTextOf()` 按 `description_zh → summary_zh → description → summary → ''` 折叠后截断；卡片与详情不显示时间（`updatedAt` 只影响顺序），唯一例外是详情版本展开列表显示 `publishedAt`（`YYYY-MM-DD`）；`iconUrl` 只允许绝对 `https:` 或 `null`，`http:`、相对路径、非字符串与加载失败一律回落首字母头像。

`publisherId` 装发布者**稳定 id**（SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login` 优先回落 `displayName`，缺则 `null`），`owner` 当刻 handle；`id` 公式 `${sourceId}:${owner}:${slug}` 与三处缓存键不变，`publisherId` **不进任何键**，也不从目录名反推身份。

### normalize 与身份匹配

`lib/market/normalize.js` 无 I/O、无时钟，只产出新对象、不改入参：`clampLine`/`clampBlock` 截断、`tagListOf` 取 `subCategories[].name`（≤3 条、去重、保大小写）、`summaryTextOf` 折叠描述；身份与适配器构造器、排序 `sortByUpdatedDesc` 的导出全表以源码为准。
- 同一上游响应重复喂入输出逐字段相同；`fromSkillhubListItem` 的 `owner` 取自 `namespace.handle`，缺则 `null` 且该条不可安装；`fromClawhubMirrorItem` 认不出身份返回 `null`。

`lib/market/identity.js` 是「是不是同一个技能」的唯一实现点（`identityKeyOf`、`slugKeyOf`、`sameSkill`、`pickRow`）。`pickRow` 只认记录的 `publisherId` 与 `ownerHandle`，按「记录侧稳定 id → 别名 × `namespace.displayName` → 别名 × 当前 handle → 候选集内唯一（需 `complete === true`）」四档只往下走、绝不否决；多条命中继续往下走，不猜、不用名字/顺序/相似度。`slug` 在一个 source 内不全局唯一，唯一性永远是候选集内的性质。

### query 纯函数与三条轴

`lib/market/query.js` 定义查询白名单、游标编解码与 URL 拼装：`SCOPES_OF_LIST` 三值 `all`/`skillhub`/`clawhub`（`all` 只是不传 `source` 的查询 scope，不是身份）；`SOURCE_IDS` 两值 `skillhub`/`clawhub`（`enterprise` 按行折叠进 `skillhub`）。
任何值进上游 URL 前先过闭合字符类 + `..` 检查 + `URL.searchParams.set` + origin 断言；不可解码的游标回 `400`。筛选变化清游标与 items；末页以 `data.total` 判（无 total 才退回短页）；分类计数按 scope 各算、缓存 key 用 `sourceParam`；排序全在源侧完成；`all` 传给 `detail`/`install`/`icons` 即 `400`。

自定义索引源 id（`^src-[0-9a-f]{12}$`）进 `list` / `detail` / `install` / `versions` / `icons` 的身份位；`src-<12hex>` 未注册为 `404 E_SOURCE_GONE`，其余未知 id 仍 `400 E_BAD_QUERY`；`parseListQuery` 另读 `refresh=1`，Git 源的 `category` 恒空。

浏览器侧 `src/client/domains/market/model.ts` 的 `mergeBatches` 不交错、不排序：`existing` 原样在前，新页按 `pages` 的来源顺序整段拼接，按 `marketKeyOf` 去重保首条；短页照收，只看 `next === null` 判末页，不修改入参。

## 索引源与 Git 缓存

### sources.json 与来源 ID

- `$DSH_HOME/dsh-skill-panel/sources.json` 是 `{schemaVersion: 1, sources: [...]}`，数组序即添加序；每条只存 `{id, url, ref, subdir, owner, addedAt}`，显示文本（`label` / `address`）现算不落盘，无凭据字段；上限 20；读侧损坏或未知 `schemaVersion` 降级空表，写侧原子替换；`normalizeSourceRecord` 重算 id 与 owner，手改文件不能放宽身份。
- canonical URL = 规范化 https URL + GitHub 显式 `/tree/<ref>[/<subdir>]`（通用主机 `@<ref>#<subdir>`，本轮无 ref / subdir）；`id = 'src-' + sha256(canonicalUrl utf8).hex.slice(0,12)`，形状 `^src-[0-9a-f]{12}$`。规范化：去 `.git` 与尾斜杠、host 小写、GitHub owner / repo 小写、ref 与 subdir 保留大小写。
- 接受形态：`owner/repo`、`https://github.com/owner/repo(.git)`、`https://github.com/owner/repo/tree/<ref>[/<subdir>]`、通用 `https://<host>/<path>.git`；仅 https，拒 http / ssh / `git@` / file / 含 `@` 凭据 / `-` 开头段 / query / hash / 私网回环（字面量、IPv4-mapped IPv6 十六进制如 `::ffff:7f00:1`、DNS lookup）。
- 向量：`acme/skills` ⇒ `src-9ae16c8da8a5`；`https://github.com/acme/skills/tree/dev` ⇒ `src-eb0ec0b343da`；`/tree/dev/skills/pdf` ⇒ `src-b3dcc8116028`；`/tree/main` ⇒ `src-204a276b9524`；`https://example.com/tools/repo.git` ⇒ `src-5055544a1739`。
- `GET market/sources` 的 `row` 为 `{id, url, ref, subdir, owner, label, address}`：`label` 是 `owner/repo@<ref>#<subdir>`（通用主机 `host/path` 前缀），`address` 是 canonical URL。

### Git 技能身份、index.json 与版本

- 身份：`owner` = 仓库命名空间（GitHub owner 段；通用主机首段、末段回退，兜底 `repo`），`slug` = frontmatter 声明名，`publisherId` 恒 `''`；`_meta.json` 仍 `schemaVersion: 2` 八键；Git 行 `MarketItem.id = ${sourceId}:${owner}:${slug}`、`iconUrl` / `category` 为 `null`、`packageKind: 'files'`。
- `git-cache/<id>/index.json` 为 `{schemaVersion: 1, head, ref, fetchedAt, truncated, skills: [{name, dir, tree, version, description, author, files}]}`；同名技能按 frontmatter 声明名去重，取最浅路径 + 字典序；单仓 200 技能、候选 500；跳过 `.git`、`node_modules`、软链（mode 120000）与 gitlink（160000）；单技能 ≤200 文件、≤20 MiB（`plan` 时强制）。
- 版本 = 技能目录 tree hash 前 8 位；frontmatter 合法 SemVer（无 build 元数据、≤23 字符）⇒ `<version>+<8hex>`，否则 `git-<8hex>`；根技能用 `HEAD^{tree}`。
- 缓存 `$DSH_HOME/dsh-skill-panel/git-cache/<id>/{index.json,repo/}`，TTL 5 分钟；`refresh=1`、TTL 过期或 `market/versions` 先 `ls-remote` 比 HEAD，未变零下载；远端不可达且有缓存时 list / detail 降级返回缓存，`versions` strict 不可达报 `E_SOURCE_UNAVAILABLE`。
- Git 适配器不挂 icons / categories / counts（路由按能力跳过）；`bootstrap ?source=src-*` 返回 `categories: []` 且零上游请求；安装与更新走既有 `installLocked` / `updateLocked`；`plan` 现算 size 与 sha256，`fetchFile` 只认清单路径并拒软链；`publicUrlOf` 委托来源：Git 源返回仓库 / 技能目录 URL（GitHub `/tree/<ref或HEAD>[/subdir/skillDir]`）、已删源 `null`。

## 验收

`npm test`；`test/unit/classify.test.mjs`、`test/unit/scan.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`、`test/client/market-model.test.mjs` 守判据阶梯、frontmatter 保真、缺值不变式与合并语义。
