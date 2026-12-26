# 写侧流程：安装、更新、添加与卸载

> 类型：契约
> 读者：要跟一次「市场安装 / 覆盖安装 / 加本机目录或 GitHub / 卸载」的完整路径，或改失败回滚的人
> 真源：`lib/market/install.js`（+ `install-fetch.js` / `install-stage.js` / `install-swap.js`）、`lib/shared/write-lock.js`、`lib/local/index.js`、`lib/routes.js` 与 `lib/routes/{context,wrapper,skills,market,local}.js` 的实际调用顺序
> 更新触发：改写侧调用顺序、阶段划分、失败回滚或确认弹窗时机时，同步改 §4.6–§4.9
> 规模上限：300

2026-11-29 从 `docs/contracts/flows.md` 迁出 §4.6§4.9，编号保持原值；读侧流程留在 `docs/contracts/flows.md`。

## 范围

四段写侧路径：市场安装（§4.6）、更新检测与覆盖安装（§4.7）、添加技能（§4.8）、卸载技能（§4.9）。

不覆盖：守卫顺序与错误码（`docs/contracts/routes.md` §3.3.4、`docs/contracts/market-install.md` §3.7.4）、落盘与回滚实现（`docs/contracts/market-install.md` §7.11）。

## 条款

### 4.6 市场安装

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant MP as MarketPanel / Confirm
    participant API as SkillCenterApi
    participant RT as 路由 market/install
    participant IN as install.js
    participant SRC as sources 适配器
    participant T as skillsRoot/.skc-install-*
    participant L as market/store.js

    U->>MP: 点「安装」→ 确认弹窗 → 确认
    MP->>API: marketInstall({source, owner, slug, version?})
    API->>RT: POST market/install（≤ 64 KiB）
    RT->>RT: guard → 白名单（§3.7.3）→ source 在注册表
    RT->>IN: install(ref)
    IN->>IN: 加锁 source:owner:slug；全局在跑超 2 个 ⇒ 429
    IN->>SRC: plan(ref)  → 版本 + 包形态 + 清单
    alt 包里 _meta.json 的版本与请求版本不符
        IN-->>RT: 422 E_PACKAGE_INVALID（一个文件都没下）
    end
    IN->>SRC: fetchFile(plan, 'SKILL.md')（只这一个）
    IN->>IN: 校验 sha256/CRC + size ⇒ 422
    IN->>IN: parseFrontmatter → name ⇒ 不合规 422 E_SKILL_NAME_INVALID
    IN->>IN: I6 冲突检查
    IN->>T: mkdir .skc-install-<pid>-<rand>
    IN->>SRC: fetchFile 其余文件（4 路并发）
    IN->>T: 逐文件 wx 写入 + 校验 + fsync
    IN->>T: 写 _meta.json（一层平铺：上游键原样保留 + 我们的七个键 source/publisherId/ownerHandle/slug/version/name/installedAt=epoch 毫秒）
    IN->>IN: mkdir(skillsRoot/name) 占位 claim → rename(tmp, target)
    IN->>IN: 回读 SKILL.md 与 _meta.json 断言一致（不一致则删目录）
    IN->>L: append 安装记录（原子写）
    L-->>IN: ok
    IN-->>RT: {name, path, version, source, owner, slug, files, bytes}
    RT-->>API: 200 OK
    API-->>MP: 结果
    MP-->>U: toast「已安装 name · 新会话生效」+ 卡片转「已安装」+ 「我的」页签标脏
    Note over IN,T: 任一步失败 → finally 删临时目录 → 不写台账 →<br/>skillsRoot 条目集合与安装前逐字节相同
