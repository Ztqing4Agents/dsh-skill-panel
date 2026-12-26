# 调用流程（读侧）与未定事项

> 类型：契约
> 读者：要跟一次「打开面板 / 点开关 / 启动初始化 / 市场浏览」的完整路径，或要判断哪些行为还没定的人
> 真源：`lib/routes.js`（装配入口）+ `lib/routes/{context,wrapper,skills,market,local}.js` + `lib/scan.js` + `src/client/app/runtime.ts`（合并 store / runtime）与 `src/client/app/coordinator.ts`（跨切片联动）的实际调用顺序
> 更新触发：改读侧调用顺序、缓存策略、初始化时机，或某个未定事项有了结论时，同步改 §4 / §5；写侧在 `docs/contracts/flows-write.md`
> 规模上限：300

编号 §4 / §5 保持原值（原件见 `git show a8141eb:docs/system_design.md`）。2026-11-29 拆分：§4.6–§4.9（安装、更新、添加、卸载）迁入 `docs/contracts/flows-write.md`，编号不变。

## 范围

读侧流程：打开/刷新（§4.1）、开关（§4.2）、Host 半部初始化（§4.4）、市场浏览与跨源搜索（§4.5），以及尚未定型的 §5。

不覆盖：写侧四段路径（`docs/contracts/flows-write.md` §4.6–§4.9）。

## 条款

### 4 调用流程

#### 4.1 打开/刷新（list）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant SH as Shell(SidebarRow/Layout)
    participant PG as SkillsPage
    participant ST as PageStore
    participant API as SkillCenterApi
    participant RT as RouteTable
    participant SC as SkillScanner
    participant LG as InstallLedger
    participant RG as RegistryReader
    participant CL as Classifier

    U->>SH: 点击侧栏「技能」
    SH->>SH: selectPanel('dsh-skill-panel')
    SH->>PG: renderSlot('main', {entryKey:'dsh-skill-panel'})
    PG->>ST: getSnapshot()
    ST-->>PG: status='idle', payload=undefined
    PG->>ST: actions.loading()
    PG-->>U: 骨架（区标题占位 + 4 行）
    PG->>API: list()
    API->>RT: GET api/dsh-skill-panel/list
    RT->>RT: isLoopbackRequest(req)  → false 则 403 E_FORBIDDEN
    RT->>SC: scanUserSkills($DSH_HOME/skills)
    SC-->>RT: ScanCandidate[]（含 symlink / realPath / frontmatter）
    RT->>LG: readLedger(dshHome, skillsRoot)
    LG-->>RT: LedgerFacts（缺失/损坏 → 空 + diagnostics）
    RT->>RG: snapshotRegistry(ctx.skills, cwd)
    RG-->>RT: {summaries(附 rank), complete}
    RT->>CL: mergeCatalog({scanned, registry, ledger})
    CL-->>RT: {groups, excluded, diagnostics}
    RT-->>API: 200 {code:'OK', data:ListPayload}
    API-->>PG: ListPayload
    PG->>ST: actions.ready(payload)
    PG-->>U: 三分区（内置 → 本地 → 已安装）+ 计数 + 页脚
    alt 读取失败且无缓存
        RT-->>API: 500 {code:'E_INTERNAL'}
        API-->>PG: ApiError
        PG->>ST: actions.failed(err)
        PG-->>U: 原位错误（StateDot error + 文案 + 重试）
    else 刷新失败但已有缓存
        PG->>ST: actions.refreshFailed(err)  // 保留 payload
        PG-->>U: 列表不变 + ToastHost 弹「刷新失败，请重试」
    end
