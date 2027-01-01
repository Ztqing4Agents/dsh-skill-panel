# 索引源：来源账本、Git 与 JSON 引擎、增删显隐

> 类型：契约
> 读者：改 `lib/market/sources/**`、`lib/routes/market.js` 或排查索引源添加/隐藏/删除链路的人
> 真源：`lib/market/sources/**`、`lib/routes/market.js`、`test/unit/{source-address,json-address,sources-store,git-cache,git-adapter,json-index,json-adapter,market-sources}.test.mjs`、`test/routes/market-sources.test.mjs`
> 更新触发：改 `sources.json` 或两种缓存的形状、Git/JSON 校验与上限、增删显隐路由或错误码时同步改本文件
> 规模上限：300

## 范围

索引源的存储、两种取源引擎与增删显隐链路：类型判据见 [data-model.md](data-model.md)，路由与错误码全貌见 [backend-api.md](backend-api.md)，弹窗交互见 [client.md](client.md)。

## sources.json 账本

- 位置 `$DSH_HOME/dsh-skill-panel/sources.json`，形状 `{schemaVersion: 1, hiddenBuiltins: [], sources: []}`。
- `sources[]` 上限 20，按 `id` 去重，数组顺序即添加顺序；其它 `schemaVersion`、坏 JSON、非对象文件一律降级为空账本。
- 每条 `{id, kind, url, ref, subdir, owner, addedAt}`，`kind` 取 `git|json`（缺省按 `git` 读）。
- 记录只存规范化描述：`id` 与 `owner` 在读写两侧重算，存储值与重算不符即丢弃。
- 显示文本现算不落盘；schema 里没有凭据字段，整份文件也不带凭据形状的键值。
- `hiddenBuiltins[]` 只认 `skillhub`、`clawhub` 两个 ID，去重、非法丢弃、缺省空数组；写侧恒带该字段。
- 损坏或不可读文件降级为空账本，不令路由失败；写侧走 `writeAtomic` 原子替换，失败抛 `E_SOURCE_SAVE_FAILED`。
- 写侧拒绝：`setHidden` 隐藏后若可见内置源数 + 自定义源数 < 1，抛 `409 E_SOURCE_LAST_VISIBLE`。
- 显示恒允许：`setHidden(id, false)` 不设下限。
- 读取只读兜底：`sources` 为空且 `hiddenBuiltins` 覆盖两个内置源时，`readSources()` 在内存里去掉 `skillhub`，不写盘。
- 默认源 `registry.defaultScopeId()` 取第一个可见源：可见内置源按 skillhub → clawhub，其次首个自定义源。
- 无 all 聚合范围：显式 `source=all` 是未知 scope，回 `400 E_BAD_QUERY`。
- 来源 ID 规则与向量不复读：Git 侧见 `git-address.js` 与 `test/unit/source-address.test.mjs`，JSON 侧见 `json-address.js` 与 `test/unit/json-address.test.mjs`。

## Git 边界：公网守卫与缓存

- 公网主机校验单一实现：`public-host.js` 的 `createHostGuard({lookup})` 给出 `assertPublicHost(url)`。
- 它先拒字面量回环与私网，再做一次 DNS 解析并拒私网、回环、链路本地结果；解析失败 `E_SOURCE_UNREACHABLE`。
- `index.js` 把同一实例注入 Git 缓存、JSON fetcher 与 registry，添加链、刷新复检、每个 JSON 跳都无法各自漂移。
- `git-cache.js` 的 `ensureFresh()`：TTL 命中且非 `force` 时零 DNS、零 git 调用。
- 过 TTL 或 `force` 时在 `ls-remote` / `build` 之前复检 `assertPublicHost`。
- 私网 ⇒ `E_SOURCE_PRIVATE_ADDRESS`，有缓存也抛；DNS 失败且有缓存且非 strict ⇒ 降级旧快照。
- 远端 HEAD 未变只续 `fetchedAt` 不克隆；克隆先落在 `.skc-clone-*` 临时目录，换位 `repo/` 失败回滚旧快照。
- 缓存 `$DSH_HOME/dsh-skill-panel/git-cache/<id>/{index.json,repo/}`，TTL 5 分钟，单源串行队列。
- `index.json` 形状 `{schemaVersion: 1, head, ref, fetchedAt, truncated, skills[]}`。
- `skills[]` 每条 `{name, dir, tree, version, description, author, files}`；同名取最浅路径再取字典序。
- 扫描跳过 `.git`、`node_modules`、软链与 gitlink；单仓上限 200 技能、候选 500，超限置 `truncated`。
- 版本取技能目录 tree hash 前 8 位：合法 SemVer（无 build、≤23 字符）⇒ `<version>+<8hex>`，否则 `git-<8hex>`；根技能用 `HEAD^{tree}`。
- `install-stage.js` 向 `plan` 传 `{now, update}`；Git 适配器只在 `options?.update === true` 时严格比版本，不符 `E_PACKAGE_INVALID`。
- `versions` 恒 `force: true, strict: true`；不可达报 `E_SOURCE_UNAVAILABLE` 而不是旧快照。

