# 类型、判据与纯函数契约（本地面）

> 类型：契约
> 读者：改 `lib/classify.js`、`lib/scan.js`、`lib/frontmatter.js`、`lib/registry.js` 或要读 payload 的人
> 真源：上述模块的导出签名与 `test/classify.test.mjs`、`test/scan.test.mjs`、`test/frontmatter.test.mjs`
> 更新触发：改 payload 字段、判据阶梯、rank 反推表或 frontmatter 读写规则时同步改 §3.1 / §3.2；市场类型与归一化在 `docs/contracts/market-data.md` §3.8
> 规模上限：300

编号 §3.1 / §3.2 保持原值（原件见 `git show a8141eb:docs/system_design.md`）。证据记号 `EX/` `PROF/` `SHELL/` `HIDDER/` 的定义见 `docs/reference/host-plugin-page.md` §1。

2026-11-29 拆分：§3.2.5（`src/client/model.js` / `header-scroll.js`）迁入 `docs/contracts/client.md`，§3.2.6（`lib/local/rules.js`）迁入 `docs/contracts/routes.md`，§3.8（市场类型与归一化）迁入 `docs/contracts/market-data.md`，编号不变。

## 范围

本地面的数据形状与纯函数：`SkillSummary` / `ListPayload` 的类型总览（§3.1），以及 `names` / `classify` / `frontmatter` 的判据阶梯、合并规则与字节级读写（§3.2.1–§3.2.4）。

不覆盖：前端纯逻辑在 `docs/contracts/client.md` §3.2.5，`lib/local/rules.js` 的添加/删除判据在 `docs/contracts/routes.md` §3.2.6，市场面类型在 `docs/contracts/market-data.md` §3.8。

## 条款

### 3.1 类型总览（classDiagram）

```mermaid
classDiagram
    direction LR

    class HostPlugin {
        +string name
        +string[] inject
        +apply(ctx, config) void
        -resolveDshHome(config) string
    }
    class RouteTable {
        +makeRoutes(ctx, deps) WebRoute[]
        +ROUTES Map~string,string~
        -guard(req, res, method) bool
        -resolveScannedRow(name, path) ScanCandidate
    }
    class LoopbackFence {
        <<module>>
        +isLoopbackAddress(address) bool
        +isLoopbackHostname(host) bool
        +isProxiedRequest(req) bool
        +isLoopbackRequest(req) bool
    }
    class SkillScanner {
        +scanUserSkills(skillsRoot) ScanCandidate[]
        -readCandidate(dirEntry) ScanCandidate
        -lstatEntry(absPath) bool
    }
    class RegistryReader {
        +snapshotRegistry(skills, cwd) RegistryView
        +rankOfSummary(summary) int
    }
    class InstallLedger {
        +readLedger(dshHome, skillsRoot) LedgerFacts
        -readJsonDegrading(file) any
    }
    class Classifier {
        <<pure>>
        +rankOf(level) int
        +classifySkill(input) Classification
        +mergeCatalog(input) Catalog
        +buildGroups(skills) Group[]
    }
    class FrontmatterCodec {
        <<pure>>
        +parseFrontmatter(text) Frontmatter
        +stripFrontmatter(text) string
        +setDisableModelInvocation(bytes, disabled) Buffer
    }
    class AtomicWriter {
        +writeDisableFlag(file, disabled) WriteResult
        -fingerprint(stat) Fingerprint
        -verify(file, expected) void
    }
    class ProviderToggleStore {
        +read(dshHome) ProviderToggleDoc
        +setEnabled(dshHome, identity, enabled) ProviderToggleDoc
        +deserialize(raw) ProviderToggleDoc
        +serialize(doc) string
    }
    class ScanCandidate {
        +string dirName
        +string declaredName
        +string description
        +string instructionPath
        +string realPath
        +bool symlink
        +bool disableModelInvocation
        +string metaEvidence
    }
    class Classification {
        +string partition
        +string rule
        +string confidence
        +string evidence
    }
    class ClientPlugin {
        +apply(ctx) () => void
        -registerPanel(ctx) () => void
        -registerToast(ctx) () => void
    }
    class SkillCenterApi {
        +list() ListPayload
        +toggle(payload) ToggleResult
        +toggleProvider(payload) ProviderToggleResult
    }
    class PageStore {
        +getSnapshot() PageState
        +subscribe(listener) () => void
        +actions
    }
    class PageState {
        +string tab
        +string status
        +ListPayload payload
        +ApiError error
        +Map rows
        +Notice notice
    }
    class SkillsPage {
        +render() ReactElement
        -refresh() void
        -onToggle(row, enabled) void
    }
    class SkillRow {
        +render() ReactElement
    }
    class EnableSwitch {
        +render() ReactElement
    }
    class HeaderScroll {
        +attachHeader(bar) () => void
        +interpolateParts(parts, offset) Frame[]
    }
    class ToastHost {
        +render() ReactElement
    }

    HostPlugin --> RouteTable : builds
    RouteTable --> LoopbackFence : fence
    RouteTable --> SkillScanner : re-scan for identity
    RouteTable --> Classifier : merge
    RouteTable --> AtomicWriter : write
    RouteTable --> ProviderToggleStore : write
    SkillScanner --> ScanCandidate : produces
    RegistryReader --> Classifier : summaries + rank
    InstallLedger --> Classifier : R5 facts
    Classifier --> Classification : produces
    FrontmatterCodec <-- AtomicWriter : uses
    ClientPlugin --> SkillsPage : registers in main slot
    ClientPlugin --> ToastHost : registers in shell.overlay
    SkillsPage --> PageStore : reads/writes
    SkillsPage --> SkillCenterApi : fetches
    SkillsPage --> SkillRow : renders
    SkillRow --> EnableSwitch : renders
    SkillsPage --> HeaderScroll : measures header
    PageStore --> PageState : snapshot
```