```

唯一的例外窗口：台账写失败时目录保留（否则用户装好的技能凭空消失），返回 `500 E_INSTALL_IO` 并在 `message` 里说明「技能已落位、台账未写」——后果只是卡片显示未安装，下次安装会被同名检查拦下，不产生坏数据。分阶段失败码全表见 `docs/contracts/market-install.md` §3.7.4。

### 4.7 更新检测与覆盖安装

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant PG as updates/controller.ts（检测队列）
    participant API as SkillCenterApi
    participant DV as 路由 market/versions
    participant MV as 路由 market/update
    participant IN as install.js update()
    participant T as skillsRoot/.skc-update-* / .skc-backup-*
    participant L as market/store.js

    Note over PG: 打开详情（会话内 5 分钟 TTL）/ 桌面「我的」自动 ensure 点亮蓝点 / 点刷新 / 点「重新检查」（强制重查）<br/>目标 = upstream 非空 ∧ 非软链 ∧ version 非空
    loop 按 identity 串行（2s/行、8s/轮）
        PG->>API: marketVersions({source, owner, slug}) → DV: GET market/versions
        DV-->>API: {namespace, latest, versions[], total}
        API-->>PG: 答案（按 identity 落 checks，失败只影响这一行）
    end
    PG-->>U: 行内「可更新」标 + 版本区块五态（0.4 页头无可见更新提示；刷新轮只有隐藏播报）
    U->>PG: 点「更新」→ 确认弹窗 → 确认
    PG->>API: marketUpdate({source, owner, slug, version, name, path}) → MV: POST market/update
    MV->>MV: P0–P7 前置校验（重新扫描 / 软链 / path / 身份三件套 / 同版本 / 加锁）
    MV->>IN: update(ref, target)
    IN->>IN: 加锁 local:<name>（writeLockKeyOf(name)，与 remove/backfill/migrate 同一目录键；全局上限 2）
    IN->>T: 暂存全量文件 + 新 _meta.json + 搬运启用状态 + 交换前回读
    IN->>T: rename(target → .skc-backup-*) → rename(temp → target) → syncDirectory
    IN->>IN: verifyLanded → store.append
    IN->>T: rm(备份)
    IN-->>MV: {name, path, version, from, files, bytes}
    MV-->>API: 200 OK
    API-->>PG: 结果
    PG-->>U: Tag 换 {to} + toast「已更新到 {to}」+ 后台重扫/重拉正文
    Note over IN,T: 失败 → R1 暂存失败（旧版本逐字节未动）/ R3·R5 回滚成功（E_UPDATE_RESTORED）/<br/>R4 回滚也失败（E_UPDATE_LOST）/ R6 台账未写（E_UPDATE_UNCONFIRMED）
```

四条回滚路径、十个阶段与三条不变式见 `docs/contracts/market-install.md` §7.11；前置校验的顺序与失败码见 `docs/contracts/market-routes.md` §3.7.7；两个页面的落点见 `docs/contracts/installed-detail.md`。与安装（§4.6）的关系：**同一张锁表（全局最多 2 个）但键不同**——install 持市场身份 `source:owner:slug`，update 持目录键 `local:<name>`，所以 update 与 remove/backfill/migrate 对同一目录互斥；install 与 update 不再按市场身份互斥（不同目录名可并行，同名冲突由 S6/`mkdir` claim 与目录锁兜住）。

### 4.8 添加技能（本机目录 → 用户技能根）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant PG as installed/controller.ts + AddSkillDialog
    participant API as SkillCenterApi
    participant RT as 路由 add（#17）
    participant LS as local/index.js
    participant T as skillsRoot/.skc-install-*
    participant L as market/store.js

    U->>PG: 点「＋ 添加技能」或 chevron 菜单第一项「安装第三方技能」→ 填路径/链接 → 回车（第二项「让 Agent 创建技能」走 Creator 草稿，不属于这条流程）
    PG->>API: addSkill({spec}) → RT: POST add（≤ 64 KiB，只有 spec）
    RT->>RT: guard → G0 body/spec 形状 → 分类：path ⇒ 转 S1（`~` 展开后绝对、无 NUL、≤1024）
    RT->>LS: add({spec})
    alt spec 是 GitHub 链接（G1 分类器判出 path 以外的形态）
        LS->>LS: G1 分类 → G2 仓库级锁 github:<owner>/<repo> → G3 浅克隆（`--no-recurse-submodules`，env 自建、**只白名单透传**，60s / SIGKILL；透传清单见下）→ G4 定位（多候选 ⇒ 422 + candidates）→ G5 lstat SKILL.md
        Note over LS,T: 之后就是下面的 S5–S12（清点对象＝要复制的那个子目录；S12 台账仍写）；finally 删 <skillsRoot>/.skc-clone-* 与 .skc-install-*
    end
    LS->>LS: S2–S4 lstat：存在 / 是目录 / SKILL.md 是普通文件（**仅 path 形态**；git 形态由 G4/G5 顶替）
    LS->>LS: S5 声明名 trim（空则目录名）→ isSkillName
    LS->>LS: S6 lstat(skillsRoot/<name>) 存在即拒
    LS->>RT: S7 rescan() 取同一次新扫描 + 注册表快照 → shadowOf(rank < 400) 命中即拒
    LS->>LS: S8 withWriteLock('local:<name>')（与市场写入同一张锁表）
    LS->>LS: S9 清点（≤2000 条 / 单文件 ≤8 MiB / 总 ≤64 MiB / 内部软链即拒；**仅 path 形态**另跳顶层 _meta.json 与 _skillhub_meta.json，嵌套同名照拷）
    LS->>T: S10 临时目录 → 复制 → 目录 fsync → 占位 mkdir + rename
    LS->>LS: S11 回读 SKILL.md 断言 name 一致（不一致 ⇒ 删目录 + 500）
    alt GitHub 形态
        LS->>L: S12 store.append({source:'github', name, repo, ref, commit, installedAt=epoch 毫秒})
    else path 形态
        LS->>L: 到 S11 结束：不写自有台账（copy 不调用 store.append）
    end
    LS-->>RT: {name, path, files, bytes}
    RT-->>API: 200 OK
    API-->>PG: 结局屏「已添加」+ 副行给落位路径 + toast「已安装 <name> · 新会话生效」+ 一次 load('refresh')
    Note over LS,T: 任一步失败 → finally 删临时目录 → 不写台账 → skillsRoot 条目集合与添加前逐字节相同
