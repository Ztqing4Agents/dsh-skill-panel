# 路由、写盘与错误码

> 类型：契约
> 读者：加改路由、参数白名单、错误码、请求围栏或写盘实现的人
> 真源：`lib/routes.js`、`lib/routes/{wrapper,context,skills,market,local}.js`、`lib/write-skill.js`、`lib/loopback.js`、`lib/http.js`、`lib/shared/errors.js`、`lib/local/errors.js`、`lib/market/errors.js`、`test/routes/*.test.mjs`
> 更新触发：改路由表、访问策略、错误码状态、body 上限、写盘步骤或 add/remove 判据时同步改本文件
> 规模上限：300

## 范围

十五条 **exact** 路由（`kind:'exact'`，注册返回 disposer）：本地面 7 条（#1–#4、#14、#17、#18）与市场面 8 条（#5–#9、#11、#15、#16）。`#` 是历史编号，不重排也不复用；#10、#12、#13 退役留空。具体路径与状态映射以 `lib/routes.js` 的 `ROUTES` 与源码错误表为唯一真源，本文件只写契约边界与不变量；流程见 [flows.md](flows.md)。

## 路由清单

### 本地面路由表

| # | 方法 + 路径 | 入参要点 | 出参 `data` | 错误码分组 |
| --- | --- | --- | --- | --- |
| 1 | `GET /api/dsh-skill-panel/list` | 可选 `?cwd=` | `ListPayload` | 访问/方法/内部 |
| 2 | `POST /api/dsh-skill-panel/toggle` | `{name, path, enabled}` | `{name, enabled, modelInvocable, path}` | 请求/名字/目标/写盘/锁 |
| 3 | `POST /api/dsh-skill-panel/provider-toggle` | `{provider, name, enabled}` | `{provider, name, disabled}` | 请求/名字/目标/锁/写盘 |
| 4 | `GET /api/dsh-skill-panel/health` | 无 | `{ok, version, dshHome, skillsRoot, counts, ledger, providerToggles, complete}` | 访问/方法/内部 |
| 14 | `GET /api/dsh-skill-panel/detail` | `?name=<kebab>`（必填，过 `isSkillName`；**只收 name，没有任何路径 / 目录参数**） | `SkillContent` | 名字/访问/目标/内部 |
| 17 | `POST /api/dsh-skill-panel/add` | `{spec}`（对象且 ≤ 64 KiB；**只有这一个字段**） | `{name, path, files, bytes, source, repo, ref, commit}`；`source` 为 `'local'`/`'github'`，非 git 后三个恒 `null` | 见「添加与卸载的守卫与不变式」 |
| 18 | `POST /api/dsh-skill-panel/remove` | `{name, path}`（对象且 ≤ 64 KiB；`path` 是当场扫描的 `SKILL.md` 路径） | `{name, dir, ledger:'cleared'|'kept'}` | 名字/目标/锁/删除 |

### 市场路由表

市场面 8 条（#5、#6、#7、#8、#9、#11、#15、#16），与 #1–#4、#14 **共用同一个 `guard()`**；具体路径、入参与返回形状见 `lib/routes.js` 的 `ROUTES` 与 `lib/routes/market.js`，语义见 [market.md](market.md)。

| # | 方法 + 路径 | 说明 |
| --- | --- | --- |
| 5 | `GET /api/dsh-skill-panel/market/bootstrap` | 引导数据（列表首屏、分类与筛选元数据） |
| 6 | `GET /api/dsh-skill-panel/market/list` | scope、keyword、category、sort、cursor 等查询参数 |
| 7 | `GET /api/dsh-skill-panel/market/detail` | 源与身份查询参数 ⇒ `MarketDetail` |
| 8 | `GET /api/dsh-skill-panel/market/installed` | 已安装市场技能列表 |
| 9 | `POST /api/dsh-skill-panel/market/install` | 安装清单身份与版本 |
| 11 | `GET /api/dsh-skill-panel/market/versions` | 源与身份查询参数 ⇒ `MarketVersions`；response 先写再回填 `publisherId` 空值 |
| 15 | `GET /api/dsh-skill-panel/market/icons` | 源与身份批量查询，按 items 原序出参 |
| 16 | `POST /api/dsh-skill-panel/market/update` | 目标名、路径与上游版本 |

