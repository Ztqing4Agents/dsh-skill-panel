# 市场类型与归一化

> 类型：契约
> 读者：改 `lib/market/normalize.js`、`lib/market/query.js`、`lib/market/sources/**`，或要读市场 payload 的人
> 真源：`lib/market/**` 的导出签名与 `test/unit/market-normalize.test.mjs`、`test/client/market-model.test.mjs`、`test/unit/market-query.test.mjs`
> 更新触发：改 `MarketItem` / `MarketDetail` / `MarketVersions` / `SourcePage` 的字段、缺值不变式或归一化算法时同步改本文件
> 规模上限：300

2026-11-29 从 `docs/contracts/market-data.md` §3.8 迁出，编号保持原值（原件见 `git show a8141eb:docs/system_design.md`）。

## 范围

市场面的数据形状与归一化：四个类型的字段表（§3.8.1）与 `normalize.js` / `mergeBatches` 的纯函数契约（§3.8.2）。

不覆盖：判据阶梯与 rank 反推（`docs/contracts/data-model.md` §3.1 / §3.2）、路由出参与错误码（`docs/contracts/market-routes.md` §8.6）、上屏取值链（`docs/contracts/market.md` §7.4）。

## 条款

### 3.8 市场类型与归一化纯函数

#### 3.8.1 `MarketItem` / `MarketDetail` / `MarketVersions` / `SourcePage`

四个类型的**形状与类型**在下面；每个字段的来源、缺失怎么补、为什么这么定，统一在 `docs/contracts/market.md` §7.4 的字段表，本节不复述——**两个例外以本节为真源**（`market.md` §7.4 的那两行只留指针）：`summary` 的两槽位取值形状（下面第 2 条）与 `iconUrl` 的形态判定和降级（第 4 条）。

```ts
// MarketItem —— 市场页唯一的渲染输入，也是去重键的来源
type MarketItem = {
  sourceId: string; id: string;
  owner: string | null; publisherId: string | null; slug: string | null;
  displayName: string; summary: string;
  iconUrl: string | null; author: string | null;
  version: string | null; downloads: number | null;
  saves: number | null; score: number | null; tags: string[];
  updatedAt: number | null; category: string | null; packageKind: string;
};

// MarketDetail —— market/detail 的 data
type MarketDetail = {
  item: MarketItem; iconUrl: string;
  overview: string; declaredName: string; nameValid: boolean;
  installTo: string; files: { path: string; size: number }[]; filesComplete: boolean;
};

// MarketVersions —— market/versions 的 data（新的在前，不排序、不过滤，保留前 50 条）
type MarketVersions = {
  source: string; owner: string; slug: string; namespace: string | null;
  resolvedOwner: string;   // 这次答案实际属于哪个 handle；owner 仍是请求回显，两者可不等
  latest: string | null; versions: { version: string; publishedAt: number | null }[]; total: number;
};
```

`MarketItem` **只加 `publisherId` 一列**（发布者的稳定 id，来自 `publisherIdOf(raw)`；SkillHub 行取 `namespace.displayName`，ClawHub 行取 `upstream_owner_login`，缺则 `null`）。它服务卡片认领：`market/installed` 的 `claimsById` 表按 `${publisherId}:${slug}` 建键，卡片拿自己这一列去查，Host 看不到卡片也能把「改了命名空间的那份安装」认回来（判定与理由见 `docs/contracts/decisions.md` 附录 AD）。`owner` 仍是**当前 handle**，仍是请求参数，**仍是 `id` 与三处缓存键的组成部分**——`id` 公式一个字都没改，所以没有任何键要迁移；`publisherId` 不进任何键。

`SourcePage`（`list` / `search` 的返回）= `{items: MarketItem[], next: string|null, total: number|null}`：`next` 由 `encodeCursor` 产出、客户端原样回传（`null` = 没有下一页），`total` 只有 SkillHub 给。

「缺 = null」不变式（逐条可断言）：