```

#### 4.2 开关（本地 / 已安装真目录 / 内置 provider / 软链拒绝）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant SW as EnableSwitch
    participant PG as SkillsPage
    participant ST as PageStore
    participant API as SkillCenterApi
    participant RT as RouteTable
    participant SC as SkillScanner
    participant FM as FrontmatterCodec
    participant AW as AtomicWriter
    participant FS as SKILL.md

    U->>SW: 点击开关
    SW->>PG: onToggle(row, !row.enabled)
    PG->>ST: actions.pending(identityKey)   // 不做乐观 UI
    PG-->>U: 开关 disabled + StateDot(ongoing) + aria-live 播报
    PG->>API: toggle({name, path, enabled})
    API->>RT: POST api/dsh-skill-panel/toggle
    RT->>RT: guard → loopback 围栏 → Origin 校验（写路由）→ 403 E_FORBIDDEN
    RT->>RT: withWriteLock('local:<name>') → 锁忙 429 E_INSTALL_BUSY
    RT->>SC: 重新扫描（磁盘是唯一真源；在锁内）
    SC-->>RT: row' | undefined
    alt row' 不存在
        RT-->>API: 404 E_NOT_FOUND
    else row'.symlink === true
        RT-->>API: 409 E_SYMLINK_READONLY（不写任何字节）
    else row'.path !== path
        RT-->>API: 409 E_STALE_PATH（拒绝同名回退）
    else 身份通过
        RT->>FM: setDisableModelInvocation(bytes, !enabled)
        FM-->>RT: {next, changed}
        RT->>AW: writeDisableFlag(row'.path, !enabled, fingerprint)
        AW->>FS: lstat / read / fstat
        AW->>FS: 写 tmp → fsync → 指纹复核 → rename
        AW->>FS: 回读逐字节校验
        alt 校验失败
            AW->>FS: 回滚原字节
            AW-->>RT: E_VERIFY_FAILED
            RT-->>API: 500 E_VERIFY_FAILED
        else 成功
            AW-->>RT: {path, disableModelInvocation}
            RT-->>API: 200 {code:'OK', data:{name, enabled, modelInvocable, path}}
        end
    end
    alt 成功
        API-->>PG: ToggleResult
        PG->>ST: actions.commit(identityKey, enabled)
        PG-->>U: 开关新状态（下一次 list 亦一致）
    else 失败
        API-->>PG: ApiError{code}
        PG->>ST: actions.fail(identityKey, code)
        PG-->>U: 开关回弹 + 行内 .skc_reason（按 code 取 i18n 文案）
    end
```

- **内置行（provider 开关）**：`POST provider-toggle` → 归一化 `(provider,name)` → 持固定写锁 key `__provider_toggles__`（`PROVIDER_TOGGLES_LOCK_KEY`，锁忙 `429 E_INSTALL_BUSY`）→ 重新 `collect` 断言该身份仍是 `partition:'builtin'` 且 `readonlyReason:'provider-store'` → 写自有存储 → 返回 `{disabled}`。**没有路径可校验，也没有文件被碰**。
- **软链行**：客户端**根本不发请求**（`row.writable === false` ⇒ 不渲染 `EnableSwitch`，渲染 `ReadonlyTag`）；服务端仍保留拒绝（双保险），错误码 `E_SYMLINK_READONLY`，前端文案 `error.E_SYMLINK_READONLY`。

#### 4.4 初始化（Host 半部）

```mermaid
sequenceDiagram
    participant L as cordis Loader
    participant H as HostPlugin(index.js)
    participant WS as ctx.webServer
    L->>H: apply(ctx, config)
    H->>H: dshHome = config.dshHome ?? $DSH_HOME ?? ~/.dsh
    H->>H: skillsRoot = dshHome/skills
    H->>H: makeRoutes(ctx, {dshHome, skillsRoot, registry: ctx.skills, sessions: ctx.sessions})
    H->>WS: ctx.effect(() => routes.map(r => ctx.webServer.register(r)))
    WS-->>H: disposer[]
    Note over H,WS: 重复注册同路径会 throw（宿主契约），故 apply 必须幂等
```

