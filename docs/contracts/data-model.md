# 数据模型：类型、判据与纯函数

> 类型：契约
> 读者：改 `lib/classify.js`、`lib/scan.js`、`lib/frontmatter.js`、`lib/registry.js`、`lib/market/**` 或读 payload 的人
> 真源：上述模块与 `lib/market/sources/**` 的导出签名、`src/client/shared/types.ts` 与 `test/unit/classify.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`
> 更新触发：改 payload 字段、判据阶梯、rank 反推、frontmatter、身份判据、归一化或索引源数据形状时改本文件
> 规模上限：300

## 范围

本地面与市场面的数据形状、判据阶梯与纯函数契约。字段清单与类型以源码导出（`src/client/shared/types.ts`、`lib/**`）为唯一真源，本文件只写不变量与边界；接口见 [backend-api.md](backend-api.md)，前端消费见 [client.md](client.md)。

## 本地面类型与判定

### 名称与身份键

`lib/names.js` 定义身份与路径文法：`isSkillName` 为 `^[a-z0-9]+(?:-[a-z0-9]+)*$`；`isAbsoluteSkillFile` 判绝对路径且以 `SKILL.md` 结尾；`isWithin` 判 `path.relative` 不以 `..` 开头且非绝对；`identityKey(provider, name)` 为 `${provider || ''}#${name}`；`isSafeRelativePath` 是安装清单唯一路径闸（拒空、绝对、`..`、反斜杠、盘符、`//`、段长 >100、整体 >240）。
`isUpstreamIdentity` 判上游三段形状（`lib/market/query.js` 复用）；`upstream` 是展示字段不进 `classifySkill`，`sourceId` 只做形状校验，客户端按 `MARKET_SOURCE_IDS` 兜底。

`Row` 的展示字段（`originPath`、`pluginPackage`、`pluginVersion`、`pluginDescription`、`pluginIcon`、`version`）由同一包根推导，不进 `classifySkill`、不参与同名裁决：`originPath` 来自 `SkillSummary.resourceBase.path`；`pluginIcon` 由 `lib/plugin-icon.js` 读包根 `package.json` 的 `icon` 或 `exports["./icon"]`（≤256 KiB、svg/png/jpg/jpeg/webp、不跟软链、不出包根），失败 `null`；`version` 只来自 `_meta.json`，非字符串/空串/>64 字符为 `null`。

### 分级判据

`classifySkill(input)` 首个命中即定，输入全部来自扫描事实（`provider`、`rank`、`symlink`、`ledgerHit`、`metaSource`、`metaRelease`、`dirName`、`declaredName`），输出 `partition`/`rule`/`confidence`/`evidence`：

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

`mergeCatalog({scanned, registry, ledger, skillsRoot})` 先按 name 取 rank 最小者（同 rank 自扫描优先）再判胜者级；`excluded` 不进三分区、只计 `excludedCount`；`buildGroups` 按 `builtin`/`local`/`installed` 分组，组内按 name 码点排序；输出 name 全局唯一，`excluded + Σ|groups|` 等于输入不同 name 数。
**同名裁决取 rank 小者，不设「内置永远胜出」**；`rankOf(level)` 未知返回 600（非 Infinity）；`rankOfSummary` 反推表见 [architecture.md](architecture.md)，`lib/local/rules.js` 的 `shadowOf` 用同一张表。

### 扫描与直读

`lib/scan.js` 的 `scanUserSkills`、`readSkillCandidate`、`readSkillContent` 是磁盘读侧：条目先 `lstat` 判软链，再 `realpathSync(entry)` 取 `<realDir>/SKILL.md`；`realPath` 只用于 tooltip，不参与写入决策；新鲜扫描不缓存。

### frontmatter 读写

`lib/frontmatter.js` 的 `setDisableModelInvocation(original, disabled)` 只做字节手术：保留 BOM、逐行 CRLF/LF、缩进、行尾注释与行序；目标键存在只替换该行值，不存在则追加为块内最后一个顶层键之后的新行；启用写 `false` 不删键；`changed === false` 不写盘；无 frontmatter 抛 `NO_FRONTMATTER`（`409 E_NOT_WRITABLE`，绝不新建块）；写侧与读侧是**两套规则**。