1. 每个字段都存在，不出现 `undefined`；上游没给的一律 `null`，`downloads`、`saves`、`score` 不补 `0`、`version` 不补 `'latest'`、`category` 不补 `''`、**`tags` 是 `[]` 不是 `null`**。
2. `id` 全仓库唯一；同一 `id` 出现两次时保留第一次出现的那条（浏览器侧 `mergeBatches` 负责）；`installTo` 在 `nameValid === false` 时等于 `skillsRoot` 本身（不吃掉最后一级目录名），界面据此显示「不能安装」。`overview` 不含 frontmatter 分隔行与 `name:`/`description:` 头字段。**描述的两槽位**：上游把描述拆成「原文槽位 + 中文槽位」，两个槽位各有两种拼法——列表行 `description` / `description_zh`，详情 `skill` 是 `summary` / `summary_zh`；`summaryTextOf()` 按 `description_zh` → `summary_zh` → `description` → `summary` → `''` 取，所以 `MarketItem.summary` 是**折叠后的单字符串**（截断发生在选定之后，见 §3.8.2 第 2 条）。
3. 卡片与详情**不显示任何时间**：`updatedAt` 只影响顺序。**唯一例外**：已安装详情的版本展开列表显示 `publishedAt`（上游 `createdAt`，格式化成 `YYYY-MM-DD`）——不同字段、不同页面，登记在 `docs/contracts/decisions.md` 附录 R-1。
4. `iconUrl` 只有两种合法形态：① 绝对 `https:`（可解析即接受，**不做 host/path 白名单**——两个图床都是逐技能真图）；② `null`。`http:`、相对路径、空值与非字符串归 `null`；`null` 与**加载失败**都是「回落首字母头像」，破图由浏览器侧 `onError` 兜住。`lucide:FileText` 与 `/api/v1/skill-icons/<64hex>` 两种旧形态不存在（随 `clawhub.ai` 与两条代理路由一起退场）。

#### 3.8.2 `lib/market/normalize.js` 与 `mergeBatches` 的纯函数契约

```js
// lib/market/normalize.js —— 无 I/O、无时钟
textOrNull(value): string|null / numberOrNull(value): number|null / finiteOrNull(value): number|null / timestampOrNull(value): number|null / mirrorOwnerOf(raw): string|null   // 空串与不可解析 → null；numberOrNull 取整、finiteOrNull 不截断（score 是连续分）；mirrorOwnerOf 取原生 ClawHub owner（upstream_owner_login → 剥 clawhub_ → null）
clampLine(value, max) / clampBlock(value, max): string / tagListOf(value): string[] / summaryTextOf(raw): string   // 单行折叠 / 保留换行，超长截断 / 标签：≤3 条、取 subCategories[].name、去重、保留大小写 / 描述两槽位取值链（description_zh → summary_zh → description → summary → 空串，永不 null），见 §3.8.1 第 2 条
marketId(sourceId, owner, slug): string    // `${sourceId}:${owner ?? ''}:${slug ?? ''}`；marketItem(fields): MarketItem 补齐字段（上表）
namespaceIdOf(raw): string|null             // 读 `namespace.displayName`，非空字符串才收；给 `lib/market/identity.js` 的判定当候选证据
publisherIdOf(raw): string|null             // **`publisherId` 的唯一取值点**：`upstream_owner_login` 优先（ClawHub 原生 login，认领前后不变），否则回落 `namespaceIdOf(raw)`；缺则 null
fromSkillhubListItem(raw, packageKind?): MarketItem|null / fromMirrorRow(raw): MarketItem|null   // 后者按 raw.source 折叠身份（两个适配器共用）
fromSkillhubDetail(raw, packageKind?): MarketItem|null / fromClawhubMirrorItem(raw, packageKind?): MarketItem|null   // 镜像条目：复用 fromSkillhubListItem 的字段读取，owner 取 upstream_owner_login，id 重拼，version 过 versionLike
fromClawhubMirrorDetail(raw, owner): MarketItem|null        // 镜像详情：字段同 SkillHub，身份用调用方解析出的原生 owner（detail() 用）
overviewOf(sourceText, fallback?): string   // stripFrontmatter → 正文；空则回落 fallback；declaredNameOf(sourceText): string / nameIsValid(name): boolean   // 声明名，及其是否合文法
sortByUpdatedDesc(items): MarketItem[]      // 新的降序数组；null 时间排最后，相等时保持原序
```

```js
// lib/market/identity.js —— 「是不是同一个技能」的唯一实现点，无 I/O、无时钟
identityKeyOf({source|sourceId, owner, slug}): string   // `${source}:${owner}:${slug}`，与 marketId 逐字同源（缓存键与去重键都是它）
slugKeyOf({source|sourceId, slug}): string               // `${source}:${slug}` —— claims 的键，也是浏览器 claimKeyOf 的产物（两侧逐字相同）
sameSkill(a, b): 'exact'|'drifted'|'none'                // source+slug 逐字相等即同一技能；owner 相等是 exact，不等是 drifted；其余 none
pickRow(record, rows, {complete}): {owner, namespaceId, tier:'exact'|'unique'}|null   // record 可带 publisherId（也认旧拼法 ownerId / namespaceId）与 ownerHandle（`owner` 是 ownerHandle 的旧拼法）
```
`pickRow` 的四档，**只按强弱排序、任一档不命中都往下走（不许否决）**——ClawHub 的发布者 id 在认领那一刻会变一次，任何「两侧都有 id 就必须相等」的写法都会否掉唯一正确的行：