### 3.2 纯函数契约（QA 可直接单测）

> 全部为**无 I/O、无 DOM、无时间依赖**的函数。参数/返回值即断言面。市场面**不参与这里的 9 级阶梯**：装出来的目录靠 R5/R6（台账与 `_meta.json` 的 `source`）命中 `installed`，**不加第 10 级**；市场侧的类型与纯函数见 §3.8。

#### 3.2.1 `lib/names.js`

```js
isSkillName(name: string): boolean
// 真: 'dev-docs-standards' | 'a1'   假: '-a' | 'a-' | 'a--b' | 'A' | '' | 'a b'
// 依据 EX/dsh-skill/lib/index.js 的 SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

isWithin(root: string, target: string): boolean     // path.relative 结果不以 '..' 开头且非绝对
identityKey(provider: string, name: string): string // `${provider || ''}#${name}`

isSafeRelativePath(value: string): boolean
// 真: 'SKILL.md' | 'references/a.md' | '.gitignore'    假: '' | '/abs' | '../x' | 'a/../b' | 'a\\b' | 'C:x' | 'a//b' | 段长 >100 | 整体 >240
// 用途：安装清单的唯一路径闸（市场侧，见 §3.8）

isUpstreamIdentity(sourceId: string, handle: string, slug: string): boolean   // 判形状，不判语义；调用方喂的是 `ownerHandle ?? publisherId`（历史拼法见下）
// 三段同时过 UPSTREAM_SOURCE_ID / UPSTREAM_OWNER / UPSTREAM_SLUG，且都不含 '..'；`market/query.js` 的上游白名单就是这三个常量的别名（一处定义两处消费，别抄第二份）
// 真: ('skillhub','ake','dev-god')    假: ('nope!','a','b') | ('clawhub','../x','y') | (undefined,…)
// Row 的三个**展示**字段（都不进 classifySkill），全由同一个「包根」推导：`originPath` = 宿主 `SkillSummary.resourceBase.path`；`pluginPackage` = 该包 `package.json` 的 `name`（内置块的分组键与标题，`link:` 安装靠它——包不在 node_modules 下时向上最多 6 层找最近的 manifest）；`pluginVersion` = 该包 `package.json.version`、`pluginDescription` = 它的 `description`（截断到 200 字符），两者非空字符串才算数值；`pluginIcon` = 该包 `package.json.icon`（或没有它时的 `exports["./icon"]` 指向的图片文件）读成的 base64 data URL（`lib/plugin-icon.js`，≤256 KiB / svg·png·jpg·jpeg·webp / 不跟随软链 / 不出包根 / 绝不加载模块式导出）。三者失败都是 null。
// `ScanCandidate.upstream` = `{sourceId, publisherId, ownerHandle, owner, slug}`，读自 `_meta.json` 的平铺键（读到 R9 那轮的 `_skc` 子对象就先拍平再读），过本判据后给出（handle = `ownerHandle ?? publisherId`，`owner` 是 ownerHandle 的浏览器拼法，供 `source:owner:slug` 缓存键原样使用）。**一层平铺，我们的八个键**：`schemaVersion`（恒 `2`）/`source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt`（epoch 毫秒，与上游 `publishedAt` 同形，读侧兼容旧 ISO 字符串），包里原有的键（上游数值 `ownerId`、`publishedAt`、任何未知键）与之同层共存、值逐字不动；上游的数值 `ownerId` 那套 id 本插件解析不了，**永不参与身份**。**三种历史形态由启动迁移（`lib/market/migrate.js`）就地改造，只改形态不补身份**：R9 嵌套（`_skc`）⇒ 拍平，`publisherId` 取 `_skc.publisherId ?? _skc.ownerId`；R8 平铺且 `ownerId` 非纯数字、又没有 `ownerHandle` ⇒ 那是 handle（最早的形态）⇒ `ownerHandle` 取它、`publisherId` 留 `""`；R8 平铺且 `ownerHandle` 在场 ⇒ 那个 `ownerId` 是本次插件的稳定 id ⇒ 搬进 `publisherId`；已是平铺但缺 `schemaVersion` ⇒ 只补版本号并把 `installedAt` 归一到毫秒。纯上游文档（没有 `source`/`installedAt`）**一个字节都不动**；`version`/`slug`/`name`/`ownerHandle` 永不改写；内容与目标一致就不写（幂等）。`publisherId` 留空的记录（上游当初没给命名空间）由下一次 `market/versions` 解析顺手补上（读侧与写侧 `plan()` 用同一个 `publisherIdOf(ref, fromBody)` 钩子，两侧不会给出不同的 id）（`lib/market/backfill.js`，只填空值、失败不影响响应）。读侧 `publisherId` 提示（`market/versions`、`market/icons`）的校验比 `owner` 宽松：非空、无空白/控制字符、≤128 字符即可，非法值按「没有提示」处理、不报错——它是命名空间的内部标识，形态不归本插件规定。身份判据不变：**不从目录名反推**、不按名字 join，也不进任何分区判据（不变式见 routes.md §3.3.1）
```

#### 3.2.2 `lib/classify.js`

```js
/** 分区判定的完整输入（每个字段都有精确来源，见注释） */
/**
 * @typedef {Object} ClassifyInput
 * @property {string}  provider            // R1：summary.provider / 自扫描恒 'filesystem'
 * @property {number}  rank                // R2：1.4.3 反推；自扫描恒 400
 * @property {boolean} symlink             // R4：lstat().isSymbolicLink()
 * @property {boolean} ledgerHit           // R5：台账任一命中
 * @property {boolean} metaSource          // R6：_skillhub_meta.json/_meta.json 有 source
 * @property {boolean} metaRelease         // R7：_meta.json 同时有我们的 publisherId + slug
 * @property {string}  dirName             // R8：目录名
 * @property {string}  declaredName        // R8：frontmatter name
 */