### 守卫与访问策略

- 逐条显式 `auth: 'anonymous'`：宿主缺省 `required` 会索要 Peer 并对无凭据请求回 `401`（无鉴权提供方时 `503`）。`anonymous` 表示本路由自管授权，真正来源是 `guard()` 的 loopback 围栏（socket 回环、无转发头、`Host` 回环、`Sec-Fetch-Site` 非 `cross-site`、`Origin` 与 `Host` 同源）与宿主 `webserver/authorize`。
- `guard()` 顺序固定：loopback → `mutating` 的 `Origin` 校验 → 方法判定。带 `Origin` 且 `isLoopbackOrigin(origin)` 为 false ⇒ `403 E_FORBIDDEN`、零副作用；不带 `Origin` 的本机请求放行。
- 请求体上限 **64 KiB**（`readBoundedJson`，超限 `400`）；写路由要求 body 是对象。
- 所有写共用 `lib/shared/write-lock.js`（`local:<name>` / 市场身份 / `github:<owner>/<repo>` / `__provider_toggles__`），同 key 或全局满 2 路立即 `429 E_INSTALL_BUSY`，覆盖查→校验→写→回读整段。
- 统一信封：成功 `200 {code:'OK', data, message:''}`；失败 `{code:'E_…', data:null, message}`（市场路由失败 `data` 可带小对象）；`message` 是英文短句，界面按 `code` 取 i18n。
- 失败日志走 `lib/routes/wrapper.js`：每次失败恰好一行，已知码只记 `{route, code}`，仅 `E_INTERNAL` 附 `error`，不记参数或响应正文。

## 详情直读

### 详情直读的围栏与出参

- 入参白名单只有 `name`；`isSkillName` 不过即 `400 E_BAD_NAME`。`lib/routes/context.js` 的 `rowByName` 先读 registry snapshot，命中 `rank < 400` 的行按与 `mergeCatalog` 同一套 `classifySkill` + `buildRow` 裁决；否则用 `readSkillCandidate` 直读目录名恰为 `name` 且声明名相同的候选；不满足再回退一次完整 `collect` + `findRow`；仍未命中回 `404 E_NOT_FOUND`。
- 软链行读 `realPath`；随后 `lstat` 末端，`SKILL.md` 自身仍是软链则**不再跟随**，按「没有可读文件」返回 `body: null`、`size: null`，不是错误。内置行同样返回 `body: null`、`files: null`，不是错误。
- `MAX_TEXT_BYTES = 262144`（256 KiB）：超限只读前 256 KiB，`truncated: true`，`size` 为截断前真实大小。正文走 `lib/frontmatter.js` 的 `stripFrontmatter`。
- 文件清单递归 `readdir`，深度 ≤4（技能目录条目为第 1 层）、条目 ≤200，跳过点开头、`node_modules` 与符号链接；超限 `filesTruncated: true` 并停，不报错。路径稳定排序、相对技能目录以 `/` 分隔；正文读失败 `500 E_INTERNAL`，清单读不到算尽力而为。

```jsonc
{ "name": "dev-docs-standards",
  "path": "/…/.dsh/skills/dev-docs-standards/SKILL.md",
  "size": 12345,
  "truncated": false,
  "body": "…",
  "files": [{ "path": "SKILL.md", "size": 12345 }],
  "filesTruncated": false,
  "repoUrl": "https://skillhub.cn/skills/<owner>/<slug>" }
```

`path` 是本次实际读的文件（软链行给 `realPath`）；`repoUrl` 由宿主按 `upstream` 身份拼好，没有身份时为 `null`，浏览器不造上游 URL。