`parseFrontmatter`/`stripFrontmatter` 负责读：普通标量 trim、成对引号保留原值不解码、无引号剥行尾注释，`display-name` 优先于 `metadata:` 块的 `displayName`；折叠块 `>` 单空格连接、n 个空行折 n−1 换行；字面块 `|` 保留换行与空行；chomping `-` 去末尾换行、缺省留一个、`+` 留全部；空正文视作无 description；布尔接受 `true/false/yes/no/on/off/1/0`。

### 台账与自有存储

`lib/ledger.js` 只读四台账（`installed.json`、`repositories.json`、`.skills-lock.json`、自有记录），损坏降级不令 `list` 失败；`$DSH_HOME/dsh-skill-panel/provider-toggles.json` 是本插件开关存储。

`_meta.json` 只有一层 `schemaVersion: 2` 平铺八键：`schemaVersion`（恒 `2`）、`source`、`publisherId`、`ownerHandle`、`slug`、`version`、`name`、`installedAt`；上游数值 `ownerId`、`publishedAt` 与未知键原样保留只读，`ownerId` 永不参与身份。写盘只补不改，无启动迁移、无旧拼法兼容。
自有台账 `$DSH_HOME/dsh-skill-panel/installed.json` 为 `{version: 2, installs: [...]}`，每条是目录缓存副本、非真源；`publisherId` 空值由 `lib/market/backfill.js` 在 `market/versions` 响应后补齐（不联网、不改版本、只填空值）。

## 市场面类型与归一化

### MarketItem 与三个返回类型

`MarketItem`、`MarketDetail`、`MarketVersions`、`SourcePage` 的字段清单以 `src/client/shared/types.ts` 与 `lib/market/normalize.js` 的构造器为唯一真源，不变量如下：

- `MarketItem` 的「缺 = null」：每个字段都在、不出现 `undefined`；上游没给的一律 `null`，`downloads`/`saves`/`score` 不补 `0`、`version` 不补 `'latest'`、`category` 不补 `''`、**`tags` 是 `[]` 不是 `null`**；`id` 全仓唯一、重复保首条；`installTo` 在 `nameValid === false` 时等于 `skillsRoot`；`overview` 不含 frontmatter。`SourcePage.next` 由 `encodeCursor` 产出、客户端原样回传，`total` 只有 SkillHub 给。
- 描述两槽位由 `summaryTextOf()` 按 `description_zh → summary_zh → description → summary → ''` 折叠截断；卡片与详情不显示时间（`updatedAt` 只影响顺序），例外是详情版本展开列表显示 `publishedAt`（`YYYY-MM-DD`）；`iconUrl` 只允许绝对 `https:` 或 `null`，`http:`、相对路径、非字符串与加载失败回落首字母头像。

