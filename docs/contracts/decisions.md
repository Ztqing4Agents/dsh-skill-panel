# 决策登记：长期口径与取舍

> 类型：规范
> 读者：想知道「为什么不是另一种做法」的人；改判据或 UI 口径前先看这里
> 真源：现行代码与测试 + 本表；历史过程与已作废结论见 `git log -S` 与 `CHANGELOG.md`
> 更新触发：拍下新的长期口径或取舍时追加，不改历史结论
> 规模上限：400

本表只登记仍生效的口径与取舍；附录字母与决策编号保持原值、不复用。已作废结论、PRD 原文列、用户原话流水与历次过程读数已移出，交给 git 与 CHANGELOG。

## 附录 B 决策登记：与 PRD 的偏离与更正

| # | 现行口径 |
| --- | --- |
| B-1 | 页头状态文案取宿主 `.updatesNote` 的 12/18；0.4 起宿主已无可见 `updatesNote`，结论落在侧栏 `.skc_updateDot` 与详情版本区块（K119 / K137）。 |
| B-2 | 刷新用 `StateDot state="ongoing" size={13}`，开关 pending 用 14px 占位 + `StateDot`；刷新 ≥400ms、重复点击忽略。 |
| B-3 | 错误态照宿主：容器 error 色、文字 tertiary、红色 `StateDot state="error"` + `role="alert"`。 |
| B-4 | 已安装行可点进详情（开关仍是行内唯一独立动作位）；hover / `:active` 分别绑 `--dsw-alias-interactive-bg-hover` / `--dsw-alias-interactive-bg-active`，与宿主同令牌同值；刻度见 `docs/contracts/visual-row.md` A.5。 |
| B-5 | 分段控件与开关直接用 primitives 组件（`SegmentedTabs` / `Switch`），不手写 CSS，`className` 只调容器。 |
| B-6 | 页签 `<600px` 改 `flex:none; order:2`、工具条 `order:3`；其余见 `docs/contracts/visual.md` A.8。 |
| B-7 | 软链技能只读、不给开关：扫描层给 `symlink` 事实 → 前端渲染只读标记 → 写路由返 `409 E_SYMLINK_READONLY`（`AGENTS.md` 硬约束 5）。 |
| C-2 | 无「实验性插件」分区、无「更多 ›」。 |
| C-6 | 页脚保留「另有 N 个技能…」一行。 |
| C-7 | 软链行右侧改静态标记（无开关）。 |
| C-8 | 软链行不预留 22px 进度环位（永不 pending）；行高仍 64px（标记 18px < 20px 开关）。 |
| KI-1 | `E_BAD_NAME` / `E_BAD_PATH` 在 `locale/*.json` 有兜底文案并收录进 `ROW_ERRORS`。 |
| KI-2 | `parseFrontmatter` 支持块标量读侧；写入器只替换 `disable-model-invocation` 一行，与解析器解耦（§3.2.4）。 |
| KI-3 | `write-skill.js` 写前 `lstat(file)`，软链直接 `409 E_SYMLINK_READONLY`；两次指纹复核统一 `lstat` 口径。 |
| AB-1 | **数据层以 `skillhub.cn` 站点为准**：读哪些键、走哪条数据通道对齐站点取值表达式；与站点不同的读法逐条登记在 `docs/contracts/market.md` §7.4。**不得**以「我方链路更自洽」偏离数据层。 |
| AB-2 | **显示层自有**：画什么、画成什么样由产品决定；卡片 chip 取 `subCategories`、英文界面分类名取 `nameEn`、徽标与评分呈现与否都属显示层，不因与站点不同而判缺陷。 |
| AB-3 | 判据只问一句：这个值是读上来的（服从站点），还是画上去的（服从产品）。 |
| Q-B | 同名裁决取 **rank 小者胜**，保 G1「面板显示的就是模型拿到的那条」；不设「内置永远胜出」覆盖规则。 |
| Q-D | 侧栏行 `PANEL_ORDER = 40`，排在已知行之后。 |

## 附录 E 市场轮决策登记

| # | 现行口径 |
| --- | --- |
| E-1 | 市场卡面无描边（`radius-xl` + hover 底色 + `cardOpen::after{inset:0}` 铺满），描边只留在头像框；竖向排布与 `padding:14px` 见 `docs/contracts/market.md` 附录 F。 |
| E-2 | 两源「概述」都从 `SKILL.md` 派生：`stripFrontmatter()` 取正文、`parseFrontmatter()` 取声明 `name`；正文为空回落 `summary`。 |
| E-3 | 包内 `SKILL.md` 的 `name` 不合规时硬失败 `422 E_SKILL_NAME_INVALID`，回显 `data.declaredName`，**不改名、不用 slug 顶替**（宿主加载器按 `SKILL_NAME` 判，改名只会产出永不生效的目录）。 |
| E-4 | 契约按读者任务拆容器，编号与锚点原值保留、不重排；现行分区见 `AGENTS.md`「编号分区」与附录 AA-1。 |