## JSON / .well-known 引擎

- 非 Git 的 `https://` 即 JSON 候选：`.json` 结尾直连，否则依次探测 `/.well-known/agent-skills/index.json`（v0.2.0）→ `/.well-known/skills/index.json`（v0.1.0）。
- 探测逐址尝试：某址解析出可用条目即返回；有址过滤后全空优先回 `422 E_SOURCE_INDEX_EMPTY`，只遇不可用地址回 `502 E_SOURCE_INDEX_INVALID`。
- 索引形态：v0.2.0 的条目 `type: 'skill-md'` 带 `url` 与可选 `digest`。
- v0.1.0 的条目用 `files` 列表，须含 `SKILL.md`；文件相对 `<基地址><name>/` 解析，越界与不安全路径拒绝。
- `archive` 的条目跳过；同名条目取首条，`description` 截到 400 字符。
- 缓存 `$DSH_HOME/dsh-skill-panel/json-cache/<id>/index.json`，形状 `{schemaVersion: 1, indexUrl, fetchedAt, skills[]}`。
- `skills[]` 每条 `{name, description, url, digest, files, version, size, overview}`。
- TTL 5 分钟，`force` 或过期才重拉；失败留旧快照，`strict` 不降级；单源串行队列，写盘原子，刷新并发 4。
- 上限：索引 1 MB、单文件 5 MB、技能 ≤200、单技能 ≤200 文件且总字节 ≤20 MB（`MAX_SKILL_BYTES`）；超限 `413 E_SOURCE_TOO_LARGE`。
- 超时：索引 10 s、单文件 30 s、连接 5 s。
- 重定向 ≤3 跳，每跳必须 https 且过 `assertPublicHost`；超跳、非 https、带凭据、指向私网或空 `location` ⇒ `502 E_SOURCE_REDIRECT`。
- digest 不符 ⇒ `E_PACKAGE_INVALID {path, digestMismatch: true}`（422），在 `plan` / `fetchFile` 校验，刷新时不丢条目。
- v0.2.0 旧快照复用：同名条目 `digest`、`url`、`description` 与当前一致且旧 `version` 非空 ⇒ 直接复用旧条目。
- 复用的条目跳过 `refreshSkill` 的 HTTP；无 `digest` 的条目照常拉取。
- 版本与 `size` 先拉完全部文件并过 `MAX_SKILL_BYTES` 再算。
- 有 digest 或仅 `SKILL.md` 时用 `hash8Of(...)`；无 digest 且多文件时按排序后的 path 逐个喂 `path`、字节、`\0` 到同一 SHA-256 取前 8 位。
- `jsonVersionOf(declared, hash8)`：严格 SemVer ⇒ `<v>+<8hex>`，否则 `sha-<8hex>`；`size` 为全部文件字节总和。
- `ensureSkillFrontmatter` 三态：有闭合 frontmatter 且 `name` 合法 ⇒ 原样；有 frontmatter 缺或非法 `name` ⇒ 注入 `name`；无 frontmatter ⇒ 合成前缀。
- 声明名与条目 `name` 不符时该条目被丢弃；缺 `description` 时回落为 `name`。
- `plan` 与 `fetchFile` 用同一函数，size 与 sha256 才一致；`versions` 恒强制 `strict`。
- 身份：`owner` = 域名 ownerHandle，`slug` = 条目 `name`，`publisherId` 恒 `''`，`packageKind: 'files'`。

