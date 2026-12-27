# 数据模型：类型、判据与纯函数

> 类型：契约
> 读者：改 `lib/classify.js`、`lib/scan.js`、`lib/frontmatter.js`、`lib/registry.js`、`lib/market/normalize.js`、`lib/market/query.js` 或读 payload 的人
> 真源：上述模块的导出签名与 `test/unit/classify.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`
> 更新触发：改 payload 字段、判据阶梯、rank 反推、frontmatter 读写、身份判据或归一化算法时同步改本文件
> 规模上限：300

## 范围

本地面与市场面的数据形状、判据阶梯与纯函数契约。字段与判据以源码导出为唯一真源，本文件写不变量与边界；路由入参/出参见 [routes.md](routes.md)，市场上游与安装流程见 [market.md](market.md)。

## 本地面类型与判定

### 名称与身份键

`lib/names.js` 定义所有身份与路径文法：`isSkillName` 文法 `^[a-z0-9]+(?:-[a-z0-9]+)*$`；`isAbsoluteSkillFile` 判绝对路径且以 `SKILL.md` 结尾；`isWithin(root, target)` 判 `path.relative` 不以 `..` 开头且非绝对；`identityKey(provider, name)` 为 `${provider || ''}#${name}`；`isSafeRelativePath` 是安装清单的唯一路径闸（拒绝空、绝对、`..`、反斜杠、盘符、`//`、段长 >100、整体 >240）。
`UPSTREAM_SOURCE_ID`、`UPSTREAM_OWNER`、`UPSTREAM_SLUG` 与 `isUpstreamIdentity` 判上游三段形状（`lib/market/query.js` 复用，只有一份定义）；`upstream` 是展示字段不进 `classifySkill`，`sourceId` 只做形状校验，由客户端按 `MARKET_SOURCE_IDS` 兜最后一道。

`Row` 的展示字段（`originPath`、`pluginPackage`、`pluginVersion`、`pluginDescription`、`pluginIcon`、`version`）由同一个包根推导，不进 `classifySkill`、不参与同名裁决：`originPath` 来自 `SkillSummary.resourceBase.path`；`pluginIcon` 由 `lib/plugin-icon.js` 读包根 `package.json` 的 `icon` 或 `exports["./icon"]`（≤256 KiB、svg/png/jpg/jpeg/webp、不跟随软链、不出包根、不加载模块），失败为 `null`。`version` 只来自本插件安装器写的 `_meta.json`，非字符串/空串/>64 字符为 `null`，界面为空时整块不渲染。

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

软链 + 来源元数据仍判 `local/R4`；市场装出来的目录靠 R5/R6/R7 命中 `installed`，不加新级别。自有台账的 `source:'local'` 记录**不提供 R5 证据**，只有其它台账或无 `source` 的旧记录可让 R5 成立。

### 合并与裁决

`mergeCatalog({scanned, registry, ledger, skillsRoot})` 先按 name 取 rank 最小者（同 rank 自扫描优先）再对胜者判级；`excluded` 不进三分区、只计 `excludedCount`；`buildGroups` 按 `builtin`/`local`/`installed` 顺序分组，组内按 name 码点排序。输出所有 name 全局唯一，`excluded + Σ|groups|` 等于输入不同 name 的个数。
**同名裁决取 rank 小者，不设「内置永远胜出」**：bundled(600) 与 user-dsh(400) 同名时 400 胜，runtime(250) 与 user-dsh(400) 同名时 250 胜；`rankOf(level)` 未知返回 600（不是 Infinity）。`lib/registry.js` 的 `rankOfSummary` 反推表：`source` → 100/200/300/400/500/600，`provider==='runtime'` 且缺 source → 250，其它 provider → 600；加新来源先补表。`lib/local/rules.js` 的 `shadowOf` 用同一张表判断添加侧是否被同名行压掉，不改 `classifySkill` 的阶梯。

### rank 反推与扫描

`lib/scan.js` 的 `scanUserSkills`、`readSkillCandidate`、`readSkillContent` 是磁盘读侧：对每个条目先 `lstat` 判软链，再 `realpathSync(entry)` 解析真实目录取 `<realDir>/SKILL.md`；`realPath` 只用于显示 tooltip，不参与写入决策。新鲜扫描不缓存；`list` 单请求。

### frontmatter 读写

`lib/frontmatter.js` 的 `setDisableModelInvocation(original, disabled)` 只做字节手术：保留 BOM、逐行 CRLF/LF、缩进、行尾注释与行序；目标键存在只替换该行的值，不存在则追加为 frontmatter 块内最后一个顶层键之后的新行；启用写 `false` 不删键；`changed === false` 不写盘；无 frontmatter 抛 `NO_FRONTMATTER`（路由映射 `409 E_NOT_WRITABLE`，绝不新建块）。
写侧与读侧是**两套规则**，改一侧不影响另一侧。

`parseFrontmatter` / `stripFrontmatter` 负责读：普通标量先 trim、成对引号保留原值不解码、无引号剥行尾注释，`display-name` 优先于 `metadata:` 块内的 `displayName`；折叠块标量 `>` 正文行以单空格连接、n 个空行折成 n−1 个换行；字面块标量 `|` 保留换行与空行；缩进更深的续行按字面保留。
chomping `-` 去末尾换行、缺省留一个、`+` 留全部；空正文 `''` 视作没有 description；布尔字段接受 `true/false/yes/no/on/off/1/0`。本机 `clawhub-wpank--ui-design/SKILL.md` 的 `description: >` 是折叠块标量真样本。

### 台账与自有存储

