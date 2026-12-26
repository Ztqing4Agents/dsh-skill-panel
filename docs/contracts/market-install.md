# 安装链路与覆盖安装

> 类型：契约
> 读者：改安装阶段顺序、覆盖安装算法、回滚条件或市场写侧失败分支的人
> 真源：`lib/market/install.js`（装配与写锁）+ `lib/market/install-fetch.js` / `lib/market/install-stage.js`（共享 `stagePackage()`）/ `lib/market/install-swap.js`（`installLocked` / `updateLocked`）、`lib/shared/write-lock.js`、`lib/market/store.js` 与 `test/unit/market-install.test.mjs`
> 更新触发：改十四阶段的顺序与失败码、覆盖安装的搬运算法或回滚条件时，同步改 §3.7.4 与 §7.11
> 规模上限：300

2026-11-29 从 `docs/contracts/market-routes.md` 的 §3.7.4 与 `docs/contracts/market.md` 的 §7.11 迁出合册，编号保持原值。

## 范围

市场写侧的完整路径：安装链路十四阶段与逐阶段失败码（§3.7.4），覆盖安装的启用状态搬运、原子交换与回滚（§7.11）。

不覆盖：路由围栏、参数白名单与错误码表（`docs/contracts/market-routes.md` §3.7.1–§3.7.3 / §8.6），调用顺序（`docs/contracts/flows-write.md` §4.6 / §4.7），存储台账（`docs/contracts/architecture.md` §1.4）。

## 条款

### 3.7.4 安装链路十四阶段与失败码