单实例守卫：`apply` 里若检测到同名路由已存在（重复加载同一包），第二次注册会抛错并打断启动 —— 因此 `index.js` 用模块级 `WeakSet<ctx>` 记已挂载的上下文：同一 ctx 再次 `apply` 是 no-op，不同 ctx 可各自挂载，effect cleanup 时删除该 ctx 以便 dispose 后重挂（`PROF/@linxin666/dsh-client-ui-skill-explorer/lib/index.js` 的 `mountOnce(...)` 是同一目的的更完整实现）。

#### 4.5 市场浏览与跨源搜索

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant MP as MarketPanel
    participant ST as store.market
    participant API as SkillCenterApi
    participant RT as 路由 market/bootstrap|list
    participant SRC as sources 适配器
    participant IO as upstream(io)
    participant NH as normalize.js
    participant MM as domains/market/model.ts

    U->>MP: 切到「发现」页签
    MP->>ST: 记 boot=loading
    MP->>API: marketBootstrap()
    API->>RT: GET market/bootstrap
    RT->>SRC: skillhub.categories(io)（10min 缓存，6s 超时）
    alt 分类读不到
        SRC-->>RT: {items:[], ok:false}
        Note over RT: 仍 200：categoriesOk:false，列表照常
    end
    RT-->>API: 200 {sources[], categories[], categoriesOk, total, countsOk}
    API-->>MP: descriptors → 来源筛选项由数据渲染

    MP->>ST: 记 filters（source=skillhub, sort=recommended）
    MP->>API: marketList({source:'skillhub',…})（一次只看一个来源：切换菜单才换源）
    API->>RT: GET market/list?source=…&sort=…&limit=12(&cursor)
    RT->>SRC: search(q) 当 keyword 非空，否则 list(q)
    SRC->>IO: getJson(白名单过的 URL)
    IO-->>SRC: JSON（超时 10s / 体积上限）
    SRC->>NH: 原始条目 → MarketItem
    NH-->>SRC: items（缺 = null）
    SRC-->>RT: {items, next, total}
    RT-->>API: 200 {sourceId, sort, keyword, category, items, next, total}
    API-->>MP: 单源一页
    MP->>MM: mergeBatches([{sourceId,items}…], {existing})
    MM-->>MP: 按源拼接 / 去重后的列表
    MP-->>U: 首屏骨架 → 卡片网格（先画字母头像，不等图标）

    opt 页面上有缺图标的条目（两个页签共用一条循环，非阻塞）
        MP->>ST: iconSeeds(market) 先播种：列表里 iconUrl 非空、图标缓存还没有该键的条目<br/>（marketIconsSeeded，不写 iconsTried）
        MP->>ST: nameSeeds(market) 同步播种标题：列表 displayName 非空、names 还没有该键<br/>（marketNamesSeeded，同样不写 iconsTried）；两者任一非空 ⇒ 播完 return，等下一轮
        Note over MP: 播种是本地动作，写完缓存会再触发一轮 effect，那一轮才走网络<br/>所以「从市场装 SkillHub 技能 → 切已安装」是 0 次请求
        Note over MP: 候选 = iconBatch(payload, market)：市场半边是 ClawHub 无图条目，<br/>已安装半边是 row.upstream 有身份却还没问过的行；坏 owner/slug 跳过；每源 ≤12、总 ≤24
        alt 「我的」页签（默认页签，市场面板根本没挂）
            MP->>API: marketIcons({items:[{source,owner,slug}…]})
            API->>RT: POST market/icons（混源，Host 分组分发）
            RT-->>API: { icons: { "source:owner:slug": url|null }, names: { …: title|null } }
            API-->>MP: 每个身份的 url 与上游标题（各自可为 null）
            MP->>ST: marketIconsReady（null 也记 iconsTried）+ marketNamesReady（null 忽略）
            MP-->>U: 已安装行的字母瓦片换成市场那张图；拿不到就保持字母
        end
        MP->>API: marketIcons({source:'clawhub', items:[{owner,slug}…]}) ≤24 条
        API->>RT: POST market/icons
        RT-->>API: { icons: { "clawhub:owner:slug": url|null } }
        API-->>MP: 每个 id 的 url 或 null
        MP->>ST: marketIconsReady（null 也记进 iconsTried，同一 id 只问一次）
        MP-->>U: 有图的卡片把字母换成图；没图的保持字母（失败静默，不弹错）
    end

    alt 该请求 rejected（503/502/504）
        MP->>ST: marketListFailed
        MP-->>U: 整页错误态 + 重试（不显示空态：空 ≠ 失败；单源没有「部分源失败」中间态）
    end

    U->>MP: 输入关键词（250ms 防抖）/ 回车（立即）/ 清空（立即）
    MP->>ST: keyword 变化 → 清分页
    Note over MP,ST: 请求中保留旧 items —— 刷新、搜索、切筛选都一样，不换骨架

    U->>MP: 触底（距底 200px）
    MP->>API: 当前源 cursor !== null 才发一次（cursor 原样回传）
    Note over MP: next === null 即到底，显示「没有更多了」