`lib/ledger.js` 只读四台账（`installed.json`、`repositories.json`、`.skills-lock.json`、自有记录），损坏一律降级不令 `list` 失败；`$DSH_HOME/dsh-skill-panel/provider-toggles.json` 是本插件自己的开关存储。
`_meta.json` 只有一层 `schemaVersion: 2` 平铺八键：`schemaVersion`（恒 `2`）、`source`、`publisherId`、`ownerHandle`、`slug`、`version`、`name`、`installedAt`；上游数值 `ownerId`、`publishedAt` 与未知键原样保留、只读不改，`ownerId` 永不参与身份。写盘只补不改，不生成 `_meta.upstream.json`，v2 单一形状无启动迁移、无 `_skc` 或旧拼法兼容。`publisherId` 空值由 `lib/market/backfill.js` 在 `market/versions` 响应后补齐（不联网、不改版本、只填空值、失败不影响响应）。

## 市场面类型与归一化

### MarketItem 与三个返回类型

`MarketItem` 是市场页唯一渲染输入：`sourceId`、`id`、`owner`、`publisherId`、`slug`、`displayName`、`summary`、`iconUrl`、`author`、`version`、`downloads`、`saves`、`score`、`tags`、`updatedAt`、`category`、`packageKind`。
`MarketDetail` 另带 `iconUrl`、`overview`、`declaredName`、`nameValid`、`installTo`、`files`、`filesComplete`；`MarketVersions` 带 `source`、`owner`、`slug`、`namespace`、`resolvedOwner`、`latest`、`versions`、`total`。
`SourcePage` 为 `{items, next, total}`；`next` 由 `encodeCursor` 产出、客户端原样回传，`total` 只有 SkillHub 给。

`publisherId` 装发布者**稳定 id**（SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login` 优先回落 `displayName`，缺则 `null`），`owner` 当刻 handle；`id` 公式 `${sourceId}:${owner}:${slug}` 与三处缓存键不变，`publisherId` **不进任何键**，也不从目录名反推身份。

`MarketItem` 的「缺 = null」不变式：每个字段都存在、不出现 `undefined`；上游没给的一律 `null`，`downloads`/`saves`/`score` 不补 `0`、`version` 不补 `'latest'`、`category` 不补 `''`、**`tags` 是 `[]` 不是 `null`**；`id` 全仓唯一、重复保第一条；`installTo` 在 `nameValid === false` 时等于 `skillsRoot` 本身；`overview` 不含 frontmatter。
描述两槽位由 `summaryTextOf()` 按 `description_zh → summary_zh → description → summary → ''` 折叠为单字符串后截断；卡片与详情不显示时间（`updatedAt` 只影响顺序），唯一例外是详情版本展开列表显示 `publishedAt`（格式化 `YYYY-MM-DD`）；`iconUrl` 只允许绝对 `https:` 或 `null`（不做 host/path 白名单），`http:`、相对路径、非字符串与加载失败一律回落首字母头像。

### normalize 与身份匹配

`lib/market/normalize.js` 无 I/O、无时钟：标量归一 `textOrNull` / `numberOrNull` / `finiteOrNull` / `timestampOrNull` / `mirrorOwnerOf`；文本与列表 `clampLine` / `clampBlock` / `tagListOf`（≤3 条、取 `subCategories[].name`、去重、保大小写）、`summaryTextOf`；身份 `marketId` / `marketItem` / `namespaceIdOf` / `publisherIdOf`。
适配器 `fromSkillhubListItem` / `fromMirrorRow` / `fromSkillhubDetail` / `fromClawhubMirrorItem` / `fromClawhubMirrorDetail`；正文 `overviewOf` / `declaredNameOf` / `nameIsValid`；排序 `sortByUpdatedDesc`。
同一上游响应重复喂入输出逐字段相同；`fromSkillhubListItem` 的 `owner` 取自 `namespace.handle`，缺则 `null` 且该条不可安装；`fromClawhubMirrorItem` 认不出身份返回 `null`。

`lib/market/identity.js` 是「是不是同一个技能」的唯一实现点：`identityKeyOf`、`slugKeyOf`、`sameSkill`、`pickRow`。`pickRow` 只认记录的 `publisherId` 与 `ownerHandle`，按「记录侧稳定 id → 别名 × `namespace.displayName` → 别名 × 当前 handle → 候选集内唯一（需 `complete === true`）」四档只往下走、绝不否决，因为 ClawHub 认领会让发布者 id 变化一次；前三档允许跨 source；多条命中一律继续往下走，不猜、不使用名字/顺序/相似度。
`slug` 在一个 source 内不全局唯一，唯一性永远是候选集内的性质。

### query 纯函数与三条轴

`lib/market/query.js` 定义查询白名单、游标编解码与 URL 拼装：`SCOPES_OF_LIST` 三值 `all`/`skillhub`/`clawhub`（`all` 只是不传 `source` 的查询 scope，不是身份）；`SOURCE_IDS` 两值 `skillhub`/`clawhub`（`enterprise` 按行折叠进 `skillhub`）。
任何值进上游 URL 前先过闭合字符类 + `..` 检查 + `URL.searchParams.set` + origin 断言；不可解码的游标回 `400`。筛选变化清游标与 items；末页以 `data.total` 判（无 total 才退回短页）；分类计数按 scope 各算、缓存 key 用 `sourceParam`；排序全在源侧完成，浏览器不二次排序；`all` 传给 `detail`/`install`/`icons` 即 `400`。

浏览器侧 `src/client/domains/market/model.ts` 的 `mergeBatches` 不交错、不排序：`existing` 原样在前，新页按 `pages` 的来源顺序整段拼接，按 `marketKeyOf` 去重保首条；短页照收，只看 `next === null` 判末页，不修改入参。

## 验收

`npm test`；`test/unit/classify.test.mjs`、`test/unit/scan.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`、`test/client/market-model.test.mjs` 逐条守判据阶梯、frontmatter 保真、缺值不变式与合并语义。