| 阶段 | 动作 | 失败 → 错误码 |
| --- | --- | --- |
| I0 入参 | `source/owner/slug/version` 过 §3.7.3 白名单；`source` 必须在注册表 | `400 E_BAD_QUERY` |
| I1 互斥 | **仅 install** 先按市场身份 `source:owner:slug` 加锁（共享写锁 `lib/shared/write-lock.js`：同 key 或全局已跑满 `MAX_CONCURRENT_WRITES = 2` 立即拒，不排队）；update 用目录键 `local:<name>`（见 §7.11） | `429 E_INSTALL_BUSY` |
| I2 解析 | `plan()`：拿版本 + 包形态 + 文件清单；包里自带 `_meta.json` 的版本与请求版本不符即拒 | `502/503/504` 透传 / `422 E_PACKAGE_INVALID` |
| I3 清单 | 两源同一套：`GET …/files` 取清单（只有 `files` 一种包形态，没有 zip 读取链路） | `502 E_DOWNLOAD_FAILED` / `422 E_PACKAGE_INVALID`（空清单） |
| I4 取 `SKILL.md` | 只下这一个文件，按清单比 `size` 与 `sha256`（镜像的 `sha256` 为 `null` 时只比 `size`） | `502 E_DOWNLOAD_FAILED`（网络）/ `422 E_PACKAGE_INVALID`（校验不符、清单没列 `SKILL.md`） |
| I5 名字 | `parseFrontmatter(text).name` → `trim()` → `isSkillName()` | `422 E_SKILL_NAME_INVALID`（`data.declaredName` 带原文；**不改名、不用 slug 顶替**。判名文法就是宿主加载器的 `SKILL_NAME`，不合规的目录宿主也不会加载，理由见 `docs/contracts/market.md` §7.2）。**更新路径上这一支只判文法**：名字合文法但不等于本机目录名 ⇒ `422 E_SKILL_NAME_MISMATCH`（见 §7.11 U2），两句话不互相顶替——前者说包坏了，后者说这个地址现在指向别的技能 |
| I6 冲突 | `lstat(skillsRoot/<name>)`：**存在即拒绝**（目录/文件/软链一视同仁）；台账有记录但目录不存在 → 允许 | `409 E_ALREADY_INSTALLED`（`data.path` + `data.existing{name,version}`；version 取自目标目录的 `_meta.json`，读不到为 `null`） |
| I7 临时目录 | `mkdir(skillsRoot/.skc-install-<pid>-<rand6>, 0o755)`（点开头 → `scan.js` 跳过） | `500 E_INSTALL_IO` |
| I8 写其余文件 | 4 路并发，逐文件：`isSafeRelativePath` → 父目录 `mkdir -p` → `open(path,'wx')` → 写 → `fsync` → 逐文件比 `sha256`/CRC 与 `size` | `422 E_PACKAGE_INVALID`（不符/重名条目）/ `500 E_INSTALL_IO` |
| I9 来源元数据 | 写 `_meta.json`：**一层平铺，我们只写自己的八个键** —— `{…existing 里我们八个键以外的所有键原样…, schemaVersion, source, publisherId, ownerHandle, slug, version, name, installedAt}`（例：包自带上游文档时上游的 `ownerId`/`publishedAt` 与我们的键同层共存）。八键 = `schemaVersion`/`source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt`，其余键**一个都不动**（值逐字保留）；**`schemaVersion` 恒为 `2`**，启动迁移据此判断文件是哪个年代写的，而不是靠「存在哪些键」去猜（迁移口径见 `docs/contracts/data-model.md` §3.2.1）。`slug`/`version` 是与上游重叠的两个键，按「以本机实际装的为准」写我们的值（正常两者相同；上游规定 slug 首次发布后不可变）。`ownerId`/`publishedAt` 永不写，`_skc` 永不写（R9 那一轮的嵌套形态只作为读侧兼容：读到就先拍平、不写回）。**`publisherId` 是发布者的稳定 id**（SkillHub：`namespace.displayName`；ClawHub：`upstream_owner_login`；上游没给就写 `""`，由下一次检查更新补齐）。写侧 `plan()` 与读侧 `market/versions` 用**同一个钩子** `publisherIdOf(ref, fromBody)` 取值：plan 取清单响应里的、versions 取版本列表响应里的（ClawHub 两个都回落到原生 login），同一份技能不会有两个 id。**它与上游的 `ownerId` 是两个 id 空间**：后者是 ClawHub CLI 写的数值账号 id（如 `820028`），本插件解析不了、只读不动——这也是我们的字段不叫 `ownerId` 的原因；**`ownerHandle` 是安装那一刻的公开 handle**；`ownerHandle` 缺失 ⇔ 更早写的记录（那时平铺的 `ownerId` 里装的是 handle，读侧据此判定，见 `docs/contracts/data-model.md` §3.2.1）；**`installedAt` 是 epoch 毫秒数字**，与上游 `publishedAt` 同形，读侧兼容旧的 ISO 字符串。**不再创建 `_meta.upstream.json`**：上游键已原样保留，那个备份与它逐字重复；旧目录里遗留的那份不开保留例外，随整目录替换消失。**唯一例外是一条窄规则（`dropStaleOwnOwnerId`）**：文档带我们的标记（`source` 非空 **且** `installedAt` 是数字或非空字符串）时，顶层 `ownerId` 若**不是纯数字**就丢弃——那是我们 R7/R8 写在 id 槽里的 handle（如 `indiv-ztqing`、`guipi888`），留下它会让文件里并列两个 id 形状的键；纯数字（`820028` 或 `"820028"`）是上游账号 id，**原样保留**；没有我们标记的纯上游文档**整条规则不参与**。| `500 E_INSTALL_IO` |
| I10 fsync | 目录 fsync（best-effort，同 `lib/write-skill.js` 的做法） | —— |
| I11 原子落位 | `mkdir(skillsRoot/<name>)` **占位 claim**（`EEXIST` → 409）→ `rename(tmp, target)` → `fsync(skillsRoot)` | `409 E_ALREADY_INSTALLED` / `500 E_INSTALL_IO`（rename 失败只 `rmdir` 空 claim 目录；已被别人填了内容就保留，与 `landSkill` 同规则） |
| I12 回读 | 读 `<name>/SKILL.md` 重新 `parseFrontmatter` 断言 `name` 一致；读 `_meta.json` 断言 `source` 存在且等于来源 id | `500 E_INSTALL_IO`（此时把刚落位的目录删掉，保证「要么全有、要么全无」） |
| I13 台账 | `store.append({source,publisherId,ownerHandle,slug,name,version,installedAt,files,bytes})`（临时文件 + fsync + rename；同名只保留一条）。**`installedAt` 也是 epoch 毫秒数字**，与 `_skc` 同一个形状 | `500 E_INSTALL_IO`（**目录不回滚**：见下） |

§3.7.4 的阶段编号是 **`I0–I13`**（install），与 `docs/contracts/routes.md` §3.3.4 本地守卫的 `S0–S12` 不是同一套——两套编号同名不同义，不因为它们现在分居两个文件就可以混着读。顺序上有一处刻意的排列：**回读（I12）在写台账（I13）之前**。这样任何失败都停在「无目录、无台账」，而写台账失败是唯一允许「目录在、台账不在」的窗口（后果只是卡片显示未安装，下次安装会被同名检查拦下，不产生坏数据）。