## 附录 H 首字母瓦片对齐 skillhub.cn

| # | 现行口径 |
| --- | --- |
| F-1 | 无图标条目用 6 组粉彩（accent 10% 底、天空组 12%，实色字），色值逐项对齐站点；散列 FNV-1a 与首字规则不动。 |
| F-2 | **主动放弃 ≥4.5:1 对比度判据**，改由「与站点逐值一致」当判据；刻度见 `docs/contracts/visual-row.md` A.5 与 A.9，不按 4.5:1 去「修正」。 |
| F-3 | 瓦片 48×48、`radius-lg`（16px）、17px/700、`Outfit` 不引入；尺寸与圆角为共用容器红线，改尺寸会回归行高。 |

## 附录 I 已安装技能图标同步轮

| # | 现行口径 |
| --- | --- |
| I-1 | 图标与标题只做会话内缓存（`market.icons` / `iconsTried` / `market.names`），不落盘、不读别人的存储（`AGENTS.md` 硬约束 10）。 |
| I-2 | 已安装行主动解析一次：图标循环收在 `domains/market/controller.ts` 的 `syncIcons`（runtime 绑定期间订阅 store），候选同时含市场缺图条目与已安装有身份未问过的行；每源 ≤12、总 ≤24，失败静默。 |
| I-3 | 手工 / 别的工具装的技能无身份 ⇒ 字母瓦片；**不从目录名反推**、不按名字 join 台账、不用 slug 猜 owner。 |
| I-4 | 已安装行标题用上游标题（`names[key]` → 本地 `metadata.displayName` → `row.name`），`row.name` 退到 tooltip；容器、字号、单行省略不动。 |

## 待明确 / 假设

入口名（`locale/*.json` 的 `meta.title` / `panel.label`）与添加菜单降级（附录 U）已落地；A1–A8 的初始假设已由现行契约取代。余下长期口径见附录 B 的 Q-B / Q-D。

## 附录 J 市场卡片结构口径

| # | 现行口径 |
| --- | --- |
| J-1 | 来源标识用内联位图（`src/client/domains/market/marks.tsx` 两段 `data:image/png;base64`，16×16、`title` 保留来源名），零网络、零新路由、不新增依赖。 |
| J-3 | 三段为下载 / 收藏 `stars` / 评分 `4 + min(1, score/100000)` 量化一位小数；`score <= 0` 时评分段不出现；`rating` 不进数据层。 |
| J-4 | 三段独占一行（`repeat(3, minmax(0,72px))` 左对齐），安装按钮另起一行右对齐；按钮四态宽度变化不影响数字列 x。 |
| J-5 | 缺段槽位占位、内容不出现（无图标/数字/破折号、`aria-hidden`）；三格全缺时整行不渲染。 |
| J-6 | 作者行 `@owner/slug`（`authorTextOf` 三级回落：`owner/slug` → `owner` → `author`），不显示 publisher 中文名。 |
| L-5 | 本地收藏全链路退役：收藏模块、路由、状态、文案与旧用例均已删除；负向门禁由 K181 守。 |

## 附录 K 市场工具栏间距

| # | 现行口径 |
| --- | --- |
| K-1 | 去掉宿主 `.marketButton{margin-left:-8px}`，搜索框与来源菜单、来源与排序菜单盒距 8px；刻度见 `docs/contracts/market.md` 附录 F。 |
| K-2 | 来源与排序菜单同带 `skc_marketSelect`：字重 500、`max-width:240px`、标签省略。 |
| K-3 | `input::-webkit-search-cancel-button` 关掉原生清空按钮，只留自绘（带 `aria-label` / `title`，可本地化）。 |
| K-4 | 仅排序菜单用 `.skc_marketSelectTrailing{margin-left:-8px}` 抵消一次 gap，两段视觉读成 8 / 10，搜索框那一段保持 8px。 |

## 附录 L 市场卡片重排

| # | 现行口径 |
| --- | --- |
| L-1 | `.skc_marketCardEnd` 在 `.skc_marketHead` 右侧、`z-index:1` 不动；头部 `align-items:center` + `nowrap`，标题行 `flex-wrap:nowrap`、标题 `flex:0 1 auto; min-width:0`，长标题省略、品牌图紧跟标题。 |
| L-2 | `MARKET_STAT_SLOTS` 与 `statSegments` 顺序 `rating·downloads·saves`；槽位恒三格，缺段留空。 |
| L-4 | `tags` 为空数组时整行不渲染，不用占位；高度差由 grid `stretch` 补。 |

## 附录 N ClawHub 数据源改走 SkillHub 镜像