/**
 * @typedef {Object} Classification
 * @property {'builtin'|'local'|'installed'|'excluded'} partition
 * @property {'R1'|'R2'|'R3'|'R4'|'R5'|'R6'|'R7'|'R8'|'R9'} rule   // 命中的那条阶梯（可直接断言）
 * @property {'high'|'medium'} confidence
 * @property {string} evidence        // 只进 tooltip 的文案键，如 'evidence.metaRelease'
 */
classifySkill(input: ClassifyInput): Classification

rankOf(level: string): number       // 1.4.3 表；未知 → 600（不是 Infinity，避免 NaN 比较）
```

判定表（**首个命中即定**，与 `PRD` 的 3.1.2 节 逐条对应；`rule` 是给 QA 的断言点）：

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

冲突处理（`PRD` 的 3.1.2 节 的五条，逐条变成可断言行为）：

| 冲突 | 断言 |
| --- | --- |
| 软链 + 有来源元数据 | `classifySkill({symlink:true, metaRelease:true, …}).partition === 'local'`，`rule === 'R4'` |
| 内置 + 用户根同名 | 由 `mergeCatalog` 的 rank 裁决：bundled(600) 与 user-dsh(400) 同名时 **400 胜**，显示为本地/已安装行；runtime(250) 与 user-dsh(400) 同名时 250 胜，显示为内置行 |
| 「内置判定永远胜出」与「rank 小者胜」互斥 | **以 rank 为准**。理由：G1 的承诺是「面板显示的必须就是模型实际拿到的那一条」；若强制内置胜出，bundled(600) 会盖掉 rank 更小、模型真正拿到的 user-dsh(400) 条目，直接违背 G1。runtime(250) 的存在使两句在多数场景一致，只有 bundled 会冲突。已作为待用户拍板项 Q-B 登记 |
| R5 与 R8 相悖（有前缀但台账记为 local） | `ledgerHit` 在序 5 先命中 ⇒ `installed`。**自有台账的 `source:'local'` 记录自本版起不提供 R5 证据**（`own-record` 忽略它们，见 `docs/contracts/decisions.md` S-7）；只有其它台账或没有 `source` 的旧记录仍可让这一条成立 |
| 同名只显示一次 | `mergeCatalog` 的 `groups` 内每个 `name` 出现一次。「影子」判据不问这里：`excluded` 的赢家根本不在 `groups` 里，所以添加侧改用 `lib/local/rules.js` 的 `shadowOf`（见 §3.2.6） |

#### 3.2.3 `lib/classify.js` 的合并函数

```js
/**
 * @typedef {Object} MergeInput
 * @property {ScanCandidate[]} scanned      // 自扫描（rank 恒 400）
 * @property {RegistrySummary[]} registry   // ctx.skills 快照（已附 rank）
 * @property {LedgerFacts} ledger
 * @property {string} skillsRoot
 * @returns {{groups: Group[], excluded: number, diagnostics: string[]}}
 */