「不留半成品」的可执行判据：

```
ok    ⇔ ∃ skillsRoot/<name>/SKILL.md
        ∧ ∃ skillsRoot/<name>/_meta.json 且 parsed.source 是字符串
        ∧ ledger.installs 里有 {source,owner,slug,name,version}
        ∧ ∄ skillsRoot/.skc-install-*

fail(k) ⇔ ∄ skillsRoot/<name>
        ∧ ∄ skillsRoot/.skc-install-*              // 临时目录必删
        ∧ 台账与安装前逐字节相同                     // 台账不写
        ∧ readdir(skillsRoot) 的条目集合 === 安装前集合
```

三条实现约束保证上式成立：暂存阶段收口在一个私有 `stagePackage()` 里（失败时自清临时目录），`installLocked` / `updateLocked` 的 `finally` 继续兜底删除，失败路径不得绕过清理；落位之前磁盘上唯一的痕迹是点开头目录（扫描层跳过，已安装页签看不到半成品）；台账写失败时保留已落位的目录并返回 `500 E_INSTALL_IO`，`message` 说明「技能已落位、台账未写」。

`_meta.json` 的形状必须**同时**满足两处读取器（最容易写错的地方）：

```jsonc
{ "schemaVersion": 2, "source": "skillhub", "publisherId": "ake",   // schemaVersion 恒为 2；source 走 lib/scan.js 的 metaSource（R6）；publisherId + slug 皆非空才认 metaRelease（R7）
  "ownerHandle": "indiv-ztqing", "slug": "dev-god", "version": "1.2.4",
  "name": "dev-god", "installedAt": 1794211200000 }   // name 与目录名一致、回读时断言；installedAt 是 epoch 毫秒（数字），与上游 publishedAt 同形，不上屏
```

自有台账 `$DSH_HOME/dsh-skill-panel/installed.json` 的形状是 `{version:1, installs:[{source,publisherId,ownerHandle,slug,name,version,installedAt,files,bytes}]}`（`installedAt` 为 epoch 毫秒数字；读侧容忍旧的 ISO 字符串与缺失，后者落到读盘那一刻）：`installs[].name` 正是 `lib/ledger.js` 的 `own-record` 读取器要找的字段（`installs[].files` / `bytes` 与 install 出参同口径）。因此装完的技能必然命中 R5，`lib/classify.js` 一行不改。 包内容的安全边界（逐条，`files` 形态下没有压缩包要解）：清单非空且含 `SKILL.md`；路径过 `isSafeRelativePath` 且落在临时目录内（`isWithin`）；同一路径两次 ⇒ 拒绝整包；逐文件比 `size`（清单给了 `sha256` 再比摘要）；**永不执行**包内任何文件；只写清单里列出的 `path`；落位前磁盘上唯一的痕迹是点开头的临时目录（目录 0755、文件 0644）。

### 7.11 覆盖安装：启用状态搬运、原子交换与回滚

实现在 `lib/market/install.js` 的 **`update(ref, target)`**：与 `install()` **同一张锁表**（`lib/shared/write-lock.js` 的 `createWriteLock`，`MAX_CONCURRENT_INSTALLS = MAX_CONCURRENT_WRITES = 2`；同 key 或全局满立即 `429 E_INSTALL_BUSY`，不排队），但 update 取的是目录键 **`local:<name>`（`writeLockKeyOf(ref.name)`）**，与 remove/backfill/migrate 共享同一目录槽；install 仍持市场身份键 `source:owner:slug`，因此 install 与 update 不再按身份互斥（目录名相同由 claim/目录锁兜住）。实现拆成四个模块：`install.js` 只做装配、锁与 `update` 外层检查；`install-fetch.js` 取包与校验；`install-stage.js` 的 `stagePackage()` 完成两条链路共用的暂存阶段（plan / 清单 / 首文件声明名校验 / 临时目录写入 / `writeMeta`；更新另做启用状态搬运与 `verifyStaged`）；`install-swap.js` 的 `installLocked` / `updateLocked` 负责落位、交换、回滚与台账。三级回滚语义不变。路由层的前置校验 P0–P7 见 `docs/contracts/market-routes.md` §3.7.7。