## 添加与卸载

### 添加与卸载的守卫与不变式

- **路径判据真源**：`lib/local/rules.js` 的 `expandHome`、`skillNameOf`、`shadowOf`、`LOCAL_LIMITS`、`checkPlan`、`classifyAddSpec`、`locateSkillDir`；除 `locateSkillDir` 只读盘外均为纯函数。
  - `classifyAddSpec` 顺序固定：trim → 空 `400 E_BAD_REQUEST` → `/` 或 `~` 判 path → `github:o/r` 或 `https?://` 且 host 为 `github.com` / `*.github.com` 判 github → 其余 `400 E_GIT_SPEC_INVALID`。
  - 形态对但不在支持面（非 github.com、SSH、tarball、URL 带凭据）判 `400 E_GIT_NOT_SUPPORTED`。
- **`add` 路径形态 S0–S12**：
  - S0 body 对象且 ≤ 64 KiB、`spec` 非空；S1 `~` 展开后须绝对、无 NUL、≤1024（`400 E_BAD_PATH`；相对路径与裸 `o/r` 已在分类器落 `E_GIT_SPEC_INVALID`）。
  - S2 `lstat` 成功（`404 E_ADD_NOT_FOUND`）；S3 是目录（顶层软链按 `realpath`）；S4 其下 `SKILL.md` 是普通文件（不跟随软链，S3/S4 均 `422 E_ADD_NOT_SKILL_DIR`）。
  - S5 目标名取 frontmatter `name` trim、空则退回目录名，须过 `isSkillName`（`422 E_SKILL_NAME_INVALID`；**不改名、不用别的名字顶替**）。
  - S6 目标已存在即拒（`409 E_ALREADY_INSTALLED`；台账有记录但目录不存在允许）；S7 重扫后同名注册表行 `rank < rankOf('user-dsh')` 即拒（`409 E_ADD_SHADOWED`）。
  - S8 写锁（`429 E_INSTALL_BUSY`）；S9 源目录清点（条目/单文件/总量上限，内部软链即拒；`node_modules` 与点开头跳过；仅 path 形态另跳过顶层 `_meta.json` 与 `_skillhub_meta.json`）`422 E_PACKAGE_INVALID`。
  - S10 `.skc-install-*` 临时目录复制 + `rename` 落位（`500 E_INSTALL_IO`）；S11 回读断言 `name` 一致，不一致删落位目录；S12 **仅 GitHub 形态**写台账（失败目录不回滚），path 形态到 S11 结束。
- **`add` GitHub 形态 G0–G5 → S5–S12**：
  - G1 分类；G2 仓库级锁 `github:<owner>/<repo>`。
  - G3 浅克隆到 `.skc-clone-*`：自建 env 禁用交互凭据；60s 超时 `SIGKILL`，输出 ≤16384 只进内存按 stderr 分类即丢弃、不落日志。
  - G4 `locateSkillDir` 判 `422 E_ADD_AMBIGUOUS_SKILL`（`data.candidates` ≤10 条、`candidateTotal`、`owner`、`repo`）或 `422 E_ADD_NOT_SKILL_DIR`；G5 `SKILL.md` 普通文件。
  - 并入 S5–S12（S5 兜底取源目录名，S9 清点是复制的子目录）；`finally` 必删 `.skc-clone-*` 与 `.skc-install-*`。