| # | 现行口径 |
| --- | --- |
| N-1 | 单上游 `api.skillhub.cn`：目录 / 详情 / 安装包 / 图标全走镜像，浏览器半部零直连（`AGENTS.md` 硬约束 13）。 |
| N-2 | 数字取镜像；`detail()` 用一次镜像列表查询（`keyword=<slug>`，按 `slug` + `upstream_owner_login` 双匹配）覆盖五个字段，保证卡片与详情同数；零命中或失败退回失败，不猜 namespace。 |
| N-4 | 身份取 `upstream_owner_login`；缺则剥 `clawhub_` 前缀，剥不出就丢条目。 |
| N-8 | 双匹配按镜像行的 `upstream_owner_login`，不按设计期样本值。 |
| N-10 | 卡片 / 详情 / 安装三处都取镜像版本；一致性优先于新鲜度，要装官方最新版只能去 ClawHub 官网。 |
| N-11 | 两条图片代理（`market/lucide` / `market/clawhub-icon`）已删；`icons()` 与 `market/icons` 留下服务已安装行。 |

## 附录 O 筛选向 skillhub.cn 靠拢

| # | 现行口径 |
| --- | --- |
| O-1 | 默认 `all` scope，上游不传 `source`。 |
| O-2 | `skillhub` scope 传 `community`；`enterprise` 行按行折叠成 `skillhub` 身份（不进键）。 |
| O-3 | 三个 scope 都渲染分类 chips，计数按 scope 各算、缓存 key 用 `sourceParam`。 |
| O-4 | 四项排序全上；只改文案值、不改机器键名。 |
| O-5 | 任何筛选变化必清分页；游标形状仍是 `{page}`，不加筛选签名；保留 `items` 直出见附录 P。 |
| O-6 | 不做「不限 API Key」过滤，不预留占位 UI。 |

## 附录 P 重取期间旧列表直出

| # | 现行口径 |
| --- | --- |
| P-1 | 刷新 / 搜索 / 筛选一律保留 `items`；`clearedPaging` 按「有 items 就 `ready`」给 `listStatus`，`pages > 0` 才画尾部占位卡与「正在加载更多」。 |
| P-2 | 已有 chips 行时不叠骨架，旧计数留原位、新数字就地替换；只有首屏才画骨架。 |
| P-3 | `Menu` 关闭焦点回弹补偿：打开菜单记偏移，关闭后 150 ms 内监听容器 `scroll`，被拉到 0 就写回；选中的值变了则解除补偿，落点交给 P-5。 |
| P-4 | 不收窄骨架高度去凑「高度不变」，保留旧列表收益相同、代价更小。 |
| P-5 | 筛选键（`source`/`category`/`sort`/`keyword`）变时 `useLayoutEffect` 在 paint 前瞬时写 `.skc_pageBody` 的 `scrollTop = 0`；键不变（翻页 / 加载态 / 详情往返 / 刷新）一律不碰。 |

## 附录 Q 已安装详情页的设计参照

> 采集纪律：宿主**确有**「插件详情页」。对 asar 只用 `grep` 搜中文会静默漏检，采集一律用 node 读 asar；现行刻度以 `docs/reference/host-plugin-page.md` 为准。

| # | 事实 / 口径 |
| --- | --- |
| Q-1 | 宿主**确有**「插件详情页」：`dsh-client-ui-plugin-manager/lib/client.js` 的详情页键含 `crumbRoot:"插件"`、`backToList:"返回插件"`、`openDetail:"查看 {name}"`、`uninstall:"卸载"`、`uninstallLabel:"卸载 {name}"`、`versionTag:"v{version}"`、`sourceTitle:"来源信息"`、`sourceSpec:"代码来源"`、`sourceVersion:"当前版本"`、`sourceBuiltIn:"内置"`；渲染顺序为「头行（图标 + 卸载 + 开关）→ `titleRow` → 描述 → 正文/说明 → 来源信息」。 |
| Q-2 | `grep` 对 asar 里中文会**假阴性 / 静默漏检**；采集一律 node 读 asar 或 node 逐字节读（`u32@4 = headerSize`、`u32@12 = jsonLen`、JSON 从 byte 16 起、内容区 = `8 + headerSize`），不得据中文 0 命中判「不存在」。 |
| Q-4 | 宿主详情页确切 px **未逐值采集 / px 待真机取色**；hover 与 active 令牌已由 B-4 与 `docs/contracts/visual-row.md` A.5 收口，不在旧读数上打补丁，按 `docs/reference/host-plugin-page.md` 头注整份重采。 |

## 附录 R 更新检测对齐宿主

| # | 现行口径 |
| --- | --- |
| R-1 | 版本区块只上屏「发布于 `{date}`」绝对日期 `YYYY-MM-DD`，不用相对时间；与 `docs/contracts/market-data.md` §3.8.1「卡片与详情不显示 `updatedAt`」不冲突（不同字段）。 |
| R-2 | 候选版本 = `versions[0]`；判据「只比相等、不排序」，不做版本大小或预发布判断；文案与上屏五态真源在 `docs/contracts/installed-detail.md`。 |
| R-3 | 宿主四个分支整条删除（`新版本需要更新 DSH` / `没有可直接安装的新版本` / 预发布·弃用·peers 标签 / `安装源 {registry}` 一行）：技能包没有 peer、`bundle`、预发布与弃用字段，只有一个镜像，写进代码就是永远绿的假覆盖率。 |
| R-4 | 覆盖安装用两次 `rename` 的原子交换（旧目录 → `.skc-backup-*`、暂存 → 目标），不做「先移出再装」的两段式；失败路径见 `docs/contracts/market-install.md` §7.11。 |