```

唯一的例外窗口只属 **GitHub 形态的 S12**：台账写失败时目录保留、返回 `500 E_INSTALL_IO`（下次同名添加被 S6 拦下，不产生坏数据）；path 形态不写自有台账，不存在这个例外。path 形态的副本已跳过顶层 `_meta.json`/`_skillhub_meta.json`，无上游元数据时由扫描判 `local/R9` 落「本地技能」组；GitHub 形态仍原样复制仓库自带文件并写 `source:'github'` 台账。守卫顺序、四个新码与不变式见 `docs/contracts/routes.md` §3.3.4 §8.1；弹窗三态见 `docs/contracts/client.md` §3.9.7。

### 4.9 卸载技能（详情页头 → 用户技能根下的真目录）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant DV as InstalledDetail + DeleteConfirm
    participant PG as installed/controller.ts
    participant API as SkillCenterApi
    participant RT as 路由 remove（#18）
    participant LS as local/index.js
    participant D as skillsRoot/<name>/
    participant L as market/store.js

    U->>DV: 头动作组第 2 位「卸载」（deletable(row) 为 true 才渲染）→ 确认弹窗 → 点「卸载」
    DV->>PG: onConfirm（**先关弹窗**）
    PG->>API: removeSkill({name, path})（path = 这一行的 SKILL.md）
    API->>RT: POST remove
    RT->>LS: remove({name, path})
    LS->>LS: D0–D1 body / isSkillName
    LS->>LS: D2–D5 重扫找行 → 软链 → path===null → 路径不等（各一个码）
    LS->>LS: D6 目标目录的父目录逐字等于 skillsRoot 且本身不是软链
    LS->>LS: D7 withWriteLock('local:<name>')
    LS->>D: D8 rm -r（递归）
    LS->>L: D9 store.remove(name)（临时文件 + fsync + rename；无本地记录/无台账文件时幂等 no-op，仍 cleared；失败仍 200 + ledger:'kept'）
    LS-->>RT: {name, dir, ledger}
    RT-->>API: 200 OK
    API-->>PG: closeDetail() 回列表 + load('refresh') + marketInstalledStale()，**没有成功 toast**
    Note over LS,D: 失败 ⇒ 目录仍在、台账逐字节未变 ⇒ 留详情 + .skc_reason
```

卸载**只有这一个入口**（行与卡片上没有卸载位，硬约束 9）；目的地只有 `skillsRoot` 的直接子目录（D6），软链在扫描层 / 前端 / 路由三层同时被拦（硬约束 5）。成功后的「市场卡片已安装标记」靠 `marketInstalledStale()` 在下一次进市场页签时重读，不用 `installedDirty`（`docs/contracts/decisions.md` 附录 S-9）。

## 验收

- **G3 的 git 环境是白名单，透传两类、拒绝一类**：基础键（`PATH`/`HOME`/`TMPDIR`/`LC_ALL` 与「不问凭据」的 `GIT_TERMINAL_PROMPT=0`、`GIT_ASKPASS=`、`GIT_CONFIG_COUNT=1`+`credential.helper=` 等）；
  **网络可达性**透传 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`/`NO_PROXY`（大小写都认，存在才透传）与 `GIT_SSL_CAINFO`/`SSL_CERT_FILE`/`NODE_EXTRA_CA_CERTS`（企业自签 CA 同理，否则「终端能连、面板连不上」）；
  **能改传输方向的**一律不进：`GIT_SSH*`、`GIT_PROXY_COMMAND`、`GIT_ALLOW_PROTOCOL`、`GIT_CONFIG*`、`GIT_EXEC_PATH`——那些会把一次元数据读取变成任意执行。代理与 CA 是网络可达性，与凭据泄露无关；写出清单的常量是 `lib/local/git.js` 内的 `PASSTHROUGH_ENV`（模块内常量，不导出）。
- 添加与卸载：`test/routes/local-routes.test.mjs`（K126–K137）、`test/unit/local-git.test.mjs`（K138–K147）、`test/client/view-skill-dialogs.test.mjs`（两个弹窗）。
- 安装与更新：`test/unit/market-install.test.mjs`（K34 / K123 / K124）。