`publisherId` 装发布者**稳定 id**（SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login` 优先回落 `displayName`，缺则 `null`），`owner` 当刻 handle；`id` 公式 `${sourceId}:${owner}:${slug}` 与三处缓存键不变，`publisherId` **不进任何键**，也不从目录名反推。

### normalize 与身份匹配

`lib/market/normalize.js` 无 I/O、无时钟，只产出新对象：`clampLine`/`clampBlock` 截断、`tagListOf` 取 `subCategories[].name`（≤3、去重、保大小写）、`summaryTextOf` 折叠描述；身份与适配器构造器、`sortByUpdatedDesc` 以源码为准。同一上游响应重复喂入输出逐字段相同；`fromSkillhubListItem` 的 `owner` 取自 `namespace.handle`，缺则 `null` 且该条不可安装；`fromClawhubMirrorItem` 认不出身份返回 `null`。

`lib/market/identity.js` 是「同一技能」的唯一实现点（`identityKeyOf`、`slugKeyOf`、`sameSkill`、`pickRow`）。`pickRow` 只认 `publisherId` 与 `ownerHandle`，按「记录侧稳定 id → 别名 × `namespace.displayName` → 别名 × 当前 handle → 候选集内唯一（需 `complete === true`）」四档只往下走、绝不否决；多条命中继续往下走，不猜、不用名字/顺序/相似度。`slug` 在单个 source 内不全局唯一，唯一性是候选集内的性质。

### query 纯函数与三条轴

`lib/market/query.js` 定义查询白名单、游标编解码与 URL 拼装：`SCOPES_OF_LIST` 只有 `skillhub`/`clawhub` 与已注册自定义源（无 `all`，显式 `source=all` 即 `400 E_BAD_QUERY`）；未传 `source` 由路由落当前首个可见来源（`registry.defaultScopeId()`）；`SOURCE_IDS` 两值 `skillhub`/`clawhub`（`enterprise` 折叠进 `skillhub`）。
值进上游 URL 前过闭合字符类+`..` 检查+`URL.searchParams.set`+origin 断言；不可解码游标回 `400`；筛选变化清游标与 items；末页以 `data.total` 判（无 total 才退回短页）；分类计数按 scope 各算、缓存 key 用 `sourceParam`；排序在源侧完成。

自定义源 id（`^src-[0-9a-f]{12}$`）进 `list`/`detail`/`install`/`versions`/`icons` 身份位；`src-<12hex>` 未注册为 `404 E_SOURCE_GONE`，其余未知 id 仍 `400 E_BAD_QUERY`；`parseListQuery` 另读 `refresh=1`，Git/JSON 源 `category` 恒空。

`src/client/domains/market/model.ts` 的 `mergeBatches` 不交错、不排序：`existing` 原样在前，新页按 `pages` 来源顺序整段拼接，按 `marketKeyOf` 去重保首条；短页照收，只看 `next === null` 判末页，不改入参。

## 索引源与 Git/JSON 缓存

### sources.json 与来源 ID

- `$DSH_HOME/dsh-skill-panel/sources.json` 为 `{schemaVersion: 1, hiddenBuiltins: [], sources: [...]}`；`hiddenBuiltins` 只保留 `'skillhub'`/`'clawhub'`（去重、非法丢弃，缺失按 `[]`），写恒带。每条存 `{id, kind, url, ref, subdir, owner, addedAt}`：`kind` 取 `'git'|'json'`（缺省 `'git'`，无该字段照读，其它值丢弃）；显示文本现算不落盘、无凭据；上限 20；损坏降级空表，写侧原子替换；`normalizeSourceRecord` 按 `kind` 重算 id 与 owner。
- Git：canonical = 规范化 https URL + GitHub `/tree/<ref>[/<subdir>]`（通用主机 `@<ref>#<subdir>`），`id = 'src-' + sha256(canonical).hex.slice(0,12)`（`^src-[0-9a-f]{12}$`）；规范化去 `.git` 与尾斜杠、host 与 GitHub owner/repo 小写、ref/subdir 保大小写。
- Git 档：`owner/repo`、GitHub 仓库或 `/tree/...`、通用 `https://<host>/<path>.git`（仅 https，拒私网回环与凭据）；向量：`acme/skills` ⇒ `src-9ae16c8da8a5`、`/tree/dev` ⇒ `src-eb0ec0b343da`、`/tree/dev/skills/pdf` ⇒ `src-b3dcc8116028`、`/tree/main` ⇒ `src-204a276b9524`、`https://example.com/tools/repo.git` ⇒ `src-5055544a1739`。
- JSON（`json-address.js`）：非 Git 的 `https://host[/path]` 即候选，`.json` 直连，否则探测 `/.well-known/agent-skills/index.json` → `/.well-known/skills/index.json`；canonical = 小写 host、去默认端口与尾斜杠（根 `/`）；`id` 同 `jsonSourceIdOf` 公式；`ownerHandle` = 小写 host 去 `www.`（过 `UPSTREAM_OWNER`、≤64、不含 `..`），否则 `json-`+sha256(host) 前 12 位。
- JSON 记录：`url`=最终索引 URL、`ref`/`subdir` 恒 `''`、`owner`=ownerHandle、`id`=jsonSourceIdOf(url)、`label`=ownerHandle、`address`=indexUrl；存储值与重算不符即丢弃。向量：`agentskills.io` ⇒ `src-dc78d1200150`、`skills/index.json` ⇒ `src-d095f524c815`、`isitagentready.com` ⇒ `src-0e3e469c0e54`、`x.com/index.json` ⇒ `src-c0488d687ada`、`example.com/index.json` ⇒ `src-f114d2e93cb1`。
- `GET market/sources` 的 `row` 为 `{id, kind, url, ref, subdir, owner, label, address}`：Git `label`=`owner/repo@<ref>#<subdir>`、`address`=canonical URL；JSON `label`=ownerHandle、`address`=url。

### Git 技能身份、index.json 与版本