## 附录 S 添加技能与卸载技能

| # | 现行口径 |
| --- | --- |
| S-1 | 添加为一段式：`{spec, path}` 或 `{spec}` 一次请求跑完校验 + 复制 + 落位 + 回读 + 台账（入参现名 `{spec}`，见 T-1）；弹窗三态 `idle → busy → done`。 |
| S-3 | 接受 `~` / `~/…` 前缀（展开后仍过绝对路径、无 NUL、≤1024 三关）。 |
| S-4 | 不加「本会话正在使用」守卫：技能目录由 `skill-filesystem` 以 `watch: true` 热刷新，不存在「文件没了但代码还在跑」的坏态；真机观察项见 `docs/contracts/acceptance.md` 第 9 条。 |
| S-5 | 卸载成功不发 toast：`closeDetail()` + 一次 `load('refresh')` + `marketInstalledStale()`，notice 不新增第四种 kind；添加成功复用 `install-ok`。 |
| S-6 | 影子判据 = 重扫后存在 `rank < rankOf('user-dsh')`（400）的同名注册表行；覆盖 runtime 与 `excluded` 档，不拦 `bundled(600)` 与 `user-dsh(400)`；落点 `shadowOf(summaries, name)`，409 `E_ADD_SHADOWED`。 |
| S-7 | 自有台账不记 `source:'local'` 记录；`lib/ledger.js` 的 `own-record` 忽略 `source === 'local'`（保留 github、市场源、无 source 旧记录与旧 `skills{}` map）；`market/installed` 跳过 `local`/`github` 记录。目录自带 `_meta.json` / `_skillhub_meta.json` 者仍按 R6/R7 落 `installed`（边界见 K184）。 |
| S-8 | 所有写复用市场安装那一张锁表、无第二套互斥：`install` 用 `source:owner:slug`；`update` / 本地 add·remove / `backfill` / `migrate` 用目录键 `local:<name>`，同一目录互斥；`E_INSTALL_BUSY` 文案为「正在被处理」。 |
| S-9 | 卸载成功后市场卡片已安装标记用 `marketInstalledStale()` 置回 `installedReady`，不用 `installedDirty`（避免两个字段各触发一次重扫）。 |
| S-10 | `＋ 添加技能 ⌄` 可用：主按钮开弹窗、chevron 开「让 Agent 创建技能」菜单项；原生 tooltip 与 `add.comingSoon` 键已退役。 |
| S-11 | `asLocalError` 沿用既有面码 HTTP 状态：三级查表 `LOCAL_STATUS`（四键）→ `MARKET_STATUS` → `FACE_STATUS`（§8.1）→ 兜底 `E_INTERNAL`；`isKnownCode()` 三表都认。 |
| S-12 | 删除失败行内文案走 `reasonText` + `ROW_ERRORS`；添加侧仍走 `reasonKeyOf`；`E_DELETE_IO` 两个集合都登记，不新增键。 |
| S-13 | 0.4 宿主已无可见 `updatesNote`：整页无 `.skc_status` / `status.updates*`，刷新轮只保留 `.skc_progressAnnouncement` 视觉隐藏播报，静止态不显示结论句；结论落点改为行内 `.skc_statusTag` 与详情版本区块（K119 / K137 / K179）。 |
| S-14 | 用户可见词汇统一「卸载」（宿主同词优先），键名与内部标识（`detail.uninstall`、`delete.*`、`error.E_DELETE_IO`、路由 `remove`）一律不改；描述磁盘动作的词仍用「删除」。 |
| S-15 | 「技能市场」页签不渲染页头工具条（整行 `hidden={!onInstalled}`），市场页没有页头刷新入口；见 `docs/contracts/client.md` §3.5 / §3.9.8。 |
| S-16 | `marketReload()` 已删除、不留预留；市场重取驱动只有面板 effect（切回页签 / 搜索 / 筛选变化）与整页错误态「重试」，`clearedPaging` / `pages=0` 语义挂在这两条驱动上（K49 / K101）。 |

## 附录 T GitHub 添加形态