| 阶段 | 动作 | 失败 → 码 |
| --- | --- | --- |
| U1 计划 | `source.plan({owner, slug, version})`：定版本 + 清单；空清单 / 无 `SKILL.md` 拒；包里自带 `_meta.json` 的版本与请求不符即拒（同安装 I2） | `502/503/504` 透传 / `422 E_PACKAGE_INVALID` |
| U2 预取 + 声明名 | 只下 `SKILL.md`，比 `size`/`sha256`；`parseFrontmatter.name` **必须 `isSkillName` 且逐字等于现有目录名 `name`** | `502 E_DOWNLOAD_FAILED` / `422 E_PACKAGE_INVALID` / `422 E_SKILL_NAME_INVALID`（名字不合文法）/ `422 E_SKILL_NAME_MISMATCH`（合规但不是本机这份；`data.declaredName` + `data.name`） |
| U3 暂存 | `mkdir(.skc-update-<pid>-<rand6>)`（**点开头** ⇒ `scan.js` 跳过），逐文件 `writePackageFile`（4 并发，拒绝重复路径与逃逸） | `422 E_PACKAGE_INVALID` / `500 E_INSTALL_IO` |
| U4 元数据 | `writeMeta`：`{…上游键原样…, source, publisherId, ownerHandle, slug, version: to, name, installedAt}`（规则同 I9：只写这七个键，其余原样保留）；`publisherId` 取自 `plan()`（**不从请求取**）：SkillHub 用它清单响应自带的 `namespace.displayName`，ClawHub 用这次解析命中的原生 login（清单体里看不到 `upstream_owner_login`，而 `namespace.displayName` 会在认领时改写一次），`ownerHandle` 取请求的 `owner` | `500 E_INSTALL_IO` |
| U5 启用状态搬运 | 读旧 `<target>/SKILL.md` 字节 → `parseFrontmatter().disableModelInvocation`（缺 = `false` = 启用）→ 对**新包 `SKILL.md` 字节**调 `setDisableModelInvocation(bytes, disabled)`、取其 `.next` 写回暂存目录（`changed === false` 时不写） | `500 E_INSTALL_IO`（读旧文件失败也算，此时目标未动） |
| U6 交换前回读 | 读暂存 `SKILL.md`：`name === name` ∧ `disableModelInvocation === 旧值`；读 `_meta.json`：`source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name` **逐字相等**（`publisherId` 允许是 `""`，恒写全字段所以是精确相等而非「非空才比」），**并且**每个被保留的上游顶层键逐个原值仍在（丢了就报 `E_INSTALL_IO`，否则「保留了 `publishedAt`」这类承诺无从验证） | `500 E_INSTALL_IO` |
| U7 原子交换 | ① `rename(target, .skc-backup-<pid>-<rand6>)` ② `rename(temp, target)` ③ `syncDirectory(skillsRoot)`（best-effort） | ①`500 E_INSTALL_IO`（rename 失败 = 未发生）②`500 E_UPDATE_RESTORED`（回滚成功）/ `500 E_UPDATE_LOST`（回滚也失败） |
| U8 落位回读 | `verifyLanded(target, name, sourceId)`：`SKILL.md` 声明的 name、`_meta.json` 的 `source` | 回滚成功 `500 E_UPDATE_RESTORED` / 失败 `500 E_UPDATE_LOST` |
| U9 台账 | `store.append({source, owner, slug, name, version: to, files, bytes})`（同名覆盖，**不回滚目录**） | `500 E_UPDATE_UNCONFIRMED` |
| U10 收尾 | `rm(backup, {recursive: true, force: true})`；失败只记日志，不影响成功 | —— |

**owner 漂移不改变任何阶段**：这次更新写的 `_meta.json` 与台账都取请求里的 `owner`，而请求里的 `owner` 已经是当前 handle（客户端从卡片或 `market/versions` 的 `resolvedOwner` 取），所以「更新即迁移」不需要额外阶段、不需要留痕；阶段顺序、五个结局码、四条回滚路径一位不动，`owner` 不参与 U2 的判据。

**U5 为什么必须走 `lib/frontmatter.js`**：启用状态是**旧文件的一行**，要落到**新文件的字节**上。`setDisableModelInvocation` 是新文件唯一合法的改写口（`AGENTS.md` 硬约束 7）；它保真的是**新文件自己的** CRLF/BOM 与行尾注释，旧文件的行尾不会被搬过来（那个形状属于上游）。读旧值用只读的 `parseFrontmatter`（含块标量），写新值用字节手术——两套规则各管一侧（`docs/contracts/data-model.md` §3.2.4）。