- 身份：`owner` = 仓库命名空间（GitHub owner 段；通用主机首段、末段回退，兜底 `repo`），`slug` = frontmatter 声明名，`publisherId` 恒 `''`；`_meta.json` 仍 `schemaVersion: 2` 八键；Git 行 `MarketItem.id = ${sourceId}:${owner}:${slug}`、`iconUrl`/`category` 为 `null`、`packageKind: 'files'`。
- `git-cache/<id>/index.json` 为 `{schemaVersion: 1, head, ref, fetchedAt, truncated, skills: [{name, dir, tree, version, description, author, files}]}`；同名按 frontmatter 声明名去重取最浅路径+字典序；单仓 200 技能、候选 500；跳过 `.git`、`node_modules`、软链（120000）与 gitlink（160000）；单技能 ≤200 文件 20 MiB。
- 版本 = 技能目录 tree hash 前 8 位；合法 SemVer（无 build、≤23 字符）⇒ `<version>+<8hex>`，否则 `git-<8hex>`；根技能 `HEAD^{tree}`。
- 缓存 `$DSH_HOME/dsh-skill-panel/git-cache/<id>/{index.json,repo/}`，TTL 5 分钟；过期后在 `ls-remote`/`build` 前复检 `assertPublicHost`（`E_SOURCE_PRIVATE_ADDRESS` 有缓存也抛，DNS 失败有缓存且非 strict 降级）；`versions` strict 不可达报 `E_SOURCE_UNAVAILABLE`。
- Git 适配器不挂 icons/categories/counts；`bootstrap ?source=src-*` 回 `categories: []`；安装更新走 `installLocked`/`updateLocked`；`plan` 现算 size 与 sha256，`fetchFile` 只认清单路径并拒软链；`publicUrlOf` Git 源回仓库/技能目录 URL、已删源 `null`；`plan` 仅 `update===true` 严格比版本。

### JSON 索引源：缓存、版本与身份

- 缓存 `$DSH_HOME/dsh-skill-panel/json-cache/<id>/index.json` 为 `{schemaVersion: 1, indexUrl, fetchedAt, skills: [{name, description, url, digest, files, version, size, overview}]}`：TTL 5 分钟，`force`/过期才重拉，并发 4；单源串行队列，写盘原子，失败留旧快照（`strict` 不降级）。
- 版本 = 最终 SKILL.md 的 `version` 严格 SemVer（无 `+`、≤23 字符）⇒ `<version>+<8hex>`，否则 `sha-<8hex>`；`8hex` 取 `digest` 的 `sha256:` 后前 8 位或 sha256(最终 SKILL.md) 前 8 位，须过 `VERSION`。
- `ensureSkillFrontmatter(text, {name, description})` 三态：有闭合 fm 且 `name` 合法 ⇒ 原样（与条目 `name` 不同则丢弃）；有 fm 但 `name` 缺/非法 ⇒ 闭合 `---` 前注入 `name`（缺 description 补）；无 fm ⇒ 前缀 `---\nname: <name>\ndescription: "..."\n---\n` 后接原文；`plan`/`fetchFile` 同一函数，size/sha256 一致，description 缺省用 `name`。
- JSON 身份：`owner`=域名 `ownerHandle`，`slug`=索引条目 `name`，`publisherId` 恒 `''`，`packageKind: 'files'`，`MarketItem.id`、`iconUrl`/`category` 与 Git 同；`detail.files` 每项 `{path, size}`；`versions` 恒 `force:true, strict:true` 后回单版 `{namespace: owner, resolvedOwner: owner, latest, total: 1, publisherId: ''}`。
- `bootstrap.sources` 只含**可见**来源（未隐藏内置源 skillhub→clawhub + 自定义源按添加序）；隐藏的内置源仍注册（`sourceById` 命中）；索引 `digest` 不符 ⇒ `422 E_PACKAGE_INVALID {path, digestMismatch: true}`（`plan`/`fetchFile` 时校验）。

## 验收

`npm test`；`test/unit/classify.test.mjs`、`test/unit/scan.test.mjs`、`test/unit/frontmatter.test.mjs`、`test/unit/market-normalize.test.mjs`、`test/unit/market-query.test.mjs`、`test/client/market-model.test.mjs` 守判据阶梯、frontmatter 保真、缺值不变式与合并语义。