| # | 现行口径 |
| --- | --- |
| T-1 | `add` 入参为 `{spec}`，不做双字段兼容；`{path}` 落 `E_BAD_REQUEST`。 |
| T-2 | `E_BAD_PATH` 只覆盖「看起来是路径（`/` 或 `~` 开头）但展开后不合法」（NUL / 超 1024 / 展开后仍非绝对）；其余归 `E_GIT_SPEC_INVALID`。 |
| T-3 | 接受 `/tree/<ref>[/<sub…>]` 与尾斜杠，比宿主宽（宿主 `HOSTED_REPOSITORY_URL` 只收三段）；`ssh://git@…` 与 `*.tgz` 都拒。 |
| T-4 | 克隆超时 60s（宿主 5s `ls-remote` 只问 HEAD，`clone --depth 1` 要下真内容）。 |
| T-5 | 不复刻「GitHub 失败」恢复专屏（宿主动作是改用 npm 国内镜像，本面板无镜像可换）；能力退化为 `E_GIT_UNREACHABLE` 字段下报因。 |
| T-6 | 不接 SSH / 非 `github.com` 主机 / tarball / URL 内嵌凭据，统一 `E_GIT_NOT_SUPPORTED`。 |
| T-7 | 「分支 / 标签不存在」与「凭据需要登录」并入 `E_GIT_REPO_NOT_FOUND`，不新建码。 |
| T-8 | `ref` 只取 `/tree/` 后第一段；含 `/` 的分支名不支持，不做试错克隆。 |
| T-9 | path 形态不写自有 `_meta.json`、拷贝跳过顶层 `_meta.json` 与 `_skillhub_meta.json`（防带市场元数据命中 R6/R7），GitHub 形态原样复制仓库自带文件；`lib/market/store.js` 的 `normalizeRecord` 白名单与写侧同轮扩容。 |
| T-10 | `add.fetching` 为 P0；多候选点一条只改写输入、不自动提交。 |
| T-11 | 相对路径、裸 `o/r`、`github.com/o/r`（无 scheme）归 `E_GIT_SPEC_INVALID`，不新建码。 |
| T-12 | git 形态锁键取 `github:<owner>/<repo>`，不取 `local:<name>`（克隆时还不知道技能名）；同名并发由 S6 与 `landSkill` 的 `mkdir` claim 兜住。 |
| T-13 | `locateSkillDir` 在 `rules.js`，`async` 且只读（无时钟、无网络、不写盘）；「纯」的定义收紧为此。 |
| T-14 | git 错误文案压短，键与值的真源是 `locale/zh.json`，以此为准。 |
| T-15 | `E_ADD_AMBIGUOUS_SKILL` 的 `data` 由 `addFromGithub` 在 G4 补齐 `owner`/`repo`（客户端据此拼 `github:<o>/<r>#path:<sub>`），其余码原样透出。 |
| T-16 | 产物上限只拦「误把 react/react-dom 打进产物」（它们本该由 shell 提供），不是压字节预算；现行值与旧值回归由 `test/contracts/bundle-contract.test.mjs` 与 K115 守，不在文档复述数字。 |
| T-20 | 版本检查按宿主 `manager-store` 移植：`refreshProgress` 只由刷新轮写（`loading` → `checking{current,total}` → `null`）；自动检查与会话内 5 分钟 TTL 见 AE-4；单行 2s / 整轮 8s 预算与 `E_BUDGET`/`skipped` 已删除；更新在飞跳过该身份；`dropStaleVersions` 清失效结论；未查完不给状态句；字段摊平在 `checks[key]`，键仍是 `source:owner:slug`（判据 K118 / K178 / K179 / K180）。 |
| T-21 | 产物上限同 T-16，现行值只在 `test/contracts/bundle-contract.test.mjs` 写一次。 |
| T-22 | S1–S3 按 MIT 条款移植宿主代码：函数与小组件可逐字抄，整页不抄；不另立 `NOTICE`、不改 README 致谢；移植范围只登记在本条与 `git log`。 |

## 附录 U 添加菜单两项

| # | 现行口径 |
| --- | --- |
| U-1 | 第二项复用宿主 Creator 草稿（`uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: 'cordis' })`），不自己造创建流程；不新建会话、不传自定义 preset、不改 `clearPreviousDraft`。 |
| U-2 | `src/client/app/index.tsx` 的 `inject` 声明 `uiWorkspace`；两层降级：菜单打开前判 `ready = typeof uiWorkspace?.startSession === 'function'`（读本身抛错当作没有），点击时 `startSession` 抛错吞掉并返回 false；`ready` 为假时该行 `disabled`、副行 `add.createWithAgentOff`，两种都不抛错、不把整页转成错误态（`AGENTS.md` 硬约束 11）。 |

## 附录 V 官方列表投稿硬闸（awesome-dsh-plugin）

| # | 硬闸 |
| --- | --- |
| V-1 | 只投 `data/plugins/<owner>__<repo>.yml`；字段仅 `url` / `name` / `category` / `description.{en,zh}` / `icon` / `tarball`，`description.en` 必须单行，`icon` 只收 GitHub 托管的位图，截图放本仓 `screenshots.json`。 |
| V-2 | 仓库需 `dsh.bundle` manifest + `dsh-plugin` topic + 建满 1 天；官方 `regate` 每 6 小时重跑，达标自动转绿，不必重开 PR。 |
| V-3 | 条目页 200 只证明 yml 存在；能否进 `index.json` 取决于探针是否登记到 npm 包（页面缺 Stars / Downloads / npm 名一行＝未登记，静默不进索引）；验证用 `?cb=$(date +%s)` 绕缓存搜包名，`cdn.dsh.so/market/index.json` 收录最快。 |