- **`add` 不变式**：GitHub 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ 台账有该条 ∧ ∄ .skc-clone-* ∧ ∄ .skc-install-* ∧ 副本无 .git`，`fail ⇔ ∄ <skillsRoot>/<name> ∧ 两条清理都在 ∄ 里 ∧ 台账逐字节未变`；path 形态 `ok ⇔ ∃ <skillsRoot>/<name>/SKILL.md ∧ ∄ .skc-clone-* ∧ ∄ .skc-install-*`，`fail ⇔ ∄ <skillsRoot>/<name> ∧ ∄ .skc-install-* ∧ 台账逐字节未变`。
- **`remove` D0–D9**：D0 body 对象 → D1 `isSkillName(name)` → D2 重扫按 name 找到行 → D3 软链 `409 E_SYMLINK_READONLY`。
  - D4 `row.path === null` 或没带 `path` ⇒ `409 E_NOT_WRITABLE`；D5 `row.path !== path`（严格相等，不 `realpath`/不折叠大小写）`409 E_STALE_PATH`。
  - D6 `dirname(row.path)` 逐字等于 `skillsRoot` 且目录非软链 → D7 共用写锁 → D8 递归删目录（`500 E_DELETE_IO`）。
  - D9 清台账同名一条，**失败仍是 `200`**（`data.ledger:'kept'`，目录已删、台账未清；无记录时 no-op、`ledger:'cleared'`）。**先删目录后清台账**；删除侧 `ok ⇔ ∄ <skillsRoot>/<name>`。

## 开关写入实现

三类行两条写入路径：内置（`R1`）写 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`，本面板即读即生效、注册表不感知；本地与已安装（真目录）就地改写 `SKILL.md` 的 `disable-model-invocation`；软链行**不写**（前端不渲染开关、路由 `409 E_SYMLINK_READONLY`）。

- **frontmatter 改写只走 `lib/frontmatter.js`**：字节手术只替换或追加一行，保留 BOM、CRLF/LF、行尾注释与行序；启用写 `false` 不删键，`changed === false` 不写盘。读侧 `parseFrontmatter` 含块标量解析，与写侧两套规则互不影响。
- **原子落盘 + 指纹 + 回读（`lib/write-skill.js`）**：`lstat(entryDir)` 拒软链 → 记 `{size, mtimeMs, ino, dev}` 指纹并读全文 → 计算 `next` → 同目录 `wx` 临时文件写入 + `fsync` → 重取指纹（不等删 tmp 报 `409 E_FILE_CHANGED`）→ `rename` + 目录 `fsync` → 回读逐字节比较并用 `parseFrontmatter` 断言目标值，不一致写回原字节，仍失败报 `500 E_VERIFY_FAILED`。**不保 mode**：`rename` 换 inode 后 mode 即 `mode & ~umask`，共享目录 group 可写文件可能变 0644，明确接受。
- **`WRITE_STATUS`（`lib/shared/errors.js`）**：四个 409（`E_SYMLINK_READONLY`/`E_STALE_PATH`/`E_FILE_CHANGED`/`E_NOT_WRITABLE`）与两个 500（`E_VERIFY_FAILED`/`E_WRITE_FAILED`），表外兜底 500；后三个不在 `asLocalError` 已知集，只经 `WRITE_STATUS` 与 `statusOf()` 出站。
- **`provider-toggles.json`**：`{version: 1, disabled: [{provider, name}]}`，身份 `provider#name` 以数组存储避免分隔符注入，`name` 过 `isSkillName`、`provider` 限 64 字符可打印 ASCII。缺失 / 非法 JSON / `version !== 1` / 字段不合规格 / 超 64 KiB / `stat` 非 `ENOENT` ⇒ 视为全启用并在 `diagnostics` 留 `provider-toggles:unreadable`，绝不令 `list` 失败；写按路径串行 + `fsync` + `rename`，路由层固定锁 `__provider_toggles__`。
- **别人的存储只读**：`~/.dsh/skills-manager/state.json`、`$DSH_HOME/skill-market/*`、`.skills-lock.json` 一律不写。

## 响应格式与错误码

### 本地面错误码

错误码语义与 HTTP 状态分组如下，具体码 → 状态的唯一真源是 `lib/shared/errors.js`（`SHARED_STATUS`、`WRITE_STATUS`）、`lib/local/errors.js`（`LOCAL_STATUS` 及模块内 `FACE_STATUS`）与 `lib/routes.js` 的 `statusOf()`：