mergeCatalog(input: MergeInput): Catalog
```

不变量（QA 可写成 property test）：

1. 输出的所有 `name` 全局唯一（三分区合起来）。
2. 每条输出的 `rank` 等于输入中同名候选的最小 rank；若并列则来自 `scanned`。
3. `excluded + Σ|groups| === 输入中不同 name 的个数`。4. 输入含 `PRD` 的 3.1.3 节 的五条 fixture 时：`dev-docs-standards → local/R4`、两个 `clawhub-* → installed/R7`、两个 `indiv-* → installed/R8(medium)`。

#### 3.2.4 `lib/frontmatter.js`（字节级）

```js
/** @returns {{ next: Buffer, changed: boolean, inserted: boolean, frontmatter: Frontmatter }} */
setDisableModelInvocation(original: Buffer, disabled: boolean): Rewrite
```

保真清单（每条都是断言）：

| 属性 | 要求 |
| --- | --- |
| BOM（`EF BB BF`） / 行尾风格 | 有则保留在输出开头、位置不变；行尾逐行保留（CRLF 文件写完仍是 CRLF，混排文件逐行不变） |
| 其它 frontmatter 行 / 目标键已存在 | 其余字节不变（含空行、缩进、折叠/块标量、注释行）；目标键只替换该行的**值**，保留原前缀空白与行尾注释 |
| 目标键不存在 / 正文与结尾分隔符之后 | 追加为 frontmatter 块内**最后一个顶层键之后**的新行（行尾跟随块内风格）；正文与结尾分隔符之后完全不变（`match[2]` 的原字节切片） |
| 幂等 / 无 frontmatter | `f(f(x,true),true) === f(x,true)`（`changed === false`）；无 frontmatter 时抛 `NO_FRONTMATTER`（路由映射成 409 `E_NOT_WRITABLE`，绝不新建块）；写侧 `scanBlock` 校验首行（去可选 CR 后）严格为 `---`，正文里的 Markdown `---` 分隔线不算块（`...` 仍可作闭合符） |

**读侧契约（`parseFrontmatter` / `stripFrontmatter`）**——写入器与解析器解耦：写入器只替换 `disable-model-invocation` 那一行，本节的解析规则只影响**读出什么值**，不影响写回什么字节。
```js
/** @returns {{name?: string, description?: string, displayName?: string, disableModelInvocation: boolean, present: boolean}} */
parseFrontmatter(text: string): Frontmatter
```

| 值类型 | 规则（与宿主 `yaml` 的 `parse` 对齐，宿主即用它读 frontmatter） |
| --- | --- |
| 普通标量 | 先 trim；首字符为引号且找到成对闭合引号（双引号按 `\"` 识别转义、单引号按 `''` 识别转义）且其后仅空白或 `#` 注释 ⇒ 返回引号内原值（**不解码转义**；引号内的 `#` 不剥）；否则按旧规则剥引号外行尾 `#` 注释再 trim（无引号 `C# / #1` 仍在 `#` 前截断）；**`displayName` 顶层 `display-name` 优先，缺失时取 `metadata:` 块内的 `displayName`**（行级、只认缩进键；块内其它键与嵌套块标量正文都跳过；带引号/不带引号都收） |
| 折叠块标量 `>` | 指示符本身**不是值**；正文行之间以**一个空格**连接；`n` 个连续空行折成 `n-1` 个 `\n`（空行成段） |
| 字面块标量 `\|` | 正文行之间保留 `\n`，空行保留为空行 |
| 缩进更深的续行 | 缩进**深于**正文公共缩进的行按字面保留（其换行不被折叠），行内额外缩进原样保留——这是行内列表/代码块不被压平的唯一规则 |
| 公共缩进 | 取正文非空行的最小缩进，逐行剥离；块可以整体更靠右（不要求 2 空格） |
| `-` / `+` / 缺省（chomping） | `-` 去掉末尾换行；缺省(clip) 保留**一个**末尾 `\n`；`+` 保留全部末尾换行 |
| 标量边界 | 正文遇到**非空且不缩进**的行即结束（同级键或闭合 `---`）；指示符后允许行尾 `# 注释` 与可选缩进数字 |
| 空正文（`description: >` 紧跟同级键） / 布尔字段 | 值 `''`（扫描层当作「没有 description」跳过，与宿主 `stringField` 的 `length > 0` 一致）；布尔字段的块标量形式同样接受，值按 `true/false/yes/no/on/off/1/0` 判定 |

真机样本：`~/.dsh/skills/clawhub-wpank--ui-design/SKILL.md` 的 `description: >` + 三行缩进正文 → 三句以空格连接、末尾一个 `\n`；修复前该行被读成一个 `>`（QA 报告 KI-2）。

## 验收

用例编号即验收：K1–K5（判据阶梯 / rank / 同名裁决，`test/classify.test.mjs`）、K7–K10（frontmatter 保真，`test/frontmatter.test.mjs`）、K11–K12（扫描，`test/scan.test.mjs`）。市场类型的那一半见 `docs/contracts/market-data.md` 的验收。