## 附录 W 对外文案口径（README / Release）

| # | 硬闸 |
| --- | --- |
| W-1 | README 骨架与体量见 `docs/standards/readme-standard.md` 与 `check:docs` R12；正文只写使用者视角，内部架构、路由表、错误码与像素刻度不进 README。 |
| W-2 | `README.md` 与 `README.en.md` 章节一一对应、同名条目数相等，改一侧必须同轮改另一侧；命令、包名、错误码、路径字面量不翻译。 |
| W-3 | 只放有可验证来源的徽标（npm 版本 / npm 下载量 / `engines` 静态值 / 许可），不放 CI 徽标、自造数字与「100% 安全」类断言；许可徽标取 `github/license/<owner>/<repo>`，不用 `npm/l`。 |
| W-4 | Release 正文体例见 `docs/standards/release-doc-standard.md`；纯版本号 `vX.Y.Z` 标题、正文不写仓库侧五行头注；发版同轮在 `docs/releases/` 补同名文件，`check-version` 断言每个 tag 都有对应文件；`CHANGELOG.md` 是变更条目真源，release 只回答「对升级者意味着什么」。 |
| W-5 | CHANGELOG 体例见 `docs/standards/changelog-standard.md`；`check-docs` R6 与 `check-docs:standards` G6 交叉校验结构；`CHANGELOG.md` 记全部可感知变更，`docs/releases/` 只做摘要、事实不得超出它。 |

## 附录 X 写入不保 mode 的取舍

| # | 口径 |
| --- | --- |
| X-1 | 不做权限位保真：临时文件按原文件 mode 创建、之后不 `chmod`，`rename` 换 inode 后 mode 即 `mode & ~umask`；取值见 `docs/contracts/routes.md` §3.4.3。 |
| X-2 | 参照 `dsh-market` 与宿主 `dsh-atomic-write`，两者都不保留用户文件权限位。 |
| X-3 | 代价：umask 022 下共享目录中原本 group 可写的 `SKILL.md`，一次停用或启用后同组用户写不进去且无报错——刻意接受。 |
| X-4 | 写入后逐字节回读校验 + `parseFrontmatter` 断言 + 失败回滚（`verify` / `restore`）不动。 |

## 附录 Y 内置插件位图标改画宿主默认图形

| # | 口径 |
| --- | --- |
| Y-1 | 「无图标保持首字母头像」只对技能位与市场位有效；**内置插件位**（已安装列表块、插件页头）`pluginIcon` 为 `null` 或解码失败 ⇒ 画宿主 `PluginArtworkDefault` 36，两处同图同尺寸、框底透明；真源 `docs/contracts/client.md` §3.9.2 第 7 条、`docs/contracts/visual.md` A.9。 |
| Y-2 | 宿主 `PackageArtwork` 中 `row` 形态画 `PluginArtworkSubagent` 30、包卡片与详情页头画 `PluginArtworkDefault` 36；本面板两处插件位都取后者，读数见 `docs/reference/host-plugin-page.md` §7.3。 |
| Y-3 | 36 的图坐在 48 内容盒里，`tileElement` 只在画字母那一帧写 `--skc-avatar-bg` / `--skc-avatar-ink`，画图时回落透明底；`.skc_pluginIconImg` 一条给框内 36，列表块与页头共用。 |
| Y-4 | 不采用 `PluginArtworkSubagent`（size 30）；插件页里的技能行（`callIcon`）仍是首字母头像。 |

## 附录 Z 宿主支持面（区间、验证与换代）

区间、验证面、换代纪律与 Z-1–Z-19 的编号登记都在 `docs/contracts/host-support.md` §12（Z-14 已废止），本附录只留指针。

## 附录 AA 文档体系裁决

| # | 口径 |
| --- | --- |
| AA-1 | 契约按 300 行档守、超线拆容器而不抬档；`decisions.md` 留 400 档，因为只增不改、按附录归档。拆容器同轮改测试头注与 `sectionOf()` 切片源（`AGENTS.md` 硬约束 16）。 |
| AA-2 | `docs/reference/` 不挪回根 `reference.md`；出现第二份参考时按规范重排一次。 |
| AA-3 | 项目级 `MEMORY.md` 维持 `.gitignore`、不入库；可 grep 的断言送回契约，不能做错的事送回 `AGENTS.md` 硬约束。 |
| AA-4 | `README.en.md` 进 `.docs-standards.json` 的 `exclude`，标准门禁只覆盖中文版 README；同构由 W-2 守，英文版体量由 `check:docs` R12 守。 |
| AA-5 | `§9–§11` 永久留给三份写作体例，契约续编从 `§12` 起；现行写法见 `AGENTS.md`「编号分区」。 |