```

四条分支与两条失败分支的判据：切来源 / 切分类 / 切排序 / 换关键词 ⇒ 都清 `pages/cursors/exhausted/detail` 并重拉第一页，且都**保留 `items`**（旧列表直出、不换骨架），`scrollTop` 按 `docs/contracts/client.md` §3.9.1 的落点复位到 **0**（筛选一变就是新查询，不保留原位置；**页头刷新随 U20 撤除，市场页没有这个驱动**，别照着别的页签把入口补回来）；答案落地时整表替换（首屏重取不带 `existing`）；**首屏失败按有没有可回填的快照分两支**（快照按 `source|category|sort|keyword` 存、会话内 LRU 8，见 `docs/contracts/client.md` §3.9.1）：本查询**没有**可回填的快照（从未成功过，或上次成功是空列表）⇒ 整页错误态 + 重试；本查询**有非空快照** ⇒ 保留上次的结果、列表上方只加一行「刷新失败，请重试」的陈旧行，卡片不换骨架也不回顶部；追加失败 ⇒ 已有卡片留着，尾部给「重试」（`market/list` 用 HTTP 状态码表达失败，见 `docs/contracts/market-routes.md` §3.7.2）。市场一次只看一个来源，所以没有「部分源失败」这一支。

### 5 待明确事项

> 详细取舍与验证方法见 `docs/contracts/decisions.md` 的「待明确 / 假设」一节。这里只列**影响实现顺序**的三项。

| # | 事项 | 现行采用 | 影响 |
| --- | --- | --- | --- |
| D1 | `SkillSummary` 不暴露 `rank` | 用 `source`/`provider` 反推（1.4.3），第三方 provider 一律按 600 | 只有当某个 provider 自报 rank ≠ 600 时，同名裁决可能与模型实际拿到的不一致；验证方法见文末 A1/A2 |
| D2 | PRD 两句「rank 小者胜」与「内置永远胜出」在 bundled(600) vs user(400) 时互斥 | 取 **rank 小者胜**，理由见 `docs/contracts/decisions.md` Q-B | 若用户坚持「内置永远显示为内置」，需要在 `mergeCatalog` 里加一条覆盖规则，改动 1 个函数 |
| D3 | 页头停靠用「克隆量测 + 插值」在真机上是否稳定 | 照 port 宿主实现 | 若抖动，降级阶梯：① 去掉逐部件插值，只保留 sticky + `data-compact` 的 padding/分隔线切换；② 再不行退回纯 `position:sticky` + 静态 28px。每一级都要在真机对着宿主插件页比对后再决定 |

## 验收

`test/client/api.test.mjs`（请求形状）、`test/routes/routes.test.mjs`（真实落盘到临时目录）、`test/client/state.test.mjs`（pending → commit / fail）、`test/routes/index.test.mjs`（初始化与 `ctx.effect` 释放）。