- 访问与方法：`E_FORBIDDEN` 403（loopback / Origin 不过）、`E_METHOD` 405。
- 请求与名字：`E_BAD_REQUEST` 400（body 非法 / 超 64 KiB / 字段类型错）、`E_BAD_NAME` 400（技能名不合文法）、`E_BAD_PATH` 400（路径不合规；#17 的相对路径与裸 `o/r` 归 `E_GIT_SPEC_INVALID`）。
- 目标与并发：`E_NOT_FOUND` 404（重扫后不存在）、`E_STALE_PATH` 409（同名但路径变了）、`E_SYMLINK_READONLY` 409、`E_NOT_WRITABLE` 409（无可写路径 / 越界 / 目录不是技能根直接子目录）、`E_INSTALL_BUSY` 429。
- 写盘：`E_FILE_CHANGED` 409（指纹变化）、`E_WRITE_FAILED` 500、`E_VERIFY_FAILED` 500（回读不一致已回滚）。
- 添加与删除独有码（`LOCAL_STATUS`）：`E_ADD_NOT_FOUND` 404、`E_ADD_NOT_SKILL_DIR` 422、`E_ADD_SHADOWED` 409、`E_DELETE_IO` 500、`E_GIT_SPEC_INVALID` 400、`E_GIT_NOT_SUPPORTED` 400、`E_GIT_REPO_NOT_FOUND` 404、`E_GIT_UNREACHABLE` 502、`E_GIT_TIMEOUT` 504、`E_GIT_MISSING` 500、`E_ADD_AMBIGUOUS_SKILL` 422。
- 兜底：`E_INTERNAL` 500（未预期异常，已 `logger.warn`）。前端按 `code` 取 i18n，不显示英文 `message`；代表码 `E_ADD_NOT_FOUND`、`E_ADD_NOT_SKILL_DIR`、`E_ADD_SHADOWED`、`E_DELETE_IO` 属添加/删除独有组。

### 市场错误码

市场面错误码全集由 `lib/market/errors.js` 的 `MARKET_STATUS` 定义（`SHARED_STATUS` 七码加市场独有码），码 → HTTP 状态查该表，由 `statusOfMarketError()` 与 `test/unit/market-errors.test.mjs` 守。分组与边界：

- 共享与请求：`SHARED_STATUS` 含 `E_BAD_REQUEST`、`E_ALREADY_INSTALLED`、`E_SKILL_NAME_INVALID`、`E_PACKAGE_INVALID`、`E_INSTALL_BUSY`、`E_INSTALL_IO`、`E_INTERNAL`；市场另加 `E_BAD_QUERY`、`E_SOURCE_UNKNOWN`。
- 上游与下载：`E_SOURCE_UNAVAILABLE`、`E_SOURCE_TIMEOUT`、`E_SOURCE_BAD_RESPONSE`、`E_DOWNLOAD_FAILED`；上游超时按连接预算与总时限两段式界定。
- 安装与更新：`E_SKILL_NAME_MISMATCH`、`E_NOT_MARKET_INSTALLED`、`E_ALREADY_UP_TO_DATE`、`E_UPDATE_RESTORED`、`E_UPDATE_LOST`、`E_UPDATE_UNCONFIRMED`。
- 信封例外：市场路由失败 `data` 可带小对象（其余路由失败 `data` 恒 `null`）。#17 / #18 复用 `E_ALREADY_INSTALLED`、`E_SKILL_NAME_INVALID`、`E_PACKAGE_INVALID`、`E_INSTALL_BUSY`。

## 验收

`npm run check`、`npm test`；`test/routes/routes.test.mjs` 与 `test/routes/write-guards.test.mjs` 守路由清单、围栏与写盘错误码，`test/unit/local-rules.test.mjs`、`test/unit/local-spec.test.mjs` 守纯判据，`test/unit/write-skill.test.mjs` 守原子写与回滚，`test/unit/provider-toggles.test.mjs` 守开关文件降级，`test/unit/market-errors.test.mjs` 守 `MARKET_STATUS` 与代码同源。