## 附录 AC 上游身份漂移

| # | 口径 |
| --- | --- |
| AC-1 | 「同一技能」= `source` + `slug` 逐字相等、`owner` 不参与；候选多于一条时先认精确证据（发布者 id / 当前 handle），无精确证据才只认「候选集内恰好一条」且必须带完整性证据；判据只有 `lib/market/identity.js` 的 `sameSkill` 一处实现。 |
| AC-2 | 三道护栏：精确档或候选集内唯一（`data.total` 覆盖本页，否则 fail-closed）、写入前「包声明名 = 本机目录名」（`E_SKILL_NAME_MISMATCH`）、确认弹窗「作者 A → B」；挡不住作者真换了人且名字没变，只能让读者看见。 |
| AC-3 | `_meta.json`、台账、`MarketItem`、`scan.upstream` 只加 `publisherId` / `ownerHandle` 两列，键公式一律不改；更新请求的 `owner` 送当前 handle，使 `plan()` 解析与 `withLock` 键归一。 |
| AC-4 | 读侧兜底不放大任何既有预值，且只开在 `versions` 与图标事实两条**读**路由上；结果进 per-instance 缓存，无漂移行零额外调用；`detail` / `install` / `plan` 不开口子。 |

## 附录 AD 身份落盘：`publisherId` 装稳定 id、`ownerHandle` 装 handle