1. **记录侧稳定 id**：仅当记录是**新形态**（`publisherId` 与 `ownerHandle` 都非空，这是它与「id 槽里装的是 handle」的老记录的唯一区别）；命中条件是候选行答得出这个 id 的任一拼法（`namespace.displayName` 或 ClawHub 原生 login）；
2. **别名 × `namespace.displayName`**：记录的 `ownerHandle` / `publisherId` 逐个去比候选行的 `displayName`。老记录若恰好把真 id 装在 id 槽里，靠这一档认回；
3. **别名 × 当前 handle**：同上一档比的是候选行的当前 handle（`upstream_owner_login ?? namespace.handle`）。老记录装的是 handle、以及「认领后 id 变了但 handle 没变」都由它兜住；
4. **候选集内唯一**，且唯一档要求 `complete === true`（该次 `keyword=` 查询的 `data.total` 被这一页覆盖）。

第 1–3 档**允许跨 source**：`source` 只是装机时的归类，认领会把 `community` 重标成 `clawhub`，而依据是「同一发布者 + 同一 slug」，比「候选集唯一」强。前三档多条命中一律继续往下走，不猜。`slug` 在一个 source 内**不全局唯一**（实测 `dev-expert` 有 4 条），所以唯一性永远是「候选集内的性质」，不是 URL 的性质；不使用名字、顺序或相似度去挑。

契约要点：

1. **同一个上游响应重复喂进去，输出必须逐字段相同**（无随机、无时钟、无缓存）。2. `fromSkillhubListItem` 的 `owner` 取自 `namespace.handle`；缺失时 `owner = null` 且该条不可安装（不猜、不补）。`summary` 超 400 字符时截断并以 ASCII `...` 结尾。
3. `fromClawhubMirrorItem` **认不出身份就返回 `null`**（`upstream_owner_login` 缺且 `namespace.handle` 不是 `clawhub_<owner>`、或 `slug` 为空）：装不上的卡片不如不出现；`version` 过 `versionLike()`，像 id 的串一律 `null`。

```js
// src/client/domains/market/model.ts —— 合并只在这里发生，纯函数、node 可直测
marketKeyOf(item): string   // item.id，缺则 `${sourceId}:${owner}:${slug}`
claimKeyOf(item): string    // `${sourceId}:${slug}`，与 Host 的 slugKeyOf 逐字相同；只用来查 claims 表，不含任何判定
ledgerRecordFor(market, item): object|null   // `installed[marketKeyOf(item)]` 优先，其次 `claims[claimKeyOf(item)]`；顺序与 Host 同序
metaSegments(item) / authorTextOf(item) / statSegments(item, locale?) / ratingOf(item) / ratingTextOf(rating) / countText(value, locale?)   // 作者行的段（@owner/slug + 版本）／handle 三级回落／三格数字槽（**顺序 评分·下载·收藏**，两格计数按 locale 缩写）／score 折 4.0–5.0／一位小数字符串（不走 Intl）／紧凑计数（locale 空则退回运行时默认）
mergeBatches(pages: {sourceId: string, items: MarketItem[]}[], options?: {existing?: MarketItem[]}): MarketItem[]
```

`mergeBatches` 的语义（每条都是断言）：**不交错、不排序**（2026-11-09 队长裁决取消 1:1 交错与「让位」）。

- `existing` 原样保留在前；新一页的条目按 `pages` 给的**来源顺序整段拼接**（先第一个源那一页的全部，再第二个源的），已有项的相对顺序永不被打乱。**函数不排序**：`updated` 的页内顺序由适配器负责（`sortByUpdatedDesc`），跨源不重排。
- 去重按 `marketKeyOf`：同一个 key 第二次出现即丢弃，**保留第一次出现的条目**；短页照收（n < limit 就只追加 n 条），「还有没有下一页」只看 `next === null`、不看本页条数；输入为空时返回 `existing` 的副本，函数不修改任何入参。

## 验收

- `test/unit/market-normalize.test.mjs`（K28–K31 的字段与缺值不变式）、`test/client/market-model.test.mjs`、`test/unit/market-query.test.mjs`（查询键与三条轴）逐条绿。
- 字段表与代码同轮改：`normalize.js` 加的字段必须在本文件 §3.8.1 有行，缺一即视为没写完。