**U7 为什么是两次 rename 而不是「先删再装」**：同目录内 `rename` 是原子的，交换窗口里磁盘上永远存在一个完整目录（旧的或新的）；「先 `rm` 再 `rename`」会留一个「什么都不在」的窗口，进程一死就是丢技能（「先移出再装」那一版被否掉就是这个原因，见 `docs/contracts/decisions.md` 附录 R-3）。

四条回滚路径（磁盘最终状态逐条写清，客户端按码分三种落点）：

| # | 失败点 | 磁盘最终状态 | 码 |
| --- | --- | --- | --- |
| R1 | **暂存阶段**：U1–U6 任一步 | 目标目录**一个字节没动**（旧版本完整）；`.skc-update-*` 已删；台账未写 | `422` / `502` / `503` / `504` / `500 E_INSTALL_IO` |
| R2 | **交换中途**：U7① 失败 | rename 原子失败 = 未发生 ⇒ 旧版本仍在 `<name>`；暂存已删 | `500 E_INSTALL_IO` |
| R3 | **交换中途**：U7② 失败且回滚成功 | `rename(backup, target)` 回来 ⇒ 旧版本完整；暂存（新版本）已删 | `500 E_UPDATE_RESTORED` |
| R4 | **交换中途 / 落位回读**：回滚也失败（U7② 或 U8） | `<name>` **不存在**；旧版本完整躺在 `.skc-backup-*`（**保留**，它是唯一副本，`message` 报路径）；暂存已删 | `500 E_UPDATE_LOST` |
| R5 | **落位回读**：U8 失败且回滚成功 | 删掉新目录 + `rename(backup, target)` ⇒ 旧版本完整 | `500 E_UPDATE_RESTORED` |
| R6 | **台账**：U9 失败 | `<name>` 是**新版本完整**（已回读通过）；台账仍是旧的；`.skc-backup-*` **保留**（用户还能手动找回旧版） | `500 E_UPDATE_UNCONFIRMED` |

R2 与 R3 的分界就是「有没有动过磁盘」：动手之前失败一律 `E_INSTALL_IO`（与安装同一语义），动过之后必须报「回滚了」或「丢了」，不许再用 `E_INSTALL_IO` 糊过去——客户端要按这三个码分三种落点（`docs/contracts/installed-detail.md`）。

三条不变式（任何失败都要满足）：

```text
成功 ⇔ <name>/SKILL.md 声明 name == <name>
      ∧ <name>/_meta.json 的 {source,publisherId,ownerHandle,slug,version,name} 逐字等于请求与 to
      ∧ 该 SKILL.md 的 disable-model-invocation == 更新前旧文件的取值
      ∧ 台账有 {source,owner,slug,name,version: to} ∧ ∄ .skc-update-* ∧ ∄ .skc-backup-*

失败(未丢) ⇔ <name>/ 是旧版本完整（SKILL.md / _meta.json / 其余文件逐字节等于更新前）
          ∧ ∄ .skc-update-* ∧ 台账与更新前逐字节相同

失败(已丢/未确认) ⇔ 只能以 E_UPDATE_LOST（目录不在、备份在盘上）或
                  E_UPDATE_UNCONFIRMED（新版本完整、台账旧）报出，二者都不是半成品
```

**任何失败后磁盘上要么旧版本完整、要么明确报「未安装」，不许半成品**：① 落位前磁盘上唯一的痕迹是点开头的 `.skc-update-*`（扫描层看不见，列表里不会出现半个技能）；② 交换只用两次 `rename`；③ `finally` 必删暂存，备份只在 R4/R6 两种「它是唯一副本」的情形保留。

**已知窗口（不做自动恢复）**：进程恰好在 U7① 与 U7② 之间被杀，会留下「`<name>` 不存在 + `.skc-backup-*` 在盘上」——扫描结果是「这个技能没装」，用户从市场重装即可；备份**不自动回灌**（那种逻辑一旦误判就会把用户刚装的新版盖掉）。

## 验收

- K34 / K123 / K124：`test/unit/market-install.test.mjs` 守十四阶段顺序、「不留半成品」不变式与回滚。
- K43：`test/unit/market-upstream.test.mjs` 守字节上限；K88 / K90–K92：`test/unit/market-clawhub-mirror.test.mjs` 守镜像单源的三条链路。
- 错误码与 `MARKET_STATUS` 逐条对表：`test/unit/market-errors.test.mjs`（K30）。