| # | 口径 |
| --- | --- |
| AD-1 | `publisherId` = 发布者稳定 id，`ownerHandle` = 装载那一刻的公开 handle；四处载体（`_meta.json`、台账 `installs[]`、`scan.upstream`、`MarketItem`）同一口径，`publisherId` 不进任何键；字段不叫 `ownerId`（那是上游数值账号 id），只认 `publisherId`，不读 `ownerId` 别名、不写回，v2.0.0 已下线读侧兼容。 |
| AD-2 | `publisherIdOf(raw)` 一处取值：SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login` 优先、缺则回落 `displayName`；写路径同一值来自 `plan()`。 |
| AD-3 | `publisherId` 留空（上游没给命名空间）时 `_meta.json` 与台账都写 `""`；`scan.upstream.publisherId` 给 `null`，不拿 handle 冒充 id。单一形状在 `v2.0.0` 下线清理，旧形态兼容已移除。 |
| AD-4 | P5 不比较稳定 id（已知缺口、接受）：请求体不许带身份字段，Host 自取 id 只能排在 `plan()` 之后，认领会把 id 改写一次；写入前的「包声明名 = 本机目录名」仍挡住异名包。 |
| AD-5 | `claims`（`source:slug`）服务同 shelf 内改名，`claimsById`（`publisherId:slug`，不带 source）服务跨 source 认领；两表都沿用「同一键下恰好一条记录才发布」。 |
| AD-6 | `market/versions` / `market/icons` 的可选 `publisherId` 只喂 `pickRow` 第 1 档，是提示不是请求目标；非法值按「没有提示」处理。 |
| AD-7 | 不引入上游包内 `_meta.json` 的数值 `ownerId`（如 `820028`），公开 API 与安装清单都拿不到它，两套 id 空间不混写；它在 `_meta.json` 顶层原样保留、只读不动。 |
| AD-9 | `_meta.json` 只有 `schemaVersion: 2` 一层平铺：`writeMeta` 只写 `source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt` 与 `schemaVersion`，其余上游键原样保留；`slug`/`version` 重叠时以本机为准；包不自带 `_meta.json` 时继承目标目录现有键；v2.0.0 起 `_skc` 拍平与 `dropStaleOwnOwnerId` 窄规则全部下线。 |
| AD-10 | 元数据格式迁移与版本更新解耦的旧口径已在 `v2.0.0` 下线清理：启动迁移模块、旧 `_meta.json` 三态兼容、旧台账 `version: 1` 升级与 ISO 字符串解析全部移除，台账恒为 `version: 2`、`installedAt` 恒为 epoch 毫秒。只留 `publisherId` 空值由 `market/versions` 解析后经 `lib/market/backfill.js` 顺手补空值（只填空、不覆盖、失败不影响响应、幂等，见 `docs/contracts/market-routes.md` §3.7.1a）。 |
| AD-11 | 台账写入串行化（整段事务排进同一条 Promise 队列）、`writeAtomic` 临时名加进程内自增序号与随机尾巴、身份回写共用 `refusalOf` 守软链只读三层拦截；锁键统一按目录名 `local:<name>`；启动迁移的锁占用已随迁移一并移除。 |
| AD-12 | 前端 `askVersions` / `ensureVersions` / `iconBatch` 三处带 `publisherId`（缓存键公式不动）；`gitEnvironment()` 白名单透传代理与 CA 变量，不放行可改传输方向的 `GIT_SSH*` 等；批量与单条检查在飞拆分、共享按 identity 的在飞集合；`upstream.js` 连接超时以 `secureConnect` 为界（非 TLS 时 `connect` 兜底）。 |

## 附录 AE v1.3.0 阶段 2：双栏工作区、统一详情与原语复用

| # | 现行口径 |
| --- | --- |
| AE-1 | 已安装页签双栏 Master-Detail：`SidebarList`（已安装→本地→内置、搜索、折叠、34px 条目、拖拽宽度持久化 `dsh.skill-panel.sidebar-width` 228–320）+ 右详情屏（未选中 `WelcomePane` 两态）；默认不选首项；≤767 单列、选中隐藏侧栏 + sticky 返回栏（top 53）。 |
| AE-2 | 统一详情复用 primitives `/client` 的 `DetailDocument` / `detailDocumentState` / `useDetailDocumentLabels` / `FailureNotice` / `useRetryNotice`；右轨 260px 普通流不 sticky；≤740 由 ResizeObserver 切「概述 / 版本信息」页签；Hero 48 盒 + 22 标题 + 动作区 36 高。 |
| AE-3 | 旧单栏卡片与面包屑已退役；删除/卸载收进 36×36 `…` Menu（`MenuItemButton danger`）；删选中技能清空选中退欢迎态。 |
| AE-4 | 版本检查会话内 5 分钟 TTL（`VERSION_TTL_MS = 300000`，仅内存、不持久化），`ensureVersions` 由桌面侧栏自动触发点亮更新圆点，手动刷新与重新检查强制；同 identity 在飞 Promise 去重；失败在 TTL 内也视为答案。 |
| AE-5 | 产物体量门禁口径同 T-16，现行值只在 `test/contracts/bundle-contract.test.mjs` 写一次。 |
| AE-6 | 字典键与值的真源是 `locale/{zh,en}.json`，键数以 `check:i18n` 输出为准（zh/en 同步、零 CJK 硬编码）；`detail.*` 计数由 K115 交叉核对。 |

## 附录 AF v1.3.0 阶段 3：市场双视图与跨页签返回

> 本附录为阶段 3 的现行口径登记；具体刻度以 `docs/contracts/visual.md` 与 `docs/contracts/market.md` 为准。

| # | 现行口径 |
| --- | --- |
| AF-1 | 市场双视图：默认 `list`（0.4 Discover 行式刻度、右侧 z1 动作位），`grid` 保留 3 列网格；两视图共享纯函数、筛选/分页/详情/确认与 `MarketCard`/`InstallAction`，偏好独立键 `dsh.skill-panel.market-view`（仅 `'list'\|'grid'`，读写全 try/catch）。 |
| AF-2 | 市场工具栏顺序：来源菜单 → 搜索框 → 排序菜单 → 刷新图标按钮 → list/grid 切换；刷新由面板回调执行 `loadFirst(true)` + `loadInstalled()`，不新增 store action、不删 S-16 的裁决；切走再回不自动重取。 |
| AF-3 | 市场已安装 / 已是最新动作跨页签：可点 `ghost/sm` 切回已安装并打开同技能详情；原子 action `openDetailFromMarket(row)` 写 `tab/detailOrigin/detail/pluginDetail`，`detailOrigin` 非持久；返回市场保留 keyword/filters/items/pages/cursors/scrollTop。 |
| AF-4 | 市场详情原语化：概览走 primitives `DetailDocument` / `detailDocumentState` / `useDetailDocumentLabels`，外层 `MarkdownBoundary` 兜底；加载骨架、失败 `FailureNotice` + `useRetryNotice`。 |
| AF-5 | 体量门禁口径同 T-16，字典真源同 AE-6；现行值只在测试与门禁输出里维护。 |
| AF-6 | `docs/reference/host-plugin-page.md` 按 0.4 asar 整份重采，采集方式为 node 读 asar + 源码 CSS 声明值；宿主升级后整份重采，不在旧值上打补丁。 |
| AF-7 | 产物门禁与字典口径同 T-16 / AE-6；阶段 3 精修项（文案、图标 48 框全幅铺满、启用态 primary 判定、版本卡与弹窗宽度按用途区分）以 `visual.md`、`installed-detail.md`、`client.md`、`market.md` 为现行真源。 |
| AF-8 | 视觉精修项以 `styles.test.mjs` K136 与 `visual.md` / `visual-row.md` / `installed-detail.md` / `client.md` 为真源；产物门禁同 T-16。 |
| AF-9 | 运行时 store（`app/runtime.ts`）的会话内详情缓存与侧栏/详情滚动偏移：重复点击已读技能不回 loading、切对话回来原位恢复；「包含的技能」用宿主 Switch；现行类名与刻度以 `styles.test.mjs` 与视觉契约为真源。 |

## 验收

每条登记都必须能指出来源（现行代码与测试 / 宿主读数 / 用户或队长决策）；登记与实现不符时，先改实现或先改登记，不允许两边并存。已作废结论与历史过程交 `git log -S` 与 `CHANGELOG.md`。