## 增删显隐链路

- `market/sources` 是一条 prefix 路由，方法集 `GET`/`POST`/`PATCH`/`DELETE`；写路由共用写锁 key `market-sources`，并发写 ⇒ `429 E_INSTALL_BUSY`。
- `GET`/`POST`/`PATCH` 要求 `pathname === ROUTES.marketSources` 精确等；只有 `DELETE` 接受 `/src-<12hex>` 尾段；畸形尾路径 ⇒ `400 E_BAD_QUERY`。
- `GET` 不联网，回 `{sources, builtins, limits}`；row 形状 `{id, kind, url, ref, subdir, owner, label, address}`。
- JSON 源的 row `ref` 与 `subdir` 为空串、`label` 为 ownerHandle、`address` 为索引 URL。
- Git 源的 row `label` 为 `owner/repo`（通用主机 `<host>/<path>`）再拼 `@<ref>`、`#<subdir>`，`address` 为 canonical URL。
- `limits` 只回 `{maxSources, maxUrl}`，真源是 `store.js` 的 `MAX_CUSTOM_SOURCES` 与 `git-address.js` 的 `MAX_SOURCE_URL`。
- `POST {url}` 回 `{source: row}`：先按 Git 解析，只有 `E_SOURCE_NOT_GIT` 才退 JSON。
- 带 `#` 的非 GitHub https 地址被 Git 解析器按 fragment 拒时，也会再试一次 JSON。
- 两链都查重（`409 E_SOURCE_DUPLICATE`）与上限（`409 E_SOURCE_LIMIT`）：Git 链查完才 `assertPublicHost` 与 `ls-remote`，JSON 链先探测出最终索引 URL 才定 id。
- 随后探测、校验、先建缓存再写配置：任一步失败不写配置，并清掉已建缓存。
- Git 链首建缓存后无可用技能 ⇒ `422 E_SOURCE_EMPTY`，并删掉刚建的缓存。
- JSON 链把探测取到的索引直接交给首建缓存，不重拉同一份索引。
- `PATCH {id, hidden}`：`id` 限 `skillhub`/`clawhub`、`hidden` 必须 boolean，否则 `400 E_BAD_QUERY`；回 `{id, hidden, builtins}`。
- 隐藏后可见数 < 1 ⇒ `409 E_SOURCE_LAST_VISIBLE`；显示恒允许。
- `DELETE`：校验形状与写锁 → 清 `git-cache/<id>` 与 `json-cache/<id>` → 重写 `sources.json`。
- `DELETE` 不碰 `$DSH_HOME/skills`，已安装技能保留；删到可见源不足同样 `409 E_SOURCE_LAST_VISIBLE`。
- 形状合法但没配过的 id，`DELETE` 回 `404 E_SOURCE_NOT_FOUND`；读路由用已删源的 `src-<12hex>` 回 `404 E_SOURCE_GONE`，其它未知 id 回 `400 E_BAD_QUERY`。
- 错误码真源是 `lib/market/errors.js` 的 `MARKET_STATUS`（只点名，不抄全表），这里只点索引源核心错误码。
- 索引源核心错误码：`E_SOURCE_LAST_VISIBLE`（409）、`E_SOURCE_INDEX_INVALID`（502）、`E_SOURCE_INDEX_EMPTY`（422）、`E_SOURCE_TOO_LARGE`（413）、`E_SOURCE_REDIRECT`（502）。

## 验收

`npm test`；`test/unit/source-address.test.mjs`、`test/unit/json-address.test.mjs`、`test/unit/sources-store.test.mjs` 守地址解析与账本。
`test/unit/git-cache.test.mjs`、`test/unit/git-adapter.test.mjs`、`test/unit/json-index.test.mjs`、`test/unit/json-adapter.test.mjs` 守两种缓存、版本算法与适配器。
`test/unit/market-sources.test.mjs`、`test/routes/market-sources.test.mjs` 守四条写链路与错误码；`node scripts/check-docs-standards.mjs` 守本文档门禁。
