# 决策登记：偏离、更正与假设

> 类型：规范
> 读者：想知道「为什么不是另一种做法」的人；改判据或 UI 口径前先看这里
> 真源：git log（`git log -S`）+ 本表；PRD 原件在 commit `a8141eb`
> 更新触发：拍下新的偏离 / 更正 / 假设时追加，不改历史结论
> 规模上限：400

编号 附录 B 保持原值（原件见 `git show a8141eb:docs/system_design.md`）。

## 附录 B 决策登记：与 PRD 的偏离与更正

> PRD 已于 2026-11-09 移出仓库（过程产物），原件见 commit `a8141eb`；下表「PRD 原文」列保留原文以便追溯，判定仍然有效。

**B 组：有宿主证据的更正**（不是设计偏好，是「PRD 写错了控件/类名」）：

| # | PRD 原文 | 实际（逐字证据） | 处理 |
| --- | --- | --- | --- |
| B-1 | §3.3.1 状态文案 = `.status`，13px/20px | 页头状态文案在宿主是 `.updatesNote`：`color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px`；`.status` 只用于页内状态段（`partsEmpty` / `installChecking` / `unavailable`） | 采用 `.updatesNote` 的 12/18。**2026-11-12 U19 更正**：早期那句「按队长决策改计数（`共 N 个技能`）」作废——更新提示落地后，宿主同位只有一句更新提示、没有计数，故计数整句退场（`status.count`/`status.offSuffix` 一并删除），状态位与宿主 1:1 |
| B-2 | §3.3.1 刷新中「14px 旋转指示」 | 宿主是 `StateDot state="ongoing" size={13}` 放在按钮 `icon` 位；14px 是 `.toggleProgress` 的**开关**占位（`--bundle-progress-size:14px`） | 刷新用 `StateDot`；开关 pending 用 14px 占位 + `StateDot`。保留 PRD 的「≥400ms、重复点击忽略」行为 |
| B-3 | PRD §3.3.5 错误态文字 = `state-error-primary` | 宿主 `.failure{color:error}` 但内部 `<p>` 被 `.failure p` 覆盖成 `label-tertiary`；错误信号由 `StateDot state="error"` 承担，`role="alert"` | 照宿主：容器 error 色 + 文字 tertiary + 红色 StateDot。若用户要求文字也变红，改 1 处规则即可 |
| B-4 | PRD §3.3.4 行 hover/active 底色 | 宿主行是链接（`.cardLink:hover` / `:active` 有底色反馈）；我们的行在 2026-11-09 前**不可点击**（Q6 + 队长决策） | **已安装行 U1 起可点**（进本地详情页，见 `docs/contracts/installed-detail.md`）：补 hover / `:active` / `:focus-visible` 三处可点证据，开关仍是行内**唯一独立动作位**；宿主 `.cardLink:hover` 的色值已于 2026-11-15 采到：令牌 `--dsw-alias-interactive-bg-hover`（亮 `rgba(38, 49, 72, .06)` / 暗 `rgba(255, 255, 255, .08)`），我们用的就是同一个令牌；宿主 `:active` 另用 `--dsw-alias-interactive-bg-active`（亮 `.1` / 暗 `.14`）；我们 2026-11-15 按用户裁决跟改，按下也深一档（同见附录 Q-5） |
| B-5 | PRD §3.3.2 / PRD §3.3.5 把分段控件与开关当「规格」手写 | 两者都是 primitives 导出组件（`SegmentedTabs` / `Switch`），PRD 抄的正是它们的 CSS | **直接用组件**，不手写；`className` 只调容器（`skc_pageTabList`） |
| B-6 | §3.3.1 页签位置「`order:3`，`flex:100%`」 | 正确，但仅在「无 container query」时成立；`<600px` 时改 `flex:none; order:2`，`toolbar` 变 `order:3` | `docs/contracts/visual.md` A.8 已逐字包含 |
| B-7 | §3.4 软链技能写 realpath + 首次确认（Q4） | 队长 2026-11-08 决策：**软链只读，不给开关** | 全文按队长决策执行；Q4 关闭 |

**C 组：刻意偏离（已由 PRD/队长登记，实现必须照做）**：

| # | 偏离 | 依据 |
| --- | --- | --- |
| C-1 | 状态文案改计数，不写「所有插件均为最新版本」 | PRD §3.3.7 + 队长决策（首版无版本检查） |
| C-2 | 无「实验性插件」分区、无「更多 ›」 | PRD §3.3.7 |
| C-3 | `＋ 添加技能 ⌄` **P0 呈现但禁用**（PRD Q3 原建议 P0 不呈现） | 队长决策 3（视觉保留 1:1）；提示用包裹 `<span title>` 的原生 tooltip |
| C-4 | ~~技能市场页签只渲染占位文案~~ **（2026-11-09 由本轮改写，见附录 E）** | 队长决策 + PRD P0-13 |
| C-5 | ~~全行无点击，唯一交互是开关~~ **（已改写为「按页签划边界」：已安装行可点进详情、开关是行内唯一独立动作位；市场卡片的整卡点击层 + 唯一动作位（安装，U5 起收藏按钮已撤）；见附录 E、附录 J、附录 Q 与 `AGENTS.md` 硬约束 9）** | PRD Q6 / D2 |
| C-6 | 页脚新增「另有 N 个技能…」一行 | PRD P0-14 / PRD §3.3.7 |
| C-7 | 软链行右侧改静态标记（无开关） | 队长决策 2 |
| C-8 | 软链行不预留 22px（不预留进度环位） | 该行永不 pending，预留只会在视觉上多一条空白；行高仍 64px（标记 18px < 20px 开关） |

**D 组：QA 第 1 轮回归后的实现修正（2026-11-08，行为变化已登记）**：

| # | 现象 | 修正（落点） | 影响面 |
| --- | --- | --- | --- |
| KI-2 | 折叠块标量被读成 `>`：`description: >` + 缩进正文时，行描述只剩一个 `>`（真机 `clawhub-wpank--ui-design` 可见） | `lib/frontmatter.js` 的 `parseFrontmatter` 增加块标量读侧规则（见 §3.2.4「读侧契约」）。**写入器不动**：它只替换 `disable-model-invocation` 一行，与解析器解耦 | 仅影响读出的 `description`/`name`/`display-name` 值；写回字节与保真清单不变 |
| KI-3 | `SKILL.md` 本身是软链时写入被拒，但错误码是 `E_FILE_CHANGED`（`fstat` 口径取指纹、`lstat` 口径复核，软链下 inode 天然不同） | `lib/write-skill.js`：写前先 `lstat(file)`，软链直接 `409 E_SYMLINK_READONLY`；两次指纹复核统一 `lstat` 口径，不再混用 `fstat` | 错误码更准，fail-safe 行为不变（目标字节不变、软链不被替换） |
| KI-1 | `E_BAD_NAME`/`E_BAD_PATH` 在 §8.1 标「行内原因」，但 `locale/*.json` 里没有对应文案 → 用户看到中文夹英文 | `locale/{zh,en}.json` 补 `error.E_BAD_NAME`/`error.E_BAD_PATH` 两键，`src/client/model.js` 的 `ROW_ERRORS` 收录两码（P0 全集 = `locale/*.json` 里除 `meta` 外的扁平键，含这两条） | 仅文案；两个码正常不可达（name/path 都源自已校验的 payload），属兜底 |

**AB 组：上游对齐的口径分界——数据层跟站点、显示层跟产品（2026-11-21 用户裁决）**：

| # | 结论 | 依据 | 代价 / 边界 |
| --- | --- | --- | --- |
| AB-1 | **数据层以 `skillhub.cn` 站点为准**：读哪些键、走哪条数据通道，一律对齐站点的取值表达式（例：描述取中文槽位、概览按站点次序取——有短稿先 `/overview`，否则 `contentZhAvailable` 为真时带 `lang=zh`，再否则原文；署名取 `publisher?.name` 否则 `ownerName`） | 用户 2026-11-21 原话「我说的是数据上跟上游一致，而不是显示」；站点取值表达式的逐条证据在 `docs/contracts/market.md` §7.4（本节不复述） | 站点口径一变就跟着改（描述改中文优先、概览改读中文译本都是这条的直接结果）；**不得**以「我方链路更自洽」为由偏离数据层。与站点不同的数据层读法逐条登记在 §7.4「站点读法与本站的未对齐处」（那条只记**差异及其处置**：哪些有意不改、哪个后来按裁决接上了），两处互相引用、不重复描述 |
| AB-2 | **显示层自有**：画什么、画成什么样由产品决定，不受站点约束 | 同一句话的后半句——「与站点一致」只是数据要求 | 卡片 chip 取 `subCategories` 而非站点的 `category`、英文界面分类名取分类表的 `nameEn`（2026-11-27 用户裁决「英文界面分类名要显示英文」，见 `docs/contracts/market.md` §7.4 ⑤）、徽标（付费 / 需 API Key / 认证 / 安全）与评分呈现与否，都属显示层；**不得**以「与站点一致」为由改动显示层，也不因它与站点不同而判成缺陷 |
| AB-3 | 判据怎么用（两条反例） | ① 署名按 uploader：`find-skills`（`indiv-guipi` 下的那条）`ownerName` 是 `root`，卡片就显示 `root`——不好看，但它是数据层 ⇒ 保留，**不换成** `upstream_owner_login`；② 卡片 chip 与站点不同 ⇒ 属显示层，不改 | 判断落在哪一层只问一句「这个值是读上来的，还是画上去的」：读上来的服从站点，画上去的服从产品 |

## 附录 E 市场轮决策登记

> 2026-11-09 技能市场轮。每条都带来源（PRD 原文 / 宿主读数 / 队长裁决 / 设计结论），没有一条是「我觉得」。市场面的完整契约在 `docs/contracts/market.md`，路由与安装链路在 `docs/contracts/market-routes.md` §3.7。

| # | 原文 / 待定说法 | 实际（逐字证据） | 处理 |
| --- | --- | --- | --- |
| E-1 | PRD §7.2「卡面：`radius-xl`、`.5px` 描边（`border-l3`）、padding 14px」 | 宿主市场卡片 **没有边框**：`border-radius:var(--dsw-radius-xl); align-items:center; gap:14px; margin:0 -8px; padding:8px; display:flex; position:relative`；可点性由 hover 底色 `interactive-bg-hover` 与 `cardOpen::after{inset:0}` 铺满整卡提供，描边只出现在 `.icon` 上 | **不自造描边**：卡面照宿主（无边框 + `radius-xl` + hover 底色），描边只留在头像框（复用既有 `.skc_cardIcon`，其声明一字不改）。竖向排布与 `padding:14px` 属新刻度，登记在 `docs/contracts/market.md` 附录 F |
| E-2 | PRD §7.5「详情含概览」＋ 旧记忆「ClawHub 详情只给 summary、SkillHub 用 `overviewMd`」 | ClawHub `GET /api/v1/skills/<slug>?ownerHandle=` 的 `skill.description` 就是**整份 `SKILL.md` 原文**（实测 7068 / 39618 字节，均以 `---` 开头）；SkillHub 的 `overviewMd` 恒为 `''`（实测多个技能） | 两源的「概述」都从 `SKILL.md` 派生：`stripFrontmatter()` 取正文当概览、`parseFrontmatter()` 取声明 `name`。**两个既有纯函数直接复用**，不新写解析器；正文为空时回落 `summary` |
| E-3 | PRD §9.1「`<name>` = 包内 `SKILL.md` 的 `name`，必须符合 kebab-case」＋ 待拍板项「不合规时是否用 slug 顶替」 | 真实包确实会声明不合规的名字：`ivangdavila/design` 声明 `Design`（大写），SkillHub 的展示名是 `编程大神.Skill` | **硬失败**：`422 E_SKILL_NAME_INVALID`，`data.declaredName` 回显原文，**不改名、不用 slug 顶替**（判名文法 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 就是宿主加载器的 `SKILL_NAME`，声明 `Design` 的包装进去宿主也不会加载，所以这是对齐宿主而非保守）。安装顺序改为「先取 `SKILL.md` 再取其余」，这类失败只花 1 次文件请求；详情页在装前就用 `installTo` 给出「会装到哪」，名字不合规时显示不能安装的说明 |
| E-4 | 「市场刻度与适配器契约写进现有契约」 | `architecture.md` 已 393 行、`visual.md` 已 317 行；`类型：规范` 的 400 行上限由门禁钉死，改头注绕不过去 | **新开 `docs/contracts/market.md`**（`类型：规范`、上限 400）承载 §7 适配器与数据流 + 附录 F 视觉刻度 + 附录 G 文件清单；两份旧文件只加指针（`architecture.md` +4 行 → 397，守住 400）。`visual.md` 的 `A.10` 编号**弃用不占号**，市场刻度只在附录 F 维护，两处不重复。**2026-11-18 续**：同一手法再用一次——市场面的 9 个路由端点、安装链路与 §8.6 错误码从 `routes.md` 整体搬进 `docs/contracts/market-routes.md`（`类型：规范`、上限 400），编号 `§3.7` / `§8.6` 原样跟随、不重排；`routes.md` 只留本地面 7 个端点与一行指针，`K40` 的「`§3.7` / `§8.6` 全仓库恰好一处」因此仍成立 |

## 附录 H 首字母瓦片对齐 skillhub.cn

> 2026-11-09 用户第三轮反馈：「我看了 https://www.skillhub.cn/skills?sortBy=score 其没有图标的，也是用首字母图标，我想跟他对齐」。追问「哪些对齐、哪些不对齐」的回答是**「除了圆角外，其他都对齐」**。站点数据由 CDP 读计算样式实测，不是目测。

| # | 原口径 | 站点实测真值 | 处理 |
| --- | --- | --- | --- |
| F-1 | 12 组粉彩底 + 深色字，色相 30° 等分，字母对比度 4.95–6.62（`visual-row.md` A.5 原表） | 无图标条目只有 **6 组**：底色是该 accent 的 10%（天空那组 12%），字色是该 accent 的**实色**；滚动 25 屏没有出现第七组。天空组底色 `rgba(90,200,250,.12)` 与字色 `#32ADE6` 不是同一个值，照抄 | 色板换成这 6 组（`SKC_AVATAR_TONES` 12 → 6，形状 `{bg, ink}` 不变）。散列（FNV-1a）与首字规则本来就跟站点一致，不动 |
| F-2 | 字母 ≥4.5:1 对比度是一条硬判据（`styles.test.mjs` 与 `visual-row.md` A.5 都按它写） | 这 6 组的字母对底色只有约 **2–3:1**（橙/黄系最吃紧），站点就长这样 | **主动放弃 ≥4.5:1 判据**，改由「与站点逐值一致」当判据。这是本轮唯一一处我们明知降低可读性仍照抄的地方：用户拿站点当参照，对齐的价值高于这条自定阈值。已写进 `visual-row.md` A.5 与 A.9，避免后人再按 4.5:1 去「修正」 |
| F-3 | 瓦片 48×48、`radius-lg`（16px）、26px/500 首字母 | 瓦片 40×40、圆角 8px、字号 14px、字重 700、`font-family: Outfit, -apple-system, …` | 字号字重按 14/40 比例投到 48px 盒：**17px / 700**（16.8 舍入）。**圆角保持 16px、尺寸保持 48×48**——用户明确「除了圆角外，其他都对齐」，且 `.skc_cardIcon` 是「已安装」页签 11 行共用的容器，改尺寸会让行高回归。`Outfit` 字体不引入（不自造字体依赖），沿用系统字体栈 |

## 附录 I 已安装技能图标同步轮

> 2026-11-09 用户要求「已安装技能的图标与市场的图标同步」，参照 `dsh-skill-market` 的做法并回答「怎么确定这个技能是安装的」。三条登记：两条对齐参考项目，一条队长加严。

| # | 条目 | 实际（逐字证据） | 处理 |
| --- | --- | --- | --- |
| I-1 | **图标不落盘**——不写技能目录、不新增缓存文件、不读别人的存储 | 参考项目把「浏览过的市场条目」存成浏览器会话内 Map（`seen`），reload 即空，`skillFromInstalled` 给的 `iconUrl` 是空串；它从不写盘 | 只做会话内缓存：`market.icons`（`{[source:owner:slug]: url}`）+ `iconsTried`（负结果也记）。页面 reload / 新会话即清空，断网时全部回落字母瓦片。守住硬约束 10（不写别人的存储） |
| I-2 | **已安装页签主动解析一次**（参考项目**不做**这一步） | 参考项目只对「本会话浏览过的」条目显示图标，没浏览过的一律字母；队长加严要求「有台账身份、本会话没浏览过」的技能也取一次 | 图标循环上移到 `page.jsx`（面板打开期间恒挂载），`iconBatch` 同时产出两半候选：市场缺图的条目 + 已安装行里有身份却没问过的行。失败静默、每源 ≤12、总 ≤24，与路由限制同源 |
| I-4 | **已安装行的标题用上游标题**（`names[key]` → 本地 `metadata.displayName` → `row.name`），**kebab 名退到 tooltip** | 用户报告「已安装的技能，技能标题并不是 skillhub 的标题」：列表显示 `dev-expert-pro`，SkillHub 上叫「编程专家Pro.Skill」。用户认的是市场里的那个名字 | 标题走与图标同一条缓存链（`market/list` 的 `displayName` 种子 + `POST market/icons` 回来的 `names`），**会话内、不落盘**；`row.name` 仍是 tooltip（它是模型调用技能用的字符串，不能从界面上消失）。容器、字号、单行省略一律不动——只换文字内容 |
| I-3 | **手工 / 别的工具装的技能没有身份，因此没有图标** | `_meta.json` 里 `source` 是已知源 id 才认（那是本插件安装器写下的印记）。本机实测 `clawhub-wpank--ui-design` 顶层的 `ownerId` 是 ClawHub 内部 Convex id，当 `ownerHandle` 查详情 **404**；目录名里的 `clawhub-wpank--` 前缀又把工具名一起吞了，切出来的 handle 是垃圾 | `upstream === null` ⇒ 字母瓦片。**不从目录名反推**、不按名字 join 台账、不用 slug 猜 owner。README「已知限制」写明，用户可感知的后果是「这类技能永远显示首字母」 |

## 待明确 / 假设

### 待用户/队长拍板

| # | 事项 | 我采用的默认 | 影响面 |
| --- | --- | --- | --- |
| **Q-A** | 入口名（PRD Q1）——**已由用户 2026-11-17 拍板**，不再是待定项 | 已定：插件名 **`技能面板` / `Skill Panel`**（随 DSH 显示语言自适应），侧栏入口名保持 **`技能` / `Skills`** 不随插件名改 | 已定：只通过 `locale/*.json` 的 `meta.title`（插件名）与 `panel.label`（侧栏行标题）表达，两键各自独立取值，代码零改动 |
| **Q-B** | 「内置永远胜出」vs「rank 小者胜」在 `bundled(600)` 与 `user-dsh(400)` 同名时互斥（见 §3.2.2 冲突表的第 3 条） | 取 **rank 小者胜**（保 G1：面板显示的就是模型拿到的那条） | 若改为「内置永远胜出」，`mergeCatalog` 加一条覆盖规则，并接受「面板显示的不是模型拿到的那条」 |
| **Q-C** | `＋ 添加技能 ⌄` 的第二行（「让 Agent 创建技能」）在没有创造模式的部署里怎么呈现——**已落地，不再是待定项** | 菜单行用 `disabled` + 行内提示 `add.createWithAgentOff`（「当前部署没有创造模式」），不弹浮层、不用 tooltip；占位期的「未开放」提示已随功能撤除，`locale/*.json` 里已无该文案 | 若要求浮层样式，需改用 `Tooltip` + `aria-disabled` 的非禁用按钮，多 1 个组件 |
| **Q-D** | 侧栏行的位置（`PANEL_ORDER = 40`，排在已知行之后） | 40 | 改 1 个常量 |

### 假设（已按此推进，如不成立请纠正）

| # | 假设 | 验证方法 |
| --- | --- | --- |
| A1 | 本 profile（desktop）的 `ctx.skills` 在 Host 平面能看到 `dsh-skill-filesystem` 的 provider 条目（因为 `@deepseek-ai/dsh-base` 在 profile 层挂了它） | 调 `GET /api/dsh-skill-panel/health`，看 `registry.complete` 与 `counts`；若 builtin 恒为 0 而实际有 bundled 技能 → 假设不成立，退化为「只靠自扫描 + 硬编码无 builtin」（`lib/registry.js` 已把快照失败降级成空集） |
| A2 | `SkillSummary` 的字段就是 `{name, path?, description, whenToUse?, invocation, source, provider, resourceBase?}`（无 `rank`） | 读 `EX/dsh-skill/lib/index.js` 的 `toSummary`；已在 §1.4.1 引用 |
| A3 | `dsh.client.immediately` 只影响预取，不影响 apply 时机 | 真机：禁用网络节流首次打开 GUI，侧栏「技能」行是否首屏可见；`SHELL/index-BgUyXZcc.js` 的 `prefetchImmediateTier` 已证 |
| A4 | 行内 `Switch` 与页签 `SegmentedTabs` 的 props 名（`checked`/`onChange`、`items[].value/label/id/panelId`）在 `0.2.2-rc.1` 稳定 | 宿主自身调用点即契约（§1.5.3）；升级后按 `HIDDER/docs/reference/settings-ui.md` §9 的健康检查思路复核 |
| A5 | `--dsh-frame-top-clearance` 在 darwin 下为 48px 且始终存在 | `EX/dsh-client-ui-layout/lib/client.js` 内 `dsh-frame-top-clearance:48px`（`html` 级）；代码里仍带 `,0px` 兜底 |
| A6 | 扫描 `~/.dsh/skills` 时 `.system` 子目录必须跳过 | `EX/dsh-skill-filesystem/README.md`「The user DSH root skips its `.system` child」；本机当前无该目录（防御性跳过） |
| A7 | P1/P2 全部不做（搜索、状态筛选、来源 tooltip、同名遮蔽提示、项目级根） | PRD §3.2 P1/P2；设计里只留不冲突的钩子（`Row.rule`/`Row.confidence` 已在 payload 里，P1 加 tooltip 不需要改 Host） |
| A8 | 客户端不需要 `localStorage`（页签状态用模块级 store） | 满足 P0-3「离开页面再回来保持」；整页 reload 后回到「已安装」是宿主同款行为 |

## 附录 J 市场卡片重做轮（2026-11-09）

> 参考项目 `montersy123/dsh-skill-market` 的卡片结构（作者行 / 等宽三段 / 收藏按钮）。每条都带来源，市场面的完整契约在 `docs/contracts/market.md` §7，路由在 `docs/contracts/market-routes.md` §3.7。

| # | 待定说法 | 实际（逐字证据 / 算式） | 处理 |
| --- | --- | --- | --- |
| J-1 | 卡片的**来源标识**用什么 | 用户诉求是「skillhub 就显示 skillhub 的 icon」，因此保真是需求本身：单色自绘 path 只能做到六成神似（等于自造 logo）；运行时直连品牌 URL 会踩「浏览器半部零 URL」那条回归门禁 | **内联位图**：`src/client/market-marks.jsx` 里两段 `data:image/png;base64`（SkillHub 站点自带 32×32 favicon 1334 B、sha256 `b00f1749…25a0fc`；ClawHub 站点自带 logo 由 192×192 降采样到 32×32、2357 B、sha256 `64a32b4f…949600`），显示 16×16、零网络、零新路由、不新增依赖。**替换**原来那枚文字 Tag（同一位），`title` 保留来源名；注释里不写 URL |
| J-2 | 收藏存哪、键是什么 | 别人的存储（`~/.dsh/skills-manager/state.json`、`skill-market/*`、`.skills-lock.json`）对本面板只读（`AGENTS.md` 硬约束 10），书签只能落本插件自己的目录 | `$DSH_HOME/dsh-skill-panel/favorites.json`，键 = `marketId(source, owner, slug)`（与图标缓存 / 上游标题 / 安装台账同一个键）；`{version:1, favorites:[…]}` 最新在前；上限 500；写盘走 `store.js` 的 `writeAtomic`；进程内一条 Promise 链串行化；与现状一致的写入不落盘（幂等）。读侧只在 `market/bootstrap`（`favorites` + `favoritesOk`），**不新增 GET**；写侧一条 `POST market/favorite`（见 `docs/contracts/market-routes.md` §3.7.6）。**已被 2026-12-20 的 L-5 全链路退役取代**（本条保留为历史记录） |
| J-3 | 三段数字各是什么口径 | 参考项目的 `Stats` 是「下载 / 收藏 / 评分」三段；SkillHub 的 `stars` 是小整数（实测 37 / 99 / 158）、`score` 是 0–100000 的连续分（实测 `95757.41562195931`） | 下载 = `downloads`；收藏 = 上游 **`stars`**（不是你自己的书签，你自己的由按钮 `aria-pressed` 表达，两者不合并）；评分 = `4 + min(1, score/100000)` 量化到一位小数。`rating` **不进数据层**：它是客户端的显示投影，Host 只给原料 `score`（`normalize.js` 的「只映射、不解释」）。`score <= 0` 时评分段整段不出现——`4.0` 是缺值伪装成的分数 |
| J-4 | 三段与安装按钮能否同一行 | 安装按钮四态（安装 / 已安装 / 安装中… / 重试）宽度不同：段宽 =（内容宽 − 按钮宽 − gap）/ 3，`安装` 与 `已安装` 差一个汉字 ≈12.5px ⇒ 每段差 ≈4.2px，同屏两卡的「收藏」「评分」列各错开 4.2 / 8.4px；最窄卡（280−28=252px）塞进「安装中…」（≈78px）后三格只剩 ≈166px，每格 ≈55px 而中文 `1135万` 需 ≈39px 文本 + 16px 图标 | **三段独占一行**（`repeat(3, minmax(0,72px))` 左对齐）、安装按钮另起一行右对齐（`.skc_marketCardEnd` 既有声明一字不改）。代价是卡片高 ≈28px，换来四种情况下数字列零抖动 |
| J-5 | 缺段的格子：占位还是不占位 | 若缺段就让后面的段左移，一张缺「收藏」的卡会把「评分」挪到第二格，同屏立刻错位 | **槽位占位、内容不出现**：三格轨道恒在（同列的 x 坐标在任何两张卡上相同），空格里没有图标、没有数字、没有 `0`、没有破折号，读屏也读不到（`aria-hidden`）；三格全缺时整行不渲染（否则卡片中部剩三格空白） |
| J-6 | 作者行显示 `@owner/slug` 还是 publisher 中文名 | 用户原话的例子逐字是 `@indiv-integrator/dev-expert-pro`（= `@` + owner + `/` + slug），而这两个字段两源必填（路由白名单就要求），`author`（publisher 显示名）反而可能缺失 | **`@owner/slug`**（`authorTextOf` 三级回落：`owner/slug` → `owner` → `author`）；`market.metaAuthor` 文案 `@{author}` 一个字不改，插值换成 handle。代价：卡片不再出现 publisher 中文名，它仍在详情事实表的「作者」行 |

## 附录 K 市场工具栏间距（2026-11-09）

> 用户指着「技能市场」工具栏右侧那一组（搜索框右端 + `SkillHub ⌄` + `推荐 ⌄`）说「间距有些问题」。实测在隔离实例里做完再定，逐条结论见下表；刻度表在 `docs/contracts/market.md` 附录 F，`test/market-gates.test.mjs` 逐条守着这几个值。

| # | 待定说法 | 实际（逐字证据 / 算式） | 处理 |
| --- | --- | --- | --- |
| K-1 | 搜索框与两个菜单之间留多少 | 附录 F 逐字抄了宿主的 `.marketButton{margin-left:-8px}`，而工具栏 `gap:8px`：负边距把第一段吃成 **0**，第二段 8，右端 0（`推荐` 贴内容右边界）。实测（1320×940、内容宽 944）：搜索框右沿 1120.1 = 来源菜单左沿 1120.1；有词时清空按钮右沿也是 1120.1——× 直接贴住菜单。宿主这么做是因为它自己的按钮内边距更小，抄到位后在本面板里读起来像「搜索框里长出了两个菜单」 | **去掉 `margin-left:-8px`**（用户 2026-11-09 拍板）：盒子间距变成 8 / 8 / 0，右端仍贴内容右边界；清空按钮与来源菜单之间回到 8px。代价：相对宿主整体 +8px，附录 F 已标成偏离。**后由 K-4 修正**：两个菜单之间那一段仍需抵消一次 |
| K-2 | 两个同级菜单要不要同字重 | 只有来源菜单带了 `skc_marketSelect`，排序菜单没带：实测 `SkillHub` 是 500、`推荐` 是 400（同为 12px），同排两个同级控件看着不是一套。这是「只抄了半套」的实现漏，不是设计选择 | **两个菜单同带 `skc_marketSelect`**：字重统一 500、`max-width:240px` 统一生效；`text-overflow:ellipsis` 的标签类本来就两边都有 |
| K-3 | 搜索框有词时的清空按钮 | `Input` 的 `type="search"` 没被 `appearance` 收口，Blink 会在输入框内自己画一枚取消按钮，与面板自绘的清空按钮并排出现（实测：框内一枚原生 ×、框外 8px 又一枚自绘 ×） | **只留自绘那个**（它带 `aria-label` / `title`，可本地化、可被读屏念到）：`.skc_marketSearch input::-webkit-search-cancel-button` 关掉原生按钮。宿主市场页没有对应规则，这条算本面板自己的收口 |
| K-4 | 两个菜单之间的空隙要不要也等于搜索框那一段 | 用户 2026-11-10 复评：两个菜单中间看着是「所有来源」与搜索框之间那段的 **2 倍**。实测（1320×940、内容宽 944）：搜索框边框→来源菜单左沿 **8**、来源菜单左沿→「所有来源」**10**；来源菜单右沿→「默认排序」**18**。原因是 ghost 按钮不画盒子：第二段实际是 `gap 8 + 排序菜单自己的 10px 内边距`，而第一段贴着搜索框的边框读。盒子等距（8 / 8）不等于看着等距 | **只让排序菜单抵消一次 gap**：`.skc_marketSelectTrailing{margin-left:-8px}`，两段读成 8 / 10，盒子相邻而不重叠（接缝命中测试：右沿 −1px 命中来源菜单、+1px 命中排序菜单），搜索框那一段仍是 8px 不动。不选宿主的「两个菜单都 −8」——那会把搜索框与来源菜单也贴成 0，正是 K-1 否掉的那一版 |

## 附录 L 市场卡片重排（U5，2026-11-09）

> 用户看完 U2 真机截图说「和我想的不一样」，给了一张 646×360 的草图；用户原话「具体的间距等情况应该是你来定的，这个只是我画的一个草图」。逐行结构见 `docs/contracts/client.md` §3.9.2 的组件树与 `docs/contracts/market.md` 附录 F 的卡片刻度行。

| # | 待定说法 | 实际（证据 / 算式） | 处理 |
| --- | --- | --- | --- |
| L-1 | 安装按钮放哪 | 草图画在头部右侧；U2 把它放在底行右下（新刻度 ③ 的来源） | **头部右侧**：`.skc_marketCardEnd` 整块搬进 `.skc_marketHead`，**类名与 `z-index:1` 都不动**（改名要动 7 处，且会丢掉「浮在点击层之上」的唯一 grep 锚点），只删 `align-self:flex-end`。头部 `align-items:center`（与已安装行同配方）+ `nowrap`（flex 默认）：安装四态 ≈52/64/78/52px，变宽只让标题收缩成省略号。标题行 `align-self:flex-start` + `max-width:100%` + **`flex-wrap:nowrap`**、标题 `flex:0 1 auto` + `min-width:0`：品牌图**紧跟标题**（只隔 8px gap），长标题自己省略——`flex:1` 会把品牌图推到文本块最右端，与草图不符。`wrap` 同样不行：换行容器先按 flex base size 分行，收缩只在行内生效，超长标题会先把品牌图挤到**第二行**（实测 `skillhub:tencent-adm:tencent-docs` 与 `skillhub:beatra-ai:beatra` 两张卡：标题行高 20px → 44px、标题占满 162px），改 `nowrap` 后长标题在行内省略、品牌图留在第一行 |
| L-2 | 三段顺序 | 草图 `★ 5.0 · ↓ 1135万 · 🔖 101` | `MARKET_STAT_SLOTS` 与 `statSegments` 字面量都改成 `rating·downloads·saves`；**槽位仍恒三格**，所以对齐（x 逐格相等）与「缺段留空」都不受影响；ClawHub 只有下载 ⇒ 渲染成「空 / 下载 / 空」 |
| L-3 | 标签从哪来、要不要转小写 | SkillHub `subCategories: [{key, name}]`（`dev-god` = 代码生成 / Bug 修复 / 后端开发，实测正好三枚）；ClawHub `topics: string[]`（`buzzmark` = social-media / content-scheduling / linkedin / instagram / mcp，混着 `Marketing`、`Email`）。**ClawHub 的 `tags` 是 `{latest: version}`，不是标签** | SkillHub 取 `.name` 且**保留大小写**；ClawHub 取前 3 并**转小写**（同源内 kebab 与 Title Case 混排，统一才像一套；不做 title-case，否则 `mcp`→`Mcp`）。≤3 条、单条 ≤24 字符、同值去重、缺 = `[]` |
| L-4 | 空标签行的卡片高度 | 同屏不混源；SkillHub 少数条目 `subCategories` 为空 | **空数组整行不渲染**：占位会让「有标签」与「没标签」无法区分，且是谎报；差的一行由 grid 的 `stretch` 补成底部空白，验收① 管的是 x 不是 y |
| L-5 | 卡片上的收藏开关 | 用户决定：「本版不要收藏开关，只显示上游收藏数」 | 拆**客户端写侧**（卡片按钮 / `marketFavoriteToggle·Ok·Fail` / `api.marketFavorite` / toast 的 `favorite-failed` / 4 个 `market.favorite*` 键 / `BookmarkMark`）；**后端一条不删**（store / 路由 / `bootstrap` 两键 / 两个 `error.E_FAVORITE_*` 文案），**读侧 `favorites` + `marketFavoritesLoaded` 也留**（将来要接回 UI 时零 Host 改动）。K80 退役、号不复用。**2026-12-20 正式全链路退役（阶段 A）**：剩余后端一并删除——收藏存储模块（原 lib/market/favorites.js）、`POST market/favorite`、`bootstrap` 的 `favorites` / `favoritesOk` 两键、两个 `error.E_FAVORITE_*` 码与文案、`marketFavoritesLoaded` 与 `favorites` / `favoritesOk` 状态字段；K75 / K76 / K77 / K85 退役、号不复用，负向门禁由 K181 接管 |

## 附录 N ClawHub 数据源改走 SkillHub 镜像（2026-11-09）

> 用户原话：「ClawHub 的数据来源，你看 skillhub.cn/skills?sortBy=score&source=clawhub 这个网站就有下载量等情况」。字段口径见 `docs/contracts/market.md` §7 与 `docs/contracts/market-routes.md` §3.7；用例见 `docs/contracts/acceptance-cases.md` 的 K86–K88。

| # | 待定说法 | 实际（实测证据） | 处理 |
| --- | --- | --- | --- |
| N-1 | ClawHub 的数字从哪来 | 镜像 `api/skills?source=clawhub` 每条带 `downloads` / `stars` / `score`；`clawhub.ai` 列表三样都没有 | **list / search 走镜像**，`detail` / `plan` / `fetchFile` 仍走 `clawhub.ai`（混合适配器，按方法切） |
| N-2 | 两套下载量口径取哪个 | `agent-browser` 镜像 1,258,479 vs `clawhub.ai` 详情 4,347（≈290 倍） | 取**镜像**（用户参照的是 skillhub.cn），并在 `detail()` 里用一次镜像**列表**查询（`keyword=<slug>`，按 `slug` + `upstream_owner_login` 双匹配）覆盖五个字段，保证**卡片与详情同数**；零命中或失败退回 `clawhub.ai` 的数、不抛。**不按 `namespace` 查镜像 detail**：认领过的 namespace 没有 `clawhub_` 前缀（实测 `find-skills` → `indiv-guipi`），猜前缀会漏 5% |
| ~~N-3~~ | 安装能不能走镜像 | 曾经「不能」：`buzzmark` 当时查到 0 个清单文件 | **推翻（U7）**：那批 0 文件是查了镜像里不存在的 slug（80/80 抽样 manifest 完整且含 `SKILL.md`）⇒ 现在**只走镜像**；12 文件差的是元数据（见 ~~N-9~~），不影响运行 |
| N-4 | identity 用什么 | 镜像给 `upstream_owner_login`（100/100 有值）与 `namespace.handle`（`clawhub_<owner>`，95/100 带前缀） | 用 `upstream_owner_login`（原生 handle，`clawhub.ai` 的 `ownerHandle=` 认它，已安装行与图标缓存键零迁移）；缺则剥前缀，剥不出就丢条目 |
| ~~N-5~~ | `caps.categories` 翻不翻 | 当时分类表与 13 个计数写死取自 SkillHub 本体 | **推翻（U8）**：`caps.categories` 翻成 `true`，计数按 scope 各算各的、缓存 key 用 `sourceParam`（附录 O-3） |
| ~~N-6~~ | 图标管道全留还是删两条代理 | 曾经「全留」 | **部分推翻（U7）**：`market/lucide` 与 `market/clawhub-icon` 的**唯一**上游是 `clawhub.ai` 的两种图标形态，随它一起退场；`icons()` 与 `market/icons` **留下**（服务已安装行，见 N-11） |
| ~~N-7~~ | 卡片的版本号还在不在 | 镜像给的是真 semver 但**会滞后**（实测 `self-improving-agent` 3.0.24 vs 上游 4.0.5） | **被 N-10 覆盖**：U7 之后不再有「卡片旧、包装新」的分裂，三处都取镜像 |
| N-8 | 双匹配的样本 owner 是谁 | 设计期记的三个样本 owner 里 `cad-viewer` 记为 `pskoett`；实测镜像与 `clawhub.ai` 都说是 **`sanshuili334-code`**（`self-improving-agent` 才是 `pskoett`） | 双匹配按**镜像行的 `upstream_owner_login`** 比，而不是按设计稿里的样本值——卡片与详情的 owner 本来就同源，永远自洽；`keyword=cad-viewer` / `find-skills` / `self-improving-agent` 三次实测均命中，且 `clawhub.ai` 认这个 handle |
| ~~N-9~~ | 镜像与包的完整度差多少 | `agent-browser`：镜像 `/files` 2 个、旧 zip 3 个（多 `skill-card.md`，元数据）；`self-improving-agent` 两边都是 17 | **不再是取舍（U7）**：zip 整条退役，装的就是镜像那 2 个；`skill-card.md` 不参与运行 |
| **N-10** | 版本口径 | 卡片 / 详情 / 安装三处**都取镜像版本**。镜像可能滞后上游真最新（实测 `self-improving-agent` 镜像 3.0.24 / 上游 4.0.5） | 取舍：**一致性优先于新鲜度**——用户要「全部交由镜像」，三处同数比「卡片旧、包装新」可解释。要装官方最新版只能去 ClawHub 官网（`CHANGELOG` 已写明） |
| **N-11** | 两条图片代理为什么删 | 它们的唯一上游是 `clawhub.ai`（`lucide:<Name>` 与 `/api/v1/skill-icons/<hash>` 两种形态）。镜像给的是 cloudcache 的绝对 `https`，`<img>` 直连可画（U6 真机 24/24 有图已证），不需要本机转发；`_meta.json` 也不存图标地址，**没有旧缓存要照顾** | 删两条路由（13 → 11）与 `upstream.js` 的 8 个常量、2 个工厂、`normalize.js` 的 3 个 URL 函数；`icons()` 与 `market/icons` 留下服务已安装行 |

## 附录 O 筛选向 skillhub.cn 靠拢（2026-11-10）

> 用户原话：「ClawHub 顶部的类别是不是应该有，另外，你看下镜像站的 skillhub 和 clawhub 及其所有来源，是怎么排的（比如所有来源），我想完全向它靠拢」。逐值对照见下表；用例见 `docs/contracts/acceptance-cases.md` 的 K98 与 `docs/contracts/market.md` §7。

| # | 事项 | 站点做法（bundle 抠出 / 实测） | 我们的处置 |
| --- | --- | --- | --- |
| O-1 | 「所有来源」怎么表达 | `source` 为空就不传（`"all" !== e.source` 才 `set`） | **`all` 是新默认 scope**，上游不传 `source` ⇒ 224,219 条（含 ClawHub） |
| O-2 | SkillHub 这一档是什么 | `source=community`，160,838 条，**本身含 `enterprise`** | 我们的 `skillhub` scope 传 `community`；`enterprise` 行折叠成 `skillhub` 身份（不进键） |
| O-3 | 分类是否与来源正交 | 是，ClawHub 也有分类 | 三个 scope 都渲染 chips，**计数按 scope 各算**（同一分类三档数字不同：23,193 / 10,145 / 13,048） |
| O-4 | 排序几项 | 默认 `score`，另有 `updated_at` / `downloads` / `stars` | 四项全上；**只改文案值、不改键名**（`recommended` 显示成「默认排序」，新增 `stars`=「收藏量」），`sort` 的机器值不漂 |
| O-5 | 旧游标怎么办 | 站点每次改筛选都重新拉第一页 | 契约写死「任何筛选变化必清 `cursor`」；**游标形状仍是 `{page}`**，不加筛选签名（客户端已经清，加签名只盖 bug 不修 bug）。~~「必清 `items`」~~ **（2026-11-10 由 M10 改写：筛选变更保留 `items` 直出，见附录 P）** |
| O-6 | 「不限 API Key」过滤 | 站点有 | **本轮不做**（用户明确排除），也不预留占位 UI |

## 附录 P 重取期间旧列表直出（U13 / M10，2026-11-10）

> 用户原话：「只要是刷新都会，右上角刷新，切换页签，搜索都会」（U13）；「可以落实，我发现确实还有这个问题」（M10，指切来源/排序）。判据与用例见 `docs/contracts/acceptance-cases.md` 的 K101–K108（U13 四条 / M10 四条）与 `test/market-view.test.mjs`、`test/state.test.mjs` 的对应用例；表里每组数字都是隔离实例上逐帧（页内 `requestAnimationFrame`）实测的。

| # | 事项 | 原先做法与实测 | 现在的处置 |
| --- | --- | --- | --- |
| P-1 | 重取第一页时列表怎么处理 | `marketReload`（已删，见 S-16）与 `marketSetFilter` 都 `items: []`：整页换成 6 张卡骨架，文档高度 2020 → 940（−1080 px）、`scrollTop` 被浏览器夹回 0、卡片全部重挂所以头像退回字母；搜索保留 `items` 但共用 `page.status === 'loading'`，尾部多插 3 张占位卡（+206 px） | **一律保留 `items`**（刷新 / 搜索 / 筛选），`clearedPaging` 按「有 items 就 `ready`」给 `listStatus`；重量级判据换成 `pages > 0`——只有「追加下一页」才画尾部占位卡与「正在加载更多」。答案落地时整表替换（首屏重取不带 `existing`），所以旧卡不会串进新查询 |
| P-2 | 换 scope 时 chips 怎么进骨架 | `categoriesLoading` 一到就**再加**一行 chips 骨架（真行还在），一次换来源网格下移 42 px | 有 chips 行时**不叠骨架**：旧计数留在原位、新数字到达就地替换；只有还没有 chips 行（首屏）才画骨架。`categoriesLoading` 与 `bootstrap?source=` 的 token 守卫都不动 |
| P-3 | 关闭菜单会不会动滚动位置 | 宿主的 `Menu` 关闭时把焦点还给锚点，锚点在吸顶栏里、布局位置在容器顶部，浏览器为露出它把 `.skc_pageBody` 滚到 0（实测 300 → 0，**选同一个值也发生**，关闭后约 12 ms，且没有 JS 写 `scrollTop`）。这一跳与数据无关，U8 起就在 | `.skc_marketFilters` 在打开菜单时记下偏移，关闭后 150 ms 内监听容器的 `scroll` 事件：只要被拉到 0 就写回原偏移（只认「到 0」这一种，避免和浏览器的滚动锚定打架）。宿主没有关闭焦点的开关（`Menu` 的 props 里只有 `autoFocus`，`focusWithoutRing` 的 `preventScroll` 不外传），所以这是**对宿主行为的补偿**，不是样式改动。与 P-5 的先后：选中的值**变了**就解除补偿（`menuTop` 置 0），落点全交给 P-5；只有「选了同一个值」才用补偿（真机 4 例：同值 300 → 300，异值 → 0） |
| P-4 | 为什么不再「收窄骨架高度」 | 骨架 6 张（2 行）、真实列表 12/24 张（4/8 行），高度随内容变；要「高度不变」得在骨架期量旧高度再撑住，多一份状态与一套失效点 | 不选。保留旧列表的收益相同、代价更小；「陈旧但稳定」的窗口就是一次请求 |
| P-5 | 筛选后落在什么位置 | 改前靠「列表消失 → 骨架变矮 → 浏览器夹取」，落点由内容长度决定：实测切分类/排序落在 **0**、换来源那次落在 **228**（短页预取补页），同一条交互两种落点 | **自己决定落点：paint 之前瞬时写 0。** 面板用 `useLayoutEffect`，依赖只有四个查询输入 `source`/`category`/`sort`/`keyword` 拼成的键，键变了就把 `.skc_pageBody` 的 `scrollTop` 写 0（不做平滑、不 `scrollTo`、不等夹取）：跳变是那一帧的初始状态，不是动画。键没变（翻页、加载态、详情往返、刷新）一律不碰 —— 刷新的「保住你原来的位置」是 U13 的既定语义，与这条不冲突。参考实现 [dsh-market](https://github.com/dsh-market/dsh-market) 的市场页组件 `MarketSection.tsx` 正是这么做的（筛选键驱动的 `useLayoutEffect` 里 `el.scrollTop = 0`，注释写明 instant 不用 pagination 的 smooth，让跳变发生在 paint 之前），我们的容器没有宿主那种 sticky floor，所以目标就是 0 而不是「记住的 floor」 |

## 附录 Q 已安装详情页的设计参照（U1，2026-11-10；同日二核改写）

> 结论先行：宿主**确有**「插件详情页」，本轮已按它的**结构与顺序**重排已安装详情的头部。先前那条「本机宿主没有这一页」是**错的**，错因是采集方法而不是宿主：`grep` 对 asar 里的中文静默漏检。该结论作废，采集口径同步改成「只用 node 读 asar」。

| # | 事实 | 依据 / 处理 |
| --- | --- | --- |
| Q-1 | 宿主有插件详情页 | `app.asar` 内 `dsh/node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/client.js`（node 读 asar 实测 438 450 B，含 zh/en/ja locale 表）的详情页键：`crumbRoot:"插件"`、`backToList:"返回插件"`、`openDetail:"查看 {name}"`、`uninstall:"卸载"`、`uninstallLabel:"卸载 {name}"`、`versionTag:"v{version}"`、`sourceTitle:"来源信息"`、`sourceSpec:"代码来源"`、`sourceVersion:"当前版本"`、`sourceBuiltIn:"内置"`；渲染侧顺序是「头行（图标 + 卸载按钮(`outline/sm`, `IconTrashOutlineRegular` 13) + 开关）→ `titleRow`(`h3` + `versionTag`) → 描述 → 正文/说明 → 来源信息」 |
| Q-2 | 上一轮判「没有」是**采集方法**错，不是宿主没有 | 同一份 213 MB asar：`grep -ac "卸载"` → **0**（假阴性）、`grep -ac "uninstall"` → 111（ASCII 正常）、node 逐字节读同一包时「卸载」「插件」各命中上百次。⇒ **对 asar 不能只用 grep 搜中文**；采集一律 node 读 asar（`u32@4 = headerSize`、`u32@12 = jsonLen`、JSON 从 byte 16 起、内容区 = `8 + headerSize`，按 offset 切片）。同一条规矩适用于以后任何「0 命中」的结论 |
| Q-3 | 本轮按宿主重排头部 | 面包屑「技能」（对 `crumbRoot`，不是 `backToList`）→ 图标行右侧「卸载（`disabled` 占位，无 onClick）+ 开关」→ 名称 + 版本（`v{version}`）+ 作者（`@owner/slug`，仅 `upstream` 非空）+ 描述；来源信息移到页尾。真实卸载仍是看板 M6（C-3「可见的不可点」先例） |
| Q-4 | 余项：**px 未逐值采集** | 宿主详情页的类名是构建哈希、样式在另一份产物里，本轮只对齐结构与顺序（用户也只要「先这样」）；详情页的确切 px/色值与 `.cardLink:hover` 一样标「待真机取色」（`docs/contracts/visual-row.md` A.5）；**其中 hover 的色值已由 Q-5 收口，现在只剩 px**。下次若采到样式，按 `docs/reference/host-plugin-page.md` 头注「整份重采」，不在旧的 §7 上补值 |
| Q-5 | Q-4 的两项余项于 2026-11-15 **落实**（宿主 `0.2.2-rc.3`），按 Q-4 说的整份重采而非补值 | ①rc.3 的 asar 带 CSS 模块源码，详情页刻度不再只能靠真机：声明值与二次采集的真机值并列在 `docs/reference/host-plugin-page.md` §7；②行底色是**令牌**不是字面量——hover = `--dsw-alias-interactive-bg-hover`（亮 `rgba(38, 49, 72, .06)` = `#2631480f`、暗 `rgba(255, 255, 255, .08)` = `#ffffff14`），active = `--dsw-alias-interactive-bg-active`（亮 `.1` = `#2631481a`、暗 `.14` = `#ffffff24`），**两者是不同令牌**。结论：hover 我们一直绑的就是宿主那个令牌（`docs/contracts/visual-row.md` A.5）；`:active` 改前绑 hover 令牌是**已知偏离**——按下比宿主浅一档，改法只是在 A.5 把那一行的令牌名换掉——**用户 2026-11-15 裁决跟改，已执行**：`src/client/styles.js` 的 `.skc_card:active` 改成 `--dsw-alias-interactive-bg-active`，产物随之 177491 → 177492 B，`docs/contracts/visual-row.md` A.5 的注与 CSS 块同轮同步。令牌可用性实测（2026-11-15）：该令牌自 `0.1.5-rc.3` 起就有、`0.2.0-rc.2` / `0.2.1-rc.1` / `0.2.2-rc.1` 与 rc.3 四版值一致，且宿主与 client-ui 包版本锁步，故 `engines.dsh: ">=0.2.1"` 已覆盖，不抬下限、不加 `var()` fallback |

## 附录 R 更新检测对齐宿主（U19，2026-11-12）

> 用户原话：「将更新检测也对齐宿主的机制，并补充更新功能」；二选一确认：检测＝**完整对齐宿主**（自动检测 + 页头提示 + 候选判据 + 详情页头「更新」按钮），动作＝**覆盖安装 + 失败回滚**（保留下载前的启用状态、失败保留原版本）。宿主机制采集自 `app.asar` 内 `dsh-client-ui-plugin-manager` 的 `client.js`（0.2.2-rc.1），映射表即本附录的 R-1–R-4；用例见 `docs/contracts/acceptance-cases.md` 附录 D.7 的 K116–K125。

| # | 事项 | 依据 / 处理 |
| --- | --- | --- |
| R-1 | 版本区块的「发布于 `{date}`」是**唯一**允许上屏的时间（「上次检查于 `{time}`」是同一轮新增的第二处，来自 `check.at`） | 它与 `docs/contracts/market-data.md` §3.8.1 不变式 3「卡片与详情不显示任何时间：`updatedAt` 只影响顺序」**不冲突**：那是**另一个字段**（市场条目的 `updatedAt`，只用于排序），而这里显示的是 `versions[].createdAt`（版本自身的发布时刻，上游给的真实事实），且只在**已安装详情的展开列表**里出现。不登记这句，下一个人会拿「不显示任何时间」来删它。口径：绝对日期 `YYYY-MM-DD`，不用相对时间（「3 天前」会随时间漂） |
| R-2 | 候选版本 = **`versions[0]`**，判据沿用「只比相等、不排序」 | 宿主取「第一个可安装（声明 bundle 且不与宿主版本冲突）∧ 非弃用 ∧ 非预发布」的版本，那四个字段在技能包里**都不存在**（我们的账只有 `_meta.json` 平铺的 `source/publisherId/ownerHandle/slug/version/name/installedAt`，上游 `versions` 每条只有 `version/versionId/changelog/createdAt/securityReports`）。所以取「第一条」——候选判据（两个版本逐字相等即一致）与上屏文案「可更新到 {candidate}」的唯一真源在 `docs/contracts/installed-detail.md`（版本区块五态与展开列表那一节）。**代价如实登记**：若上游把预发布或降级版本排在首位，我们会显示「可更新到 x」并允许装——那是**上游的排序**，不是我们的判断；客户端不做任何版本排序或大小比较（预发布、日期式版本号都会骗人，`checkVersion` 的旧注释同理）。补正路径只有一条：上游给字段后改这一处判据 |
| R-3 | 宿主的**四个分支整条删除**：`新版本需要更新 DSH` / `没有可直接安装的新版本` / `预发布`·`已弃用`·`需要 {peers}` 标签 / `安装源 {registry}` 一行 | ①「需要更新 DSH」要有 peer 依赖与宿主版本约束字段——技能包没有，写进代码就是永远绿的假覆盖率；②「没有可直接安装的新版本」要有 `bundle` 声明——技能能不能装由安装期的包闸判（`E_PACKAGE_INVALID`），检测期无条件可装；③ 预发布/弃用/peer 三个字段都没有，且**不拿版本号字符串猜预发布**（猜错就把可装的新版说成不可装）；④ 两个 `source` 都打同一个镜像 `api.skillhub.cn`，来源已在「来源信息 → 代码来源」显示，再列一行是同一句话说两遍。四项都是「插件包对一个宿主能不能装」的问题，技能包没有宿主要求、只有一个镜像、上游也不标预发布与弃用 |
| R-4 | 覆盖安装承接看板 **M2**，M2 原「先移出再装」的两段式被否 | 那个中间窗口会留下「已移出、未装成」的坏态；`rename` 的两次原子交换（旧目录 → `.skc-backup-*`、暂存 → 目标）没有这个窗口，失败路径见 `docs/contracts/market-install.md` §7.11。M6（卸载与版本回退）仍不做 |

## 附录 S 添加技能与卸载技能（U20，2026-11-12）

> 用户原话：「完善功能，删除技能以及添加技能的功能，与宿主对齐」。宿主的「添加插件」与「卸载」两条流程逐行采集自 `app.asar` 内 `dsh-client-ui-plugin-manager` 的 `client.js`（0.2.2-rc.1）与其 `PluginManagerPage.tsx` 渲染侧，坐标见 `git show a8141eb:docs/PRD.md` 附录 A，宿主侧读数见 `docs/reference/host-plugin-page.md` §8；用例见 `docs/contracts/acceptance-cases.md` 附录 D.8 的 K126–K136。**附录 Q-3 那句「真实卸载仍是看板 M6」由本轮作废**：M6 的「卸载」部分已被 U20 吃掉，剩下的「版本回退」仍留在板上。

| # | 事项 | 依据 / 处理 |
| --- | --- | --- |
| S-1 | **添加合并为一段式**（宿主是 `inspect` → `install` 两段） | 宿主两段式是为了 npm 包名 / Git 地址的**慢解析**与「安装源选择」：一段只做形状判定，一段真下载。我们只吃**本机目录路径**，校验是 `lstat` + 读一个文件的量级，没有可独立推进的慢阶段；照抄两段式要多一条路由、多一个中间态（`installChecking`「正在检查…」）与一屏没有内容的过渡态。所以添加入参只有 `{path}`，一次请求跑完「校验 + 复制 + 落位 + 回读 + 台账」，弹窗只有 `idle → busy → done`。少掉的能力是「先探再装」的二次确认，代价由「失败不落任何字节」的不变式兜住（§3.3.4） |
| S-2 | ~~**用户可见文案用「删除」而不是「卸载」**（宿主是 `uninstall`，pnpm 语义）~~ **2026-11-12 作废，改为同词「卸载」，见 S-14** | 技能是磁盘上的一个目录，删了就没了；宿主的「卸载」说得通是因为它的包由 pnpm 管理、可重装。**键不动、只改值**：`detail.uninstall` 的值改「删除」/`Delete`，确认弹窗新开的 `delete.*` 三个键也用「删除」。一句话能改回（四个值），键与代码零改动 |
| S-3 | **接受 `~` / `~/…` 前缀**（宿主只收绝对路径，`install-spec.js` 的路径分支直接拒相对与 `~`） | 宿主是给 `pnpm` 传 spec，必须是绝对路径；我们展开 `~` 后自己复制，家目录从哪里来无所谓。**这是有意放宽**：用户从终端 `cp -r` 到 `~/.dsh/skills/` 时习惯写 `~/…`，拒掉它只是让人多打几个字。风险面为零（展开后仍要过「绝对路径 + 无 NUL + ≤1024」三关，且落点由 Host 自己决定）。`error.E_BAD_PATH` 的文案同步写清「以 / 或 ~ 开头」 |
| S-4 | **不加「本会话正在使用」守卫**（宿主的 `stop-profile` 与 `bundle-in-use` 两层不搬） | 那两层守的是**插件包被宿主 loader 持有**（`require` 已加载、HMR 关不掉）：删掉文件后进程仍在跑旧的代码，必须拒。技能的加载是**快照式**的（`dsh-skill-filesystem` 以 `watch: true` 热刷新），删目录只是下一次 `list` 少一行，不存在「文件没了但代码还在跑」的坏态。所以 D0–D9 里没有这一层；**代价如实登记**：删掉一个正在被当前会话使用的技能后，当前会话里模型是否仍能调用它**没有自动化断言**，作为真机观察项写在 `docs/contracts/acceptance.md` 的「真机才能验证的项」第 9 条——观察到「面板没了但仍可调用」时再补一层拒删码 |
| S-5 | **卸载成功不发 toast**（照抄宿主：`applied()` 的 `'applied'` 分支直接 `return`） | 宿主的表达是「那一行从列表消失 + 详情自动退回卡片区」，我们同构：`closeDetail()` + 一次 `load('refresh')` + `marketInstalledStale()`，**notice 不新增第四种 kind**（仍是 `refresh-failed` / `install-ok` / `update-ok`）。添加成功反而**复用** `install-ok`（它确实「新增了一个已安装技能」，且弹窗已经用 `add.done` 说了同一句话之外的细节） |
| S-6 | **影子判据从「胜出行是 builtin」放宽到「存在 rank 更小的同名注册表行」** | PRD 写的是「重扫后同名**胜出行**的 `partition === 'builtin'` 即拒」。落地时发现 `mergeCatalog` 只吐出**仲裁后的赢家**，而输家有两种归宿：`partition === 'builtin'`（rank 250 的 runtime provider，R1）与 **`excluded`**（rank 100/200/300 的项目级/自定义根，R3 直接不渲染）。后者比前者更糟：用户会「加成功、面板里连影子都没有」。所以判据取更本质的那一条——**同名注册表行的 `rank < rankOf('user-dsh')`（400）**，既覆盖 runtime（250）也覆盖被 R3 排除的三个档；`rank 600`（bundled，即随 DSH 提供的 filesystem 技能）与 `rank 400`（user-dsh）不拦，因为扫描出来的行本身就是 400、在同名裁决里不输。判据落在新纯函数 `shadowOf(summaries, name)`（`lib/local/rules.js`（U20 新增），只 import `classify.js` 的 `rankOf`，**九级阶梯一行不改**），`409 E_ADD_SHADOWED` 的 `data.provider` 取自那条摘要 |
| S-7 | 自有台账不再记本地记录；旧本地记录退出 R5 | `lib/market/store.js` 的 `normalizeRecord` 会把不认识的字段**丢掉**，本地记录曾因此复用现成的 `installedAt`（同义：进面板的时间；U31 起统一为 epoch 毫秒数字，读侧容忍旧 ISO 字符串与缺失）并新增 `dirName`/`fromPath` 两个白名单字段，`installs[].name` 是 `lib/ledger.js` 的 R5 读取器要找的字段。**修订（本版起）**：`addFromPath` 不再写自有台账（GitHub 形态仍写，市场安装照旧），台账只服务市场安装与 GitHub 记录；`own-record` 读取 `installs` 时忽略 `source === 'local'` 的条目（保留 github、市场源、无 source 的旧记录与旧 `skills{}` map）；`market/installed` 的 `installed()` 跳过 `source` 为 `local`/`github` 的记录。旧结论「`local::` 是无害死条目、不改读侧接口」作废：该键的互相覆盖、无效 `pathExists` 与 `github:*` 污染一并消除，本地技能回落扫描判据（通常 R9 落「本地技能」）。存量 local 目录若自己带 `_meta.json`/`_skillhub_meta.json`，仍会经 R6/R7 落 `installed`——不迁移已落盘元数据，登记为边界 |
| S-8 | 所有写**复用市场安装的那一张锁表**，没有第二套互斥；`local:<name>` 是目录写锁 | `lib/market/install.js` 的 installer 是唯一写互斥（进程内 `Set` + 全局上限 2），并给出 `withWriteLock(key, run)` 给本地写入。**修订（本版起）**：`install` 仍用市场身份 `source:owner:slug`；**`update` 改用目录键 `local:<name>`（`writeLockKeyOf(ref.name)`）**，与本地 add/remove、身份回填（`backfill`）和启动迁移（`migrate`）共用同一把目录锁——同一目录不会被更新、删除或回写同时写；install 与 update 不再按市场身份互斥（同一市场身份落到不同目录名时可并行，目录名冲突由 S6/`mkdir` claim 与目录锁兜住），`E_INSTALL_BUSY` 的文案也因此改宽成「正在被处理」（原文案只说得通安装） |
| S-9 | 卸载成功后的「市场卡片已安装标记」用 `marketInstalledStale()` 而不是 `installedDirty` | `installedDirty` 的效果是在**切回已安装页签**时再跑一次 `list`（`page.jsx` 的 dirty effect）；而市场卡片读的是 `market.installed` 那份映射，它只在 `installedReady !== true` 时读一次。删掉一个市场装的技能后要让卡片退回「安装」，只能把 `installedReady` 置回 false。同一件事用两个字段会各有一次多余的重扫，所以删除侧只置 `marketInstalledStale()`，`list` 由页面显式重扫一次 |
| S-10 | **附录 B 的 C-3 与待拍板的 Q-C 同时关闭**：`＋ 添加技能 ⌄` 从「呈现但禁用 + `title=add.comingSoon`」变成可用（主按钮开弹窗、chevron 开一项菜单） | C-3 的理由是「视觉保留 1:1，先给位置不接功能」，Q-C 是它的 tooltip 形态待定；两件事的前提（功能不存在）本轮消失：包在 `<span title>` 上的原生 tooltip 连同 `add.comingSoon` 键一起退役，按钮自身带 `aria-label`（`add.label`）与菜单项（`add.fromPath`）。**附录 Q-3 里「卸载占位」那半句同样关闭**（见本附录开头） |
| S-11 | **`asLocalError` 必须沿用既有面码的 HTTP 状态**（设计原文只写「`LOCAL_STATUS` 之外一律 `E_INTERNAL` / 500」） | 照字面实现会把两个面共用的 `E_NOT_FOUND` / `E_STALE_PATH` / `E_SYMLINK_READONLY` / `E_NOT_WRITABLE` / `E_BAD_PATH` / `E_BAD_NAME` 全变成 500 `E_INTERNAL`——那几个码恰好是删除侧最常返回的（`routes.md` §3.3.4 的 D2–D6），用户会看到「未预期异常」而不是「这个技能已不存在」。实现取三级查表：`LOCAL_STATUS`（**仍恰 4 键**，只有四个新码）→ `MARKET_STATUS`（复用的市场码）→ `FACE_STATUS`（§8.1 本地面既有码）→ 兜底 `E_INTERNAL`；`isKnownCode()` 三表都认，认不出的码才归一成 `E_INTERNAL`。**所有键数判据不变**：`LOCAL_STATUS` 四键、`MARKET_STATUS` 二十项、§8.6 二十行 |
| S-12 | **删除失败的行内文案走 `reasonText` + `ROW_ERRORS`**（设计写的是 `reasonKeyOf`） | 删除路由的 4xx 全在「行级写入」家族（`E_NOT_FOUND` / `E_STALE_PATH` / `E_SYMLINK_READONLY` / `E_NOT_WRITABLE` / `E_BAD_NAME` / `E_DELETE_IO`），而 `reasonKeyOf` 只认 `MARKET_ERROR_CODES`：把 `E_STALE_PATH` 交给它会被兜成 `E_UNKNOWN`，界面显示「操作失败：stale」这种中英夹生的句子。所以删除侧用 `src/client/model.js` 的 `reasonText(code, reason, t)`（按 `ROW_ERRORS` 取键，认不出才落 `error.E_UNKNOWN`），添加侧仍用 `reasonKeyOf`（它的拒绝码本来就在 `MARKET_ERROR_CODES` 里）。`E_DELETE_IO` **两个集合都登记**：`ROW_ERRORS` 管删除的行内原因，`MARKET_ERROR_CODES` 让 `reasonKeyOf` 也认得它。两个 helper 读同一份字典，不新增键 |
| S-13 | **页头状态位在刷新期间让位给隐藏播报；静止态保留上一轮结论**（0.3.0 起按宿主重写） | 用户 2026-11-27 实测的那半现象今天仍在——列表重扫很快、逐版检查慢，两个恢复点不同步——但 0.3.0 的宿主把这件事做成了另一种形状，本仓跟宿主，不再保留「可见一句横跨整轮」的做法：**刷新（`loading` / `checking` 两档）期间可见那句不渲染**，那个 span 换成视觉隐藏的 `page.loading` / `page.refreshChecking` 播报；**静止态**（没有在跑的轮）才显示结论，且**已有上一轮 `done` 结论时沿用上一轮那句文案与 `data-tone`，一轮结束就地替换**；首轮（还没有任何结论）仍是一轮跑完才出现；结论确实为空（无检测对象）时该消失就消失。**仍成立的部分**：失败后旧答案保留（`refreshFailed` 把 `notice` 置成 toast、`payload` 不丢）、状态位那句话的文本与 tone 只在 `done` 时换、单条检查不替批量收尾——这些是数据面口径，与上面「刷新期间不可见」不冲突。**已失效的部分**：原文「刷新按钮的 `aria-busy` 仍只跟列表重扫」——0.3.0 的刷新是一个原子轮次（列表 + 逐版 + 400ms 下限），`aria-busy` 与 `disabled` 跟**整轮**；实现上不碰 `model.js` 的 `headerUpdateNote` 语义，页面另存「上一轮结论快照」兜底——契约只写行为口径。**2026-12-25 0.4.0-alpha.1 更正**：宿主页头已无可见 `updatesNote`（整条可见状态位连同 `headerUpdateNote`、`.skc_status` 与 `status.updates*` 退役），刷新轮只保留 `.skc_progressAnnouncement` 视觉隐藏播报，静止态不显示任何结论句；落点改为行内 `.skc_statusTag` 与详情版本区块，判据见 K119 / K137 / K179。
| S-14 | **用户可见词汇从「删除」改回「卸载」**（推翻本附录 S-2） | 用户看了宿主「插件」详情页的真机截图后要求同词：宿主详情头那枚按钮就是 `uninstall`（zh「卸载」），我们上一轮为了「技能是磁盘上的目录」这个语义自己另起了「删除」，在同一个动作上出现了两套词。裁决：**宿主同词优先**——按钮、确认弹窗标题 / 正文 / 确认键、失败文案统一「卸载」。**键名一律不改**（`detail.uninstall`、`delete.{title,body,confirm,factDir}`、`error.E_DELETE_IO` 都只改**值**），所以字典仍是 **182** 键（U21 再加 11 个 git 形态的键 ⇒ **193**，见附录 T-10）、`check:i18n` 的键集一行不动；路由名 `remove` 与错误码 `E_DELETE_IO` 是内部标识、不面向用户，同样不改（改它们要动 `ROUTES`、两张码表与三条 K 用例，收益为零）。描述**行为**的词保留「删除」——「删除目录」「把目录删掉」说的是磁盘动作，不是界面上的那颗按钮 |
| S-15 | **「技能市场」页签不再渲染页头工具条**（状态位 + 刷新 + 添加组整行都不在） | 宿主那条工具条是**整行** `hidden={!onInstalled}`；我们上一轮只在**按钮级**做条件（状态位与添加组按页签隐藏，刷新按钮仍单独留在市场页签），结果市场页签多出一枚没有任何对象可刷新的按钮。用户要求靠齐整行口径。后果如实登记：`marketReload()` 因此**失去了页头入口**（市场侧的重取只剩面板自己的 effect：切回页签 / 搜索 / 筛选变化，以及整页错误态的「重试」），它的「保留 `items` 与图标、只清分页与详情」语义仍然有效（那几行口径没变）。~~「`marketReload()` 这个 action 保留、只失去入口」的说法作废~~——用户随后裁决**直接删除**，见 S-16。契约落点见 `docs/contracts/client.md` §3.5 的组件树、§3.9.1 的「已删除」行与 §3.9.8，用例扩在 K137 |
| S-16 | **`marketReload()` 删除，不留「预留」** | 市场页签撤掉页头工具条（S-15）之后这个 action 已经**零调用方**。用户裁决删掉而不是留着：市场重取本来就有两条真实 driver（面板自身的 effect：切回页签 / 搜索 / 筛选变化；整页错误态的「重试」），再留一个没人调、语义又与它们重叠的 action，就是第二个真相源——下一轮一定有人照它写代码，然后发现它不在任何调用链上。同轮连带：`state.js` 删 action（实现侧）、`docs/contracts/client.md` §3.9.3 动作表删行且 §3.9.1 那行改「已删除」、`acceptance-cases.md` 的 **K49** 改成「市场页签没有页头刷新且 `marketReload` 已退役」、**K101** 的 driver 换成面板重取（断言值等价：`items` 留 1 条、`pages=0`、`listStatus='loading'`）。`clearedPaging` / `pages=0` 的口径不随之消失，只是现在挂在那两条 driver 上。K 号保留、不退役、不复用 |

## 附录 T GitHub 添加形态（U21，2026-11-12）

> 上游 PRD 用**宿主自己的** `parseInstallSpec` 跑了 30 个样例（我另跑一遍复核，见 T-3 的更正）。用户原话：「完善添加技能的功能，对齐宿主，也就是补充 github 链接添加」。三条口径用户已拍板：只接 GitHub 链接 + `github:o/r` 简写、根 → 自动探测唯一 `SKILL.md`、本机 git 浅克隆后复用 U20 的拷贝管线。

| # | 事项 | 取法与理由 |
| --- | --- | --- |
| T-1 | **`add` 的入参从 `{path}` 改名 `{spec}`** | 一个字段一个分类器，与宿主 `inspect(spec)` 同构。我们只有一个客户端，**不做双字段兼容**：`{path}` 从此落 `E_BAD_REQUEST`（可断言，K146），`api.addSkill({spec})`、`client.md` §3.9.4 与测试同轮改 |
| T-2 | **`E_BAD_PATH` 的适用面收窄**（改语义、不改键、不改值） | U20 里 `./rel/path` 与裸 `o/r` 落 `E_BAD_PATH`（「需要以 / 或 ~ 开头」）。分类器接管后，只有「看起来是路径（`/` 或 `~` 开头）但展开后不合法」才落它；其余归 `E_GIT_SPEC_INVALID`——后者的文案会把两种正确写法都说出来，对那两类输入更有用 |
| T-3 | **比宿主宽（D4）：接受 `/tree/<ref>[/<sub…>]` 与尾斜杠** | 这是本轮**主要增量**，也是与宿主的实质偏离。我独立复核过宿主解析器：`HOSTED_REPOSITORY_URL` 只允许 host/owner/repo 三段，第 4 段起一律 `a URL must point at a git repository or a tarball` ⇒ **浏览器地址栏那条链接宿主根本收不了**。更正 PRD 两处：`ssh://git@…` 宿主落的是「不是合法包名」而不是 git 形态；`*.tgz` 宿主判 `kind:'tarball'`（接受），不是拒。两条都不改我们的裁决（都拒） |
| T-4 | **克隆超时 60s（D5），宿主探活 5s** | 宿主那 5s 是 `ls-remote`（只问 HEAD）；`clone --depth 1` 要下真内容，5s 会把正常仓库判死。60s 一个数、可配，真机上若大仓库仍卡住再调 |
| T-5 | **不复刻「GitHub 失败」恢复专屏（D6）** | 宿主那屏的动作是「改用国内镜像重试」；我们的技能不经过 npm 源，没有镜像可换，复刻等于给一个走不通的动作。能力退化成一个字段下报因的码（`E_GIT_UNREACHABLE` 文案写成宽句） |
| T-6 | **不接 SSH / 非 `github.com` 主机 / tarball / URL 内嵌凭据** | 用户口径 1。四种都归 `E_GIT_NOT_SUPPORTED`（一句话说全），不为它们各开一个码 |
| T-7 | **「分支 / 标签不存在」与「凭据需要登录」并入 `E_GIT_REPO_NOT_FOUND`** | 一个码一句话说全三种可能（仓库不存在 / 无权限 / 分支或标签不存在）。宿主把凭据类归 `unknown`（注释明说），我们合成一条——差别只在「这句话准不准」，不加码收益更大 |
| T-8 | **`ref` 只取 `/tree/` 后第一段** | 含 `/` 的分支名（`feature/x`）**不支持**，登记为已知限制：要么先选分支根再用 `#path:`，要么用分支根链接。不做「最长前缀试克隆」——那要试错克隆，失败模式不可预测 |
| T-9 | **不写自有 `_meta.json`；path 跳过顶层安装元数据，GitHub 仓库自带的原样复制** | ① path 形态不写自有 `_meta.json`，拷贝时还跳过顶层 `_meta.json` 与 `_skillhub_meta.json`（仅 `addFromPath`，`planCopy({skipTopLevelMeta:true})`），防止带市场元数据的本地目录命中 R6/R7 落回「已安装技能」；嵌套同名文件照拷；GitHub 形态仍原样复制仓库自带文件（含 `_meta.json`），两种形态不再元数据同构；② 不写 ⇒（无上游元数据的）path 副本 `upstream` 恒 `null` ⇒ 详情页不查上游版本、不显示「可更新」，正好等于非目标「git 装的不参与市场更新」；③ 写进去就得维护第二份「这个技能是谁」，而台账已不再记本地记录（附录 S-7 的修订）。副作用如实登记：GitHub 仓库自带 `_meta.json` 且三件套齐时 `upstream` 非 null，详情页可能显示「可更新」——那是仓库作者的声明。**`lib/market/store.js` 的 `normalizeRecord` 是白名单**，`repo`/`ref`/`commit` 必须与写侧同轮扩容，否则下一次读盘就没了 |
| T-10 | **`add.fetching` 提升为 P0，候选列表不自动提交** | 克隆是 10s 量级、本地拷贝是 100ms 量级，同一句「正在添加…」会让用户以为卡死（宿主不需要是因为它的 pnpm 安装有终端输出）。多候选点一条只**改写输入**不提交：提交权永远在用户手上，与宿主「填入示例」同一种语义 |

| T-11 | **相对路径与裸 `o/r` 归 `E_GIT_SPEC_INVALID`，不新建码** | 分类器接管后，`E_BAD_PATH` 只覆盖「**看起来是路径**（`/` 或 `~` 开头）却不合法」（含 NUL / 展开后超 1024 / 展开后仍非绝对）。`rel/path`、`./x`、`../x`、`o/r`、`github.com/o/r`（无 scheme）一律落 `E_GIT_SPEC_INVALID`——它的文案「认不出这个输入：请填本机目录或 GitHub 链接」对这几类都更有用，而 `E_BAD_PATH` 那句「需要以 / 或 ~ 开头」会把一个想填 GitHub 链接的人引向错的方向。落地：`lib/local/rules.js` 的 `classifyAddSpec` 尾部兜底就是它；`docs/contracts/routes.md` §8.1 的 `E_BAD_PATH` 行与 §3.3.4 的 S1/G1 措辞已同步（D.9 的 K138 钉的就是这次收窄） |
| T-12 | **git 形态不另取 `local:<name>` 那把锁**：`S8` 的 key 用 `github:<owner>/<repo>` | 克隆开始的那一刻**还不知道技能叫什么**（名字要等 G4 定位 + S5 取名才有），拿不到 `local:<name>`；嵌套两把锁会同时占掉全局 2 个名额里的两个，让并发的 path 形态 `add` 无谓吃 `429 E_INSTALL_BUSY`。同名并发仍由 **S6（重扫后同名即拒）+ `landSkill` 的 `mkdir` claim（`EEXIST` ⇒ 409）** 兜住——两道闸都在落位前，不依赖锁。切子目录不改锁：同一仓库不并行克隆两次 |
| T-13 | **`locateSkillDir` 放在 `rules.js`，但它是 `async` 且会读盘** | 它要 `lstat` / `readdir` 才能探测，同步做不了。这里「纯」的定义收紧为：**无时钟、无网络、不写盘、只读**（对比 `classifyAddSpec`：连 I/O 都没有）。放在 `rules.js` 是为了让「一份输入怎么变成一棵树里的一个目录」这两步挨着，而不是把它塞进 `git.js`（那会与子进程混在一起）。`docs/contracts/routes.md` §3.2.6 的注已按此改写，测试用真目录或注入的假目录均可 |
| T-14 | **7 条 git 错误文案按体积预案①压短**（`add.fetching` 等新键不动） | 设计 §12 预估客户端增量 ≈ +4.4 KB、会顶穿**当时的上限 175000**；预案①（错误句压到 ≤60 汉字、把「为什么」挪进 `add.description`）执行后产物 **174755 B / 175000**（U21 当时的上限；U22 抬到 **180000**，D21（2026-11-27）抬到 **190000**，此后每次改动的实测以 `npm run check:client` 输出为准，上限见 K115）。代价是文案比 PRD §10.1 草拟的短（例如 `E_GIT_SPEC_INVALID` 由「…请填本机目录的完整路径（以 / 或 ~ 开头），或 GitHub 链接（https://github.com/owner/repo 或 github:owner/repo）」压成「认不出这个输入：请填本机目录或 GitHub 链接」）。**键与值的真源是 `locale/zh.json`**，以此为准；U21 收口时键数 **193**（U22 的添加菜单再加 4 键 ⇒ **197**，见附录 U；此后 M2 收口按 PM 口径补 `error.E_NOT_MARKET_INSTALLED` 1 键 ⇒ **198**），没有为省体积退役任何键 |

| T-15 | **`E_ADD_AMBIGUOUS_SKILL` 的 `data` 必须带 `owner`/`repo`**（U21 缺陷 P1 的裁决） | `locateSkillDir` 只看克隆目录，天然不知道仓库是谁，它给的 detail 只有 `{candidates, candidateTotal}`；客户端要拼 `github:<o>/<r>#path:<sub>` 就必须知道 owner/repo，于是这一支在真机上表现为「弹窗只显示一句话、画不出候选按钮」。裁决：**由编排层补齐**——`lib/local/index.js` 的 `addFromGithub` 在 G4 只对 `E_ADD_AMBIGUOUS_SKILL` 重新包一层 `localError(..., { ...error.detail, owner, repo })`（取入参原样大小写），其余码原样透出、`E_ADD_NOT_SKILL_DIR` 的 detail 仍是 null。`locateSkillDir` 与码表、`LOCAL_STATUS`、`src/**` 都不动。契约落点：`docs/contracts/acceptance-cases.md` 附录 D.9 的 K143 与真机第 11 条② |
| T-16 | **产物上限 D21 抬到 190000（用户裁决）** | 这条上限只有一个作用：拦住「误把 react/react-dom 打进产物」这类构建事故（它们本该 require 自 shell 由宿主提供），不是省字节的预算。三轮连着贴边（178337 → 179476 → 179611，距 180000 只剩 389 B）说明它已经在拦错东西，用户于 2026-11-27 裁决抬到 **190000**。代价如实记下：错装 react 的产物估计落在 190 KB 附近，新上限对它的余量归零——这道闸仍有判别力（超了照样红），但不再有缓冲，下一次再贴边应当先清存量。落地：`test/bundle-contract.test.mjs` 的 `size < 190_000` 与 K115 / K125 两处的正则、`docs/contracts/acceptance-cases.md` 的 K115 / K125 / K136 行、`docs/contracts/installed-detail.md` 的验收行同轮改值，K 号一律不动。**2026-11-29 再抬到 195000（队长裁决）**：U27 + U28 的行内标与两处出参是约 4 KB 真代码，产物 191207 B、190000 已顶穿；理由与 D21 相同——这道闸只防「把 react 打进产物」这一种事故（190 KB 那个错装估值仍在上限之内，判别力不变），不是省字节的预算。同轮改 `test/bundle-contract.test.mjs`、K115 / K125 的正则与数值；**上限值本身只在 `test/bundle-contract.test.mjs` 写一次**，K115 断言它「是 195000 且旧值都不在」；2026-11-30 从 195000 抬到 200000，理由同上：闸只防 react 进产物 |
| T-20 | **裁决：版本检查机制按宿主 `manager-store` 1:1 移植（2026-12-14，用户拍板「完全对齐」；其中 TTL/自动检查部分已被附录 AE-4 取代）** | 我们把宿主的 `versionChecks` / `checkVersions` / `checkAllVersions` / `ensureVersions` / `dropStaleVersions` 连同语义一起搬了过来：**进度只属刷新轮**（`refreshProgress` 只由 `refreshAll` 写，`loading` → `checking{current,total}`（1-based，检查前上报）→ `null`）；原裁决策略「自动检查只在打开某行详情时发生、进入/切回页签不查」及「无 TTL」已于 2026-12-25 阶段 2 被 **AE-4** 修订：桌面侧栏为已安装市场技能自动检查、会话内 5 分钟 TTL、手动刷新/重新检查强制；**单行 2s / 整轮 8s 预算与 `E_BUDGET`/`skipped` 档仍已删除**（慢上游不预算切断）；**更新在飞跳过该身份**；**`dropStaleVersions`** 在列表重读后丢掉「行没了 / 不再可查 / `installed` 版本不符」的结论；**未查完不给状态句**（宿主 `updatesNote()` 返回 `undefined`，不再沿用上一轮，S-13 的「保持上一句」随之退役）。字段映射（domain 差异）：宿主 `versions[name] = { phase, list: { status, installed, … }, checkedAt }`，我们仍把候选/版本列表摊平在 `checks[key]`（`candidate` / `versions` / `total` / `checkedAt` 以 `at` 表示 / `installed`），因为我们的单上游没有 `attempts` / `registry` 这两层；键仍是 `source:owner:slug`。代价如实记：同一身份「单条答案刚落地、批量又走到它」会被再问一次（TTL 内的单条答案会复用，在飞去重仍只认在飞）。判据：K118 / K178 / K179 / K180 同轮重写。 |
| T-21 | **产物上限 200000 → 210000（用户裁决，2026-12-15）** | 按 S1–S3 把宿主的更新弹窗与失败文案移植进来；实际落地后产物 **199109 B**（较移植前 198239 只 +870，余量 10.9 KB），200000 已在移植前顶穿。上限仍只防「把 react/react-dom 打进产物」这一种构建事故（四件套 ≥130 KB，判别力不受影响），不是省字节的预算。同轮改 `test/bundle-contract.test.mjs` 的 `size < 210_000`、`test/market-gates.test.mjs` 的 K115/K125 标题与正则、`docs/contracts/acceptance-cases.md` 的 K115/K125/K136 三行、`docs/contracts/installed-detail.md` 的验收行；上限值本身仍只在 `test/bundle-contract.test.mjs` 写一次。 |
| T-22 | **裁决：S1–S3 按 MIT 条款移植宿主代码，边界与免责声明落 `NOTICE`**（2026-12-15 用户拍板「S1～S3 照做」） | 宿主 `@deepseek-ai/dsh-client-ui-plugin-manager` 是 MIT（`Copyright (c) 2026 DeepSeek`），因此**函数与小组件可以逐字抄，整页不抄**。已抄：① 更新失败的「无法移除 {version} + {from} 未被移除，仍在使用」两段式（`updateFailText` 与两个新文案键）；② 更新弹窗的 `closeDialog` 守卫与「确认键不默认聚焦」（写入期间弹窗不关、footer 只剩禁用的「正在更新…」）。**有意不抄**：`ClientSyncNotice`（等价物是我们的市场 stale 卡片）、`PluginRefreshToast`（等价物是 `toast.jsx` 的刷新分支）、`PluginManagerPage.tsx`（99 KB，数据模型是 bundle/registry 三件套，抄等于重写）、`manager-store.ts` 的安装取消窗口、`locales.ts`（147 KB / 8 语言）、`sanitize-install-input.ts`（宿主的产品分析脱敏，我们不采集）。**有意不跟**：更新弹窗里的四步进度（宿主靠 Host 的 `updateProgress` 事件流，我们单请求没有通道）；页面级 `aria-busy`（宿主没有，弹窗模态即锁）。版权声明**不另立文件、也不改 README 致谢**（2026-12-15 用户裁决：致谢保持原样、不写移植说明，`NOTICE` 不建）；移植范围只登记在本条与 `git log` 里。 |

## 附录 U 添加菜单两项（U22，2026-11-13）

> 用户给了宿主截图并要求「两项，第一项是安装第三方技能，第二项是让 Agent 创建技能」。宿主事实（我逐个复核过 asar）：`PluginManagerPage.tsx` 的 `AddPluginMenu` 是 children 模式 + `listClassName`，子节点是 primitives 的 `MenuItemButton`；第二项来自 `dsh-client-ui-agent-preset` 的 `CreatePluginMenuItem`，其 `startCreatorDraft()` 落到 `scope.uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: 'cordis' })`。

| # | 事项 | 取法与理由 |
| --- | --- | --- |
| U-1 | **第二项复用宿主的 Creator 草稿（`agentPreset:'cordis'`），不自己造创建流程** | 「让 Agent 创建技能」在宿主里不是弹一个我们自己的对话框，而是**导航到会话区并开一个 cordis 预设的草稿**——宿主已经拥有「创造模式」的全部 UI、预设装载与草稿管理。我们复刻一个只会更差：拿不到预设、拿不到草稿恢复、还得自己维护第二套入口。所以直接调同一个服务同一个参数，用户点完之后看到的与在宿主「插件」页点那一项**完全一致**（同一个 Creator 草稿）。代价是我们依赖 `uiWorkspace`（见 U-2）。**不做**的事：不新建会话（`undefined` 就是「复用当前草稿」）、不传自己的 `agentPreset`、不改 `clearPreviousDraft`（`false` 保证用户没提交的草稿不丢） |
| U-2 | **为调它把 `uiWorkspace` 加进 `inject`，并给出降级口径** | 硬约束 11 的守法是「**声明后再读**」，不是绕过：`src/client/index.jsx` 的 `inject` 加 `uiWorkspace`（宿主 `dsh-client-ui-workspace` 提供）。**为什么这条服务是安全的**：workspace UI 是宿主两半的共同底座（桌面与 web 都装，会话区本身就是它），不是可选插件——真机上它一定在。即便如此仍按「可能缺席」写，且降级是**两层**：`ready = typeof uiWorkspace?.startSession === 'function'`，在**菜单打开前判一次**（不是每次点击再算）——① 读 `ctx.uiWorkspace` 本身抛错 ⇒ 当作没有（`ready=false`）；② 点击时 `startSession` 抛错 ⇒ **吞掉并返回 false**。`ready` 为假时该行 `disabled`、副行切 `add.createWithAgentOff`「当前部署没有创造模式」；两种情况都**不抛错、不冒泡、不把整页转成错误态**——硬约束 11 的失败后果是整页 web boot 失败，这里必须兜住（一个菜单行不许把面板带下来）。** knowingly 简化**：宿主那行有 4 态副行（`createPluginChecking` / `Unavailable` / `Missing`），我们不做——省 4 个键与体积，代价是禁用时不解释原因 |

## 附录 V 官方列表投稿硬闸（awesome-dsh-plugin，2026-11-15）

> 我们已在官方列表里（条目 `data/plugins/Ztqing4Agents__dsh-skill-panel.yml`，PR `awesome-dsh-plugin#14772` 已合并）。本节只登记**平台侧的硬闸**：下一次改条目、加条目或改仓库元信息时，违反任意一条都会被官方自动检查打红，而失败原因通常只回一句泛泛的 `Submission gate`。

| # | 事项 | 硬闸 |
| --- | --- | --- |
| V-1 | 条目文件名与字段 | 只投 `data/plugins/<owner>__<repo>.yml`——文件名由 `slugFor(url)` 定死，不能自定；字段只有 `url` / `name` / `category` / `description.{en,zh}` / `icon` / `tarball`，多一个字段即红，且 `description.en` **必须单行**（换行会被 YAML 解析成多行而判不合格）；`icon` 只收 **GitHub 托管的位图**，截图放自己仓库的 `screenshots.json` 里，不给外链图床 |
| V-2 | 仓库侧资格与扫批节奏 | 仓库要有 `dsh.bundle` manifest + `dsh-plugin` topic + **建满 1 天**（年龄闸未满时条目不会转绿）；官方 `regate` 每 6 小时重跑一次，达标后自动转绿，**不必重开 PR**、也不必人工催办 |
| V-3 | 条目页 ≠ 进索引 | `awesome-dsh-plugin.com/p/<owner>/<repo>/` 返回 200 只证明 `data/plugins/<owner>__<repo>.yml` 存在；能否被 DSH「发现」页签搜到，取决于该条目是否被探针登记到 npm 包（页面缺 Stars / Downloads / npm 名那一行＝未登记），未登记条目**静默不进 `index.json`、无报错**。验证：对 `index.json` 加 `?cb=$(date +%s)` 绕缓存后在 JSON 里搜包名；四个常见索引里 `cdn.dsh.so/market/index.json` 是 npm 侧聚合、收录最快 |

## 附录 W 对外文案口径（README / Release，2026-11-17）

> 对外门面（README 与 GitHub Release 正文）的写法定死在本文，避免每轮改版重新讨论一次。正文事实仍以 `README.md`、`CHANGELOG.md` 为准。

| # | 事项 | 硬闸 |
| --- | --- | --- |
| W-1 | README 骨架 | 全文（定位边界、九节骨架、双语同构、徽标与门禁、更新触发与自检清单）见 `docs/standards/readme-standard.md`（2026-11-28 起取代本单元格原口述）。**保留的硬闸**：体量 ≤160 行（`check:docs` 的 R12 对两条 README 各判一次）；正文只写使用者视角，内部架构、路由表、错误码与像素刻度不进 README |
| W-2 | 双语同构 | 口径见 `docs/standards/readme-standard.md`。**保留的口径**：`README.md` 与 `README.en.md` 章节一一对应、同名条目数相等，改一侧必须同轮改另一侧（该条目前靠提交前自检与评审核对，`check:hosts` 只校验 DSH 徽标与可选兼容行）；命令、包名、错误码、路径字面量不翻译 |
| W-3 | 徽标出处 | 只放有可验证来源的徽标（npm 版本 / npm 下载量 / `engines` 里的 `dsh` 与 `node` 静态值 / 许可），不放 CI 徽标、自造数字与「100% 安全」类断言；**许可徽标取 `github/license/<owner>/<repo>`（读仓库 `LICENSE` 文件），不用 `npm/l`**——后者读的是已发布包的不可变元数据，仓库换许可后它会长期显示旧值 |
| W-4 | Release 正文 | 分类式体例：`## 破坏性变更` / `## 新增` / `## 改进` / `## 修复` / `## 移除` / `## 注意事项`，只留本版实际涉及的章节，文末**两行制**：`**完整变更记录**` + Compare 链接（行末两个空格）与次行 `**详细变更日志**` + 带版本锚点的 `CHANGELOG.md` 链接；全文（含篇幅红线、正反例与标准模板）见 `docs/standards/release-doc-standard.md`（2026-11-28 起取代原五段式）。不复制 `CHANGELOG` 长列表，不写「改了哪些文件」；**标题只用纯版本号 `vX.Y.Z`**，不带副标题与发布日期，正文不写仓库侧五行头注。**落盘**：发版**同轮**在 `docs/releases/` 下补一份与 tag 逐字同名的文件（`v1.1.1` → `v1.1.1.md`），正文即该版本的 Release 正文，`check-version` 断言每个 tag 都有对应文件、缺了发不出去。**单一真源**：`CHANGELOG.md` 记变更条目，release 文档只回答「对升级者意味着什么」、不复制条目正文——`CHANGELOG` 多一条而 release 少写不冲突，反过来不行 |
| W-5 | CHANGELOG 体例 | 全文（结构、分类判定、写作骨架、正反例与标准模板）见 `docs/standards/changelog-standard.md`（2026-11-28 起取代本单元格原先的六条口述）。**两道结构硬闸**：`check-docs` 的 R6 与 `check-docs:standards` 的 G6 交叉校验——`# Changelog` 一级标题、`## [Unreleased]` 置顶、版本标题逐字 `## [x.y.z] - YYYY-MM-DD`、`### ` 只许官方六类英文、文末 `[Unreleased]:` 对比链接；措辞、分类归属与链首正确性靠 review。**单一真源**：`CHANGELOG.md` 记全部可感知变更、精确规格与迁移动作，`docs/releases/` 的逐版正文只做摘要、事实不得超出它（反过来可以） |

## 附录 X 写入不保 mode 的取舍（V4/V5 撤回，2026-11-18）

> V4 曾补一次 `chmod` 保住权限位、V5 曾把临时文件改成 `0o600` 起步再放宽；2026-11-18 用户裁决「就按他们的来吧，恢复一开始的，不做这个优化」，两者一起撤回。落盘回到「`rename` 之后 mode 就是 `mode & ~umask`」，本节登记为什么不做，以及代价。

| # | 事项 | 硬闸 |
| --- | --- | --- |
| X-1 | 裁决 | 不做权限位保真：临时文件按原文件 mode 创建、之后不 `chmod`，`rename` 换 inode 后 mode 即 `mode & ~umask`——所以刻意不保。**这是取舍而非能力限制**：补一行 `chmod` 就能做到，只是不再做。取值怎么算、哪些 mode 不受影响，唯一真源是 `docs/contracts/routes.md` §3.4.3 |
| X-2 | 参照 | 第三方 `dsh-market` 全库零 `chmod`、零 `fsync`（只 tmp + rename，写的是它自己生成的机器文件）；宿主 `dsh-atomic-write` 同样把 mode 交给 umask（那一面面向宿主私有存储，靠收窄做安全）。两个参照都不保留用户文件的权限位，本仓跟它们。 |
| X-3 | 代价（如实记） | umask 022 下，共享目录里原本 group 可写的 `SKILL.md`，一次停用或启用后同组用户就写不进去，且没有任何报错——这是刻意接受的代价，常见场景看不出差别（取值、写入窗口与豁免清单见 `docs/contracts/routes.md` §3.4.3）。 |
| X-4 | 保留的一条 | 写入后逐字节回读校验 + `parseFrontmatter` 断言 + 失败回滚（`verify` / `restore`）不动：它们与 mode 无关，撑起 `E_VERIFY_FAILED` 与 K13 的判据。 |

## 附录 Y 内置插件位图标改画宿主默认图形（2026-11-18）

> 2026-11-11 的口径「拿不到图标就显示首字母头像」是对当时的**技能位**成立的。用户 2026-11-18 要求「内置技能配置的插件图标应与宿主插件图标一致」，于是**内置插件位**翻到宿主那一侧；本节登记翻的是哪一处、依据什么、代价谁付。

| # | 事项 | 硬闸 |
| --- | --- | --- |
| Y-1 | 裁决 | 「无图标保持首字母头像」只对**技能位与市场位**继续有效（已安装技能行、市场卡片、安装确认弹窗、插件页里的技能行）。**内置插件位**（已安装列表的 `PluginBlock`、插件页头 `detailTop`）改用宿主口径：`pluginIcon` 为 `null` **或**图片解码失败 ⇒ 画宿主那张默认插件图形 `PluginArtworkDefault`，`size` **36**，**已安装列表块与插件页头两处同图同尺寸**（框各按我们的：列表块 48、页头 49——2026-11-28 起两处同为 48 内容盒，渲染 50 / 49，见 `docs/contracts/visual.md` A.9），不再是首字母，两处框底都透明——技能有名字可取首字母，包没有，两者的 fallback 本就该不同。真源：`docs/contracts/client.md` §3.9.2 第 7 条、`docs/contracts/visual.md` A.9。 |
| Y-2 | 依据 | 宿主 `PackageArtwork` 的分支是两层：`src === undefined \|\| src === failedSource` ⇒ 画 `Fallback`，而 `Fallback = row ? PluginArtworkSubagent : PluginArtworkDefault`，`size = row ? 30 : 36`。宿主自家有三个面两种图：**已安装列表行（`row` 形态）是 Subagent 30**，**包卡片与详情页头是 Default 36**。本面板两处插件位都取后者（见 Y-1）。读数与出处见 `docs/reference/host-plugin-page.md` §7.3。 |
| Y-3 | 代价（如实记） | 插件位不再有技能名散列的粉彩底：**36 的图坐在 48 框里**（2026-11-28 前页头是 49 框，见 Y-1 的注），原先被图标铺满的粉彩会露出宿主没有的一圈色环，因此 `tileElement` 只在「画字母那一帧」写 `--skc-avatar-bg` / `--skc-avatar-ink`，插件位画图或画默认图形时回落到透明底；技能行、市场卡、确认弹窗逐字不变，`.skc_cardIcon` 的五条容器声明（含 48 框本身；第六样 `box-sizing` 2026-11-28 已删，宿主那九条里本来也没有）与 `.skc_marketIconImg` 的五条声明也不动——框内 36 只由 `.skc_pluginIconImg` 一条给，列表块与页头共用它（块不再有专属类）。 |
| Y-4 | 不采用 / 不动的一面 | 宿主列表行形态的 `PluginArtworkSubagent`（size 30）**本面板不采用**：两处插件位都按宿主卡片 / 详情头的 36 口径。本面板**插件页里的技能行**（`callIcon`）仍是首字母头像——宿主那里是包内组件行、我们这里是技能行，按用户划定不动。 |

## 附录 Z 宿主支持面（区间、验证与换代）

> 2026-12-17 整节拆出：区间、验证面、换代纪律与历次移动的登记都在 `docs/contracts/host-support.md` §12，编号 Z-1–Z-18 在该文件内保留、不复用。本附录只留指针。

## 附录 AA 文档体系裁决（2026-11-19）

> 归这一节的理由：四条都是落地 `dev-docs-standards` 时的裁决，与宿主代际无关——挂在宿主支持面的决策表里（原附录 Z）会让人误读成宿主侧结论，所以编号接 Z 之后另开一族；体例同附录 X / Y（裁决 + 依据 + 代价）。

| # | 事项 | 硬闸 / 依据 |
| --- | --- | --- |
| AA-1 | ~~**裁决：本仓 `docs/contracts/*.md` 一律标 `类型：规范`（400 行档），不标 `契约`（300 行档）**~~ **→ 2026-12-17 更正：实际已全线改标 `类型：契约`（300 行档），只有 `decisions.md` 仍是 `规范`（400 行档）**（原裁决 2026-11-19 用户拍板；2026-11-29 的 `4e0ecdf` 按容器拆到 300 行档时一并撤回，本节没跟上） | **现行口径**：17 份契约按 300 行档守，超线**拆文件**而不是抬档——`file-map.md`（§2 §6）、`acceptance-cases.md`（D.5–D.16）、`host-support.md`（§12）都是这么拆出来的，拆时同轮改测试头注与 `sectionOf()` 的切片源（`AGENTS.md` 硬约束 16）。`decisions.md` 留 400 档是因为它只增不改、按附录归档，拆开会让编号族散掉 |
| AA-2 | **裁决：`docs/reference/` 不挪回根 `reference.md`**（2026-11-19 用户拍板） | 规范建议「参考 ≤ 1 份时放根」，但同一份细则允许「已有体系仍在维护 → 只按归位表对账、不重排目录」。本仓现在只有 `docs/reference/host-plugin-page.md` 一份，挪动会波及路径限定的锚点（R7）、K 号头注与三处正文引用，收益只是少一层目录。**重估触发**：`docs/reference/` 出现第二份参考时按规范重排一次 |
| AA-3 | **裁决：项目级 `MEMORY.md` 维持 `.gitignore`、不入库**（2026-11-19 用户拍板，偏离 dev-docs-standards 的「MEMORY.md 应进 git」） | **理由**：条目以本机环境事实为主（具体路径、运行时版本、验收手法），对 clone 者无意义；入库后 agent 每次写记忆都会产生 diff 噪音，淹没真正的改动。**代价（如实记）**：记忆改动不进 review、漂移没有第二双眼睛，只能靠解耦控制——可 grep 的断言送回 `docs/contracts/`，不能做错的事送回 `AGENTS.md` 硬约束 |
| AA-4 | **裁决：`README.en.md` 进 `.docs-standards.json` 的 `exclude`，标准门禁只覆盖中文版 README**（2026-11-19 用户拍板） | **缺口**：vendored 的 `scripts/check-docs-standards.mjs` 把 `ENUMS.headerExempt` 写死成 `README.md` / `AGENTS.md` / `CHANGELOG.md` 三个根文件（不含 `README.en.md`），G1 又要求 `whitelist` 每条都命中仓库里的 md——两条夹起来只剩两条路：给它补 `> 类型：…` 头注（中英两版从此不同构，与附录 W-2 相冲），或加进 `exclude`。**取后者**：`exclude` 含 `README.en.md`、`whitelist` 不含它，同构由 W-2 守。**代价（如实记）**：英文版的体量只由本仓 `check:docs` 的 R12 守、逐节同构只由 W-2 的人工核对守——标准门禁的 G7 / G8 / G9 / G13 / G14（指路坐标、引用可达、零行号、描述一致、计数与承诺词）都不落在英文版上，英文版里的失效链接或过期数值不会被标准门禁发现 |
| AA-5 | **裁决：`§9–§11` 永久留给三份写作体例，契约续编从 `§12` 起**（2026-12-17） | **触发**：拆出 `host-support.md` 时先给了 `§9`，与 `release-doc-standard.md` 的 `§9.1–§9.6` 撞号——`check-docs` 的 R7 按文件解析，**撞号不会红**，只能靠这条分区规则守。现行写法见 `AGENTS.md` 的「编号分区」与 `scripts/check-docs.mjs` 的 R7 注释。 |

## 附录 AC 上游身份漂移（U27 / U28，2026-11-29）

> 归这一节的理由：四条都是「判据放宽到哪里、凭什么」的裁决，与宿主代际无关；体例同附录 X / Y（结论 + 依据 + 挡不住的部分）。

| # | 事项 | 硬闸 / 依据 |
| --- | --- | --- |
| AC-1 | **裁决：「同一技能」= `source` + `slug` 逐字相等，`owner` 不参与；候选多于一条时先认精确证据（发布者 id / 当前 handle），没有精确证据才只认「候选集内恰好一条」，且必须带完整性证据** | **依据**：一个命名空间在上游同时有三个名字（`namespace.handle` = `indiv-guipi`、`displayName` = `user_2dc8a2f8`、`upstream_owner_login` = `guipi888`，2026-11 实测），把会变的字段写进判据等价于「每次判断都要重读上游」。判据只有一处实现（`lib/market/identity.js` 的 `sameSkill`），卡片认领、`market/update` 的 P5 与读侧兜底各自把候选集喂进来，因此不可能给出相反结论。**稳定 id 档已启用**：记录侧自带 `publisherId`（2026-11-29 U29 落盘、U31 改名，见附录 AD）/ 候选行的稳定 id（`publisherIdOf`：SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login`）。**写盘已随 U29 落地**：`_meta.json`（U32 起平铺）、台账、`scan.upstream`、`MarketItem` 各有一列（现名 `publisherId`，见附录 AD），但**键公式一处未改**，所以仍没有迁移脚本：存量记录靠一次成功更新自愈（`plan()` 拿真 id → `writeMeta` 写两键 → 台账按 name 重写该行） |
| AC-2 | **三道护栏挡住误认，挡不住的那一档交给用户看那一眼** | 护栏：① 精确档（发布者 id / 当前 handle，天然唯一，不需要完整性证据）+ 没有精确档时的「候选集内唯一」（`data.total` 必须被这一页覆盖，否则 fail-closed）；② 写入前的强校验是「包声明名 = 本机目录名」（`E_SKILL_NAME_MISMATCH`，本机目录零改动）；③ 确认弹窗那行「作者 A → B」。**挡不住**：作者真的换了人、名字也没变——那是上游事实，只能让读者在选择时看见，不能让代码替他猜 |
| AC-3 | **裁决：`_meta.json`、台账、`MarketItem`、`scan.upstream` 只加一列（`publisherId` / `ownerHandle`），`identityOf`、图标键、名称键与收藏键的公式一律不改，只改「送进去的值」** | 键的公式一处不动，所以没有迁移脚本、也不需要 `client.js` 与 Host 版本对齐：改写 `identityOf` 等于清空全部 `checks` 缓存并让「同一身份装进两个目录」失去锚点；改收藏键是**静默**失配（用户看不到收藏丢了，只觉得按钮没反应）。改的是值：更新请求的 `owner` 由客户端送当前 handle（卡片用卡上的、已安装详情用 `market/versions` 的 `resolvedOwner`），于是 `plan()` 的严格解析与 `withLock` 的锁键都归一，同一目录不会开出两把锁。代价如实记：漂移窗口内收藏里会多出一个失效的旧键（当前没有收藏入口，影响是潜在的；收藏键本身已随 L-5 于 2026-12-20 全链路退役） |
| AC-4 | **读侧兜底不放大任何既有预值**，且只开在 `versions` 与图标事实两条**读**路由上 | 兜底是同一条 HTTP 请求内的第二次上游调用，只能用 2s / 8s 预算里剩下的部分：超了照旧记 `skipped`，与今天失败同档；无漂移的行**零额外调用**，只有本来就要坏的行变成「两次调用 + 成功」。解析结果进 per-instance 缓存（成功 10 分钟 / 失败 60 秒，`?refresh=1` 顺带清），所以一次 lookup 三处受益。`detail` / `install` / `plan` **不开口子**——写路径的 owner 已经是当前 handle，`plan` 的双匹配仍然逐字严格；把兜底放进写路径会让「要么全有要么全无」的失败面从 1 个变成 2 个 |

## 附录 AD 身份落盘：`publisherId` 装稳定 id、`ownerHandle` 装 handle（U29 / U31，2026-11-29）

| # | 事项 | 结论与依据 |
| --- | --- | --- |
| AD-1 | **字段口径** | `publisherId` = 发布者的**稳定 id**，`ownerHandle` = 装载那一刻的**公开 handle**，`slug` 上游规定首次发布后不可变。四处载体同一条规则：`_meta.json`（平铺，见 AD-9）、自有台账 `installs[]`、`scan.upstream`、`MarketItem`（后者只加 `publisherId`，`owner` 仍是 handle——它是请求参数、`id` 与三处缓存键的组成部分，改名等于全量清缓存）。`publisherId` **不进任何键**。**字段不叫 `ownerId`**：那个键在上游包自己的 `_meta.json` 顶层是数值账号 id（`820028`，见 AD-7），一个名字装两套语义必然被误读；读侧为兼容历史两种写法仍接受 `ownerId`（`_skc.ownerId` 与平铺 `ownerId`），只作为别名、不写成新值 |
| AD-2 | **id 的取值按来源分开** | 读路径 `publisherIdOf(raw)` 一处取值：SkillHub 行取 `namespace.displayName`（`user_2dc8a2f8` / `org-b6kzcl68`，改名不变）；ClawHub 行**`upstream_owner_login` 优先**（`guipi888` / `jhauga` / `rumengkai`，认领前后都不变），缺才回落 `displayName`。写路径同一个值来自 `plan()`：SkillHub 取清单响应的 `namespace.displayName`，ClawHub 取这次解析命中的 login（镜像只把 `upstream_owner_login` 放在列表行上，清单体没有；而解析本来就是按它双匹配的，所以引用里的 `owner` 就是它）。理由：ClawHub 的 `displayName` 在「认领」那一刻会从 login 改写成 `user_…`，直接用原生 login 绕开这一次改写，也与 `mirrorOwnerOf` 现有的取值同源——不引入第二套「谁是谁」 |
| AD-3 | **三态与唯一判据** | **A 老**（嵌套之前的 `_meta.json` / 台账）：id 槽里装的是 handle ⇒ `scan.upstream.publisherId` 必须是 `null`（不许冒充 id），handle 取那个旧值。**B 新**：两字段都在，都可信。**C 新半**：上游没给命名空间 ⇒ `publisherId` 写 `""`，各处按「一方缺失」回落、不猜。判据只有一条：**`ownerHandle` 在不在**；读侧 id 按 `publisherId` → 旧 `ownerId` 依次回落，不写迁移脚本 |
| AD-4 | **P5 不比较稳定 id（已知缺口，接受）** | 三条理由缺一不可：请求体不许带身份字段（硬约束 6）；Host 自取 id 只能排在 `plan()` 之后，等于把「零请求的前置校验」降级成「先发清单再拒」，与 AC-4 冲突；认领会把 id 改写一次，「不等即拒」恰好拦掉本轮要救的那批记录。于是留下缺口：**同 source 同 slug、其实来自另一命名空间**的目录会被放行——这在本轮之前同样存在（那时只比 handle），不是新增暴露面，且写入前的「包声明名 = 本机目录名」仍会挡住异名包 |
| AD-5 | **卡片离线认领两处** | `claims`（`source:slug`）继续服务「同 shelf 内改名」，值里补 `publisherId`/`ownerHandle`，浏览器侧加三条护栏（记录 id 空 / id 相等 / handle 相等）；新增 `claimsById`（`publisherId:slug`，**不带 source**，浏览器 `stableClaimKeyOf` 逐字同形）服务跨 source 认领，依据是上游 `skill (namespace_id, slug) UNIQUE` —— 一个发布者的一份技能不会同时在两个目录里，所以「认领把 `community` 重标成 `clawhub`」之后仍认得出来。两张表都沿用「同一键下恰好一条记录才发布」 |
| AD-6 | **读侧 `publisherId` 只是提示** | `market/versions` 与 `market/icons` 收一个可选 `publisherId`，只喂 `pickRow` 第 1 档（认「改名后的那一行」），**不是请求目标**：非法值按「没有提示」处理，答案仍属于 `owner` + `slug`。不做它的话，新记录的 `owner` 变成 handle 后，改名时只剩「displayName 记住旧 handle」这一档，比 U28 更弱 |
| AD-8 | **为什么要嵌套 `_skc`，以及为什么不再写 `_meta.upstream.json`（嵌套部分已由 AD-9 推翻，理由与 "为何不写副本" 仍成立）** | `ownerId` 是一个被两侧同时使用的键：上游（ClawHub CLI）往 `_meta.json` 顶层写数值 `820028`，本插件要写发布者稳定 id `user_7e37093e`，两套 id 空间互不解析。平铺写法必然一方覆盖另一方 —— 这正是上一版的做法（盖掉上游的 `ownerId`，再把原文另存 `_meta.upstream.json` 当尸体）。所以改成两层：**我们的字段改名 `publisherId`、并且全部进 `_skc`** —— 换名字解决「一个键两种语义」，换命名空间解决「一个文件两种作者」；`publishedAt` 之类的上游证据也留在原处；同时那个 `_meta.upstream.json` 变成与顶层逐字重复的备份，还往读者的技能目录多加一个文件，故不再生成；旧目录里遗留的那份也不给保留例外——更新是整目录替换，它随旧目录一起消失，不是上游资产而是我们自己的过期副本 |
| AD-7 | **不引入上游内部的数值 `ownerId`（与 AD-1 的改名互为理由）** | 上游包内 `_meta.json` 里有个数值 `ownerId`（如 `820028`），公开 API 与安装清单都拿不到；两套 id 空间混用会让「同一个技能」出现两个不可比的键，故一律不读 |
| AD-9 | **为什么从嵌套回到平铺（U32）** | 用户裁决：不要 `_skc` 这层。`_skc` 本来只为躲一个键名冲突，而字段改名 `publisherId`（AD-1）之后冲突已经不存在 —— 日常情况下包里没有上游 `_meta.json`，顶层除我们七个键外什么都没有，嵌套只让每个读取器都多走一层、也让人打开文件看不到重点。现在的写法是**按键归属**而不是按层归属：`writeMeta` 只写 `source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt` 七个键，`existing` 里其余键（上游数值 `ownerId`、`publishedAt`、任何未知键）原样保留。**两个重叠键的处置**：`slug` 与 `version` 两侧都写，取本机的值而不是上游的 —— 上游规定 slug 首次发布后不可变（两者本应相同），而 `version` 是「这台机器上装的是哪一版」，更新比较与详情页显示都以它为准，若让包内声明覆盖它，`existingVersion` 会开始报一个磁盘上并不存在的版本。读侧仍认 R9 形态：先拍平（`_skc` 合并进顶层、我们的 `slug`/`version` 取胜）再读，且**永不写回** `_skc`；`verifyStaged` 反过来断言暂存文件里没有它。顺带把更新链路的一次真空补上：包不自带 `_meta.json` 时，`writeMeta` 继承目标目录现有的键（否则整目录替换会把上一次留下的 `ownerId`/`publishedAt` 吃掉）。**平铺还留了一个刺，同轮一并结掉**：R7/R8 写下的 `ownerId` 装的是 handle（`indiv-ztqing`），平铺后它会被当成「上游的键」原样保留，于是文件里 `ownerId: "indiv-ztqing"` 与 `publisherId: "user_7e37093e"` 并列。窄规则按**值的形态**区分归属而不是按键名：文档是我们写的、且 `ownerId` 不是纯数字 ⇒ 丢（我们 R7/R8 的 handle 与稳定 id 都非纯数字）；纯数字 ⇒ 上游账号 id，留；整份文档不是我们的 ⇒ 规则不参与 |
| AD-10 | **元数据格式迁移与技能版本更新彻底解耦（U33）** | 用户裁决 A+C：旧形状的 `_meta.json` 由**启动时的静默迁移**改造成当前形状，绝不再借「更新技能」这条路径顺手改格式。理由：更新是可选的、可能永远不发生，而格式是每个读者都要背的分支——把格式修复绑在一次网络下载上，等于让不更新的用户永远停在旧形状；反过来，一边下包一边改元数据，也让「更新」这件事同时做两件互不相干的事。迁移的边界写死在 `lib/market/migrate.js`：**纯本地**（零网络）、**只改形态不补身份**（`version`/`slug`/`name`/`ownerHandle` 一个都不动）、**幂等**（目标与现状逐字相同就不写）、**原子**（临时文件 + rename）、**单条失败只记一行日志**（只读目录与软链按「跳过」计，缺失目录静默跳过、不改台账）。为什么要 `schemaVersion`：判断「这份文件是哪个年代写的」不能靠「看存在哪些键」猜，`_skc` / 平铺 / 缺 `ownerHandle` 三种形态互相重叠，一个显式版本号把判定变成一次相等比较。台账同样升到 `version: 2`（形状不变，读侧仍接受 1）。**`publisherId` 留空由 C 补齐**：迁移不去猜身份（猜错比空更糟），而每次检查更新都会解析出稳定 id——所以 `market/versions` 在响应之后顺手回写**空值**（只填空、不覆盖、失败不影响响应、幂等）。这也是「读路由允许写一个事实」的唯一一处，写在 `docs/contracts/market-routes.md` §3.7.1a。**台账要与文件同步（同一轮补上）**：迁移除了改文件形态，还把目录 `_meta.json` 里的 `ownerHandle`/`publisherId`/`source` 补进**空着的**台账字段——两个存储说的必须是同一件事，否则回写会按台账里那个空 handle 去匹配，一条也命不中（真机上 C 一次都没生效就是这么来的）；反过来永不成立（不从台账覆盖文件，目录才是读者扫描到的东西）。回写的匹配也改成读**磁盘上的 handle**，台账为空不算失败。 |
| AD-11 | **台账写入串行化、临时名唯一化，以及软链三层拦截里的回写这一层（U34）** | 外部评审指出三处真实缺陷，逐条修在实现里而不是文档里：① `installed.json` 的 `append`/`patch`/`remove` 与迁移的版本抬升以前各自「读—改—写」，两个并发写会各自读到旧文档、后写的那个把先写的记录抹掉——现在整段事务排进**同一条 Promise 队列**（照当时收藏存储模块的写法，排的是「读+合并+写」而不是只排写；该模块已随 L-5 退役），迁移的抬版本改走 `store.adopt()`，不再自己写文件；② `writeAtomic` 的临时名用「前缀 + pid + 毫秒」拼，同一毫秒同前缀两次 `open(...,'wx')` 会撞 `EEXIST`——加进程内自增序号与随机尾巴；③ 身份回写（`market/versions` 的副作用）漏了软链拦截：硬约束 5 要求软链技能只读三层同时拦，扫描层给事实、前端只渲染只读标、写路由返 409，而回写这条新增的写路径绕过了三层——现在与启动迁移共用 `refusalOf`（`lstat` 判软链、`not-writable` 判只读），跳过记一行日志、绝不写穿到外部目标；同时把锁 key 统一成**按目录名**的 `local:<name>`，让「回写 / 更新 / 卸载 / 迁移」对同一目录互斥（原先回写用 `source:owner:slug`，而 handle 恰恰是两边可能不一致的那个字段）。顺带两处小账：迁移与回写的临时前缀去掉前导点（否则生成 `..skc-migrate…`）；`identity.js` 里一段重复的注释删掉一份。 |
| AD-12 | **前端的提示断链、git 环境的代理、两类检查的在飞、TLS 期的连接超时（U35）** | 外部评审四条全部核实成立，四处都修在实现里：① `publisherId` 在 `src/client/model.js` 已产出、`api.js` 已接受，但 `page.jsx` 三个调用点（`askVersions`、`ensureCheck`、图标批量）都丢了它——Host 的 `pickRow` 第 1 档（稳定 id 精确匹配）因此从未在真实 UI 上触发过；现在三处都带（`iconBatch` 的条目一并带出），缓存键公式仍是不动的 `source:owner:slug`。② `lib/local/git.js` 的 `gitEnvironment()` 从零构造环境，把代理与自签 CA 变量一起丢了 ⇒ 「终端能 git clone、面板连不上」；改为白名单透传 `HTTP(S)/ALL/NO_PROXY`（大小写都认）与 `GIT_SSL_CAINFO`/`SSL_CERT_FILE`/`NODE_EXTRA_CA_CERTS`——它们是**网络可达性**，与凭据泄露无关，而能改传输方向的 `GIT_SSH*`/`GIT_PROXY_COMMAND`/`GIT_ALLOW_PROTOCOL`/`GIT_CONFIG*` 仍然一个都不进。③ `runCheck` 用同一个在飞标记管两件事：首屏批量与用户主动的单条检查，于是批量在飞时点开一行什么都不发（详情页停在「检查中」）；现在批量与单条各有标记、共享一份按 identity 的在飞集合（同一 key 绝不发第二次），单条走单条超时、不占批量预算、也不替批量收尾状态位。④ `upstream.js` 的连接超时监听 `connect`（TCP 连通）而不是 `secureConnect`（TLS 握手完成），一个接受连接却卡在握手的服务端会一路拖到总时限；现在以 `secureConnect` 为界，`connect` 只在非 TLS socket 上兜底。 |

#### 2.0 收口（未开工，先登记边界）

到 2.0 那一版，**三态兼容一起删**：`_skc` 的读侧拍平、`ownerId` 的别名读取、ISO 字符串的 `installedAt`、`ownerHandle` 缺失即「旧记录」的判定，全部退役，读侧只认 `schemaVersion: 2` 的单一形状。

前提是迁移已经跑过足够久（`1.2.0` 起每次启动都跑）。跳版用户（从 `1.1.x` 直接升到 `2.0`）由一份独立的 `migrate-v1.js` 接住：一次性、显式、和启动迁移共用 `lib/market/meta-schema.js` 的纯函数，跑完自删或留作诊断命令——**不把历史形状塞回主流程**。删兼容时同步删测试里的对应用例，避免「代码删了、断言还在」的空转。**两份 `flattenMeta`（`lib/scan.js` 与 `lib/market/meta-schema.js`）也同轮一起删——它们现在不是重复代码**：`scan.js` 是本地盘半部，按架构不 import 市场半部，合并会让本地扫描依赖整条市场链路；

## 附录 AE v1.3.0 阶段 2：双栏工作区、统一详情与原语复用（2026-12-25）

| # | 事项 | 依据 / 取舍 |
| --- | --- | --- |
| AE-1 | **已安装页签改为双栏 Master-Detail**：左 `SidebarList`（已安装→本地→内置、搜索、折叠、34px 条目、拖拽宽度持久化 `dsh.skill-panel.sidebar-width` 228–320）＋右详情屏（未选中 `WelcomePane` 两态）；默认不自动选中首项；≤767 单列、选中隐藏侧栏 + sticky 返回栏（top 53） | 对齐宿主 0.4 `MyPluginsWorkspace` / `UnifiedPluginDetail`；搜索为小写归一化子串（零正则），localStorage 全 try/catch + clamp；`useCompactViewport` 监听 `(max-width: 767px)`，跨 768 保留选中 |
| AE-2 | **统一详情复用 primitives `/client` 的 `DetailDocument` / `detailDocumentState` / `useDetailDocumentLabels` / `FailureNotice` / `useRetryNotice`**：正文直接显示、删除 `.skc_detailBodyBox` 滚动框与发丝线；右轨 260px 普通流不 sticky、`dl.skc_detailFacts` 无分割线；≤740 由 ResizeObserver 切「概述 / 版本信息」下划线页签；Hero 48 盒 + 22 标题 + 动作区 36 高 | 原语三件套+失败通知替代自造滚动与错误态；外链仅 `http/https` + `rel="noopener noreferrer"`，远程图标保持 `referrerPolicy="no-referrer"` |
| AE-3 | **删除与旧代码清理**：`row.jsx`、`skeleton.jsx`、`DetailCrumb` 与全部 `.skc_card*` / `.skc_detailPage` / `.skc_detailBodyBox` 退役；删除/卸载收进 36×36 `…` Menu（`MenuItemButton danger`），仅异常态外露危险按钮；删选中技能清空选中退欢迎态并 `detailSeqRef++` | 旧单栏卡片与面包屑不再保留；`EnableControl`/`ReadonlyTag` 收进 `detail-controls.jsx`；市场页阶段 3 再改，只把图标容器改名 `.skc_iconTile` |
| AE-4 | **版本检查加入会话内 5 分钟 TTL**：`VERSION_TTL_MS = 300000`，`needsVersions(check, now)` 复用 TTL 内答案（不持久化），`ensureVersions` 由桌面侧栏自动触发点亮更新圆点，手动刷新与重新检查强制重查；同 identity 在飞 Promise 去重 | 宿主 0.4 无 TTL，但阶段 2 要求自动点亮蓝点又不能让侧栏反复请求；TTL 仅内存、不落盘；失败在 TTL 内也视为答案 |
| AE-5 | **产物体量门禁 210000 → 215000**（阶段 2）：双栏工作区、紧凑侧栏、欢迎态与统一详情/DetailDocument 接入后实测 210736 B，顶穿旧线 | 只防「误把 react/react-dom 打进产物」的构建事故（那样会 ≥130 KB 增量），不是压体积预算；同轮更新 `test/bundle-contract.test.mjs`、`test/market-gates.test.mjs` K115/K125 与 `docs/contracts/acceptance-cases.md` 当前门禁行；上限仍只在 bundle-contract 写一次 |
| AE-6 | **字典 212 键**：新增 sidebar.* 9、welcome.* 4、detail.* 10（enable/disable/more/documentTitle/tabsLabel/tabOverview/sectionInfo/factSource/factInstallPath/factPackage/sourceLocal）等；退役 `group.*Empty`、`row.applying`、`row.open`、`detail.back`、`detail.sectionSource`、`detail.filesTruncated`、`plugin.skillsCount` | zh/en 同步、零 CJK 硬编码；`detail.*` 45 键，K115 逐处核 |

## 附录 AF v1.3.0 阶段 3：市场双视图、跨页签返回与 0.4 参考重采（2026-12-25）

| # | 事项 | 依据 / 取舍 |
| --- | --- | --- |
> AF 为历史登记，保留当时读数；现行刻度以 `docs/contracts/visual.md` / `docs/contracts/market.md` 为准。

| AF-1 | **市场双视图**：默认 `list`（0.4 Discover 行式刻度：48 槽内图 36、标题/单行描述/单行版本·来源·统计、右侧 z1 动作位），`grid` 保留原 `repeat(auto-fill,minmax(280px,1fr))` 3 列网格；两视图共享 `market-model.js`、筛选/分页/详情/确认和 `MarketCard`/`InstallAction`，只切 `data-view` 与行布局 | 视图偏好独立键 `dsh.skill-panel.market-view`（仅 `'list'\|'grid'`，默认 list，读写全 try/catch，非法回退 list）；不复制业务组件；样式刻度见 `market.md` 附录 F 与 `visual.md` A.11 |
| AF-2 | **市场工具栏对齐 0.4 Discover + 手动刷新**：`MarketFilters` 顺序为来源菜单（ghost/sm）→ 搜索框（flex1 min120，高 32）→ 排序菜单 → 刷新图标按钮（ghost/sm，aria-label + Tooltip）→ list/grid 切换（aria-pressed + Tooltip，右对齐）；分类 Pill gap 6 | 刷新由面板回调执行 `loadFirst(true)`（`marketListLoading(true)` 把 pages 归 0）+ `loadInstalled()`，不新增 store action、不删 `marketReload` 的既有裁决；保留 keyword/filters/sort，切走再回 `pages>0` 仍不自动重取 |
| AF-3 | **市场已安装 / 已是最新动作跨页签**：`InstallAction` 在有 `onOpenInstalled` 时渲染可点 `ghost/sm`，`aria-label` 为 `market.openInstalled`；点击切到已安装并打开同技能详情（桌面右侧直接加载，≤767 进详情屏）；原子 action `openDetailFromMarket(row)` 写 `tab/detailOrigin/detail/pluginDetail`，`detailOrigin` 非持久 | 返回市场用 `closeDetail()` + `setTab('market')`，保留市场 keyword/filters/items/pages/cursors/scrollTop；桌面已安装详情顶部 `.skc_detailBack`，紧凑态 `.skc_mobileBar` 文案改 `market.detailBack`；普通进入/切页签/删除清 origin |
| AF-4 | **市场详情原语化**：概览改走 primitives `DetailDocument` / `detailDocumentState` / `useDetailDocumentLabels`，外层 `MarkdownBoundary` 兜底；加载为骨架、失败 `FailureNotice` + `useRetryNotice`，删除旧 `.skc_marketFailure` 与重复发丝线；`.skc_marketDetailDocument` 摊平内部滚动 | 与已安装详情共用同一正文管线与失败原语，不造第二套 sanitizer；样式断言见 `test/market-phase3.test.mjs` |
| AF-5 | **体量门禁 215000 → 225000 与字典 216 键**：阶段3 产物实测 220361 B，顶穿 215000；新增 `market.refresh` / `market.viewList` / `market.viewGrid` / `market.openInstalled` 四键（zh/en 同轮） | 同 AE-5 口径只防误打包 React，不是压字节预算；同轮更新 `test/bundle-contract.test.mjs`、`test/market-gates.test.mjs` K115/K125、`test/view-skill-dialogs.test.mjs` K148、`test/styles.test.mjs` K136 与 `acceptance-cases.md` |
| AF-6 | **参考整份重采**：`docs/reference/host-plugin-page.md` 按本机 0.4.0-alpha.1 asar 重写（整包 248 513 279 B；52px 单行 sticky 页头、双栏 workspace、统一详情、ui-plugin-market Discover 读数与稳定钩子） | 采集方式为 node 读 asar（`scripts/asar-read.mjs`）+ 源码 CSS 声明值，未另起真机像素复量；0.3 旧读数不保留；K115 已改为新事实断言 |
| AF-7 | **v1.3.0 UI 与宿主 0.4 精修批 + 体量门禁 225000 → 230000 / 字典 217 键**：精修产物 223603 B 顶穿 225000（同 AE-5/AF-5 口径：只防误打包 React，不是压字节预算）；新增 `market.sortPrefix` 一键（zh/en 同轮）；「我的 / 发现」文案、图标 48 框全幅铺满、启用态 primary 判定、版本卡与弹窗宽度按用途区分一并落地 | 同轮更新 `test/bundle-contract.test.mjs`、`test/market-gates.test.mjs` K115/K125、`test/view-skill-dialogs.test.mjs` K148、`test/styles.test.mjs` K136 与 `acceptance-cases.md`；视觉与文案契约同步见 `visual.md`、`installed-detail.md`、`client.md`、`market.md` |
| AF-8 | **v1.3.0 UI 精修批 2**：产物 225571 B 仍在 230000 上限内（沿用 AE-5/AF-5/AF-7 只防误打包 React 的口径，不抬档）；新增 `detail.factRepo` 一键、退役 `detail.viewRepo`（zh/en 217 键）、`.skc_detailRecheck` 一类（190 类）；消除左右 48px 白边与顶栏通栏灰线、桌面详情独立滚动并回顶、侧栏图标 18px 与分组刻度、无框欢迎态插画 | 同轮更新 `test/styles.test.mjs` K136、`test/market-gates.test.mjs` K115/K125、`test/view-skill-dialogs.test.mjs` K148、`test/bundle-contract.test.mjs` 与 `acceptance-cases.md`；视觉与文案契约同步见 `visual.md`、`visual-row.md`、`installed-detail.md`、`client.md` |
| AF-9 | **v1.3.0 宿主 0.4 对齐终版精修**：产物 229729 B 仍在 230000 上限内（沿用 AE-5/AF-5/AF-7 只防误打包 React 的口径，不抬档）；字典 217 键（退役 `detail.viewRepo`）、`skc_` 类 192 个（新增 `marketSourceSelect` / `detailCheckedAt` / `callCallName`）；模块级 store 增加会话内详情缓存与侧栏/详情滚动偏移，重复点击已读技能不回 loading、切对话回来原位恢复；「包含的技能」换宿主 Switch、恢复顶栏底线与重新检查刷新图标、清理「技能市场/市场」旧文案 | 同轮更新 `test/styles.test.mjs`、`test/market-gates.test.mjs`、`test/view-skill-dialogs.test.mjs`、`test/state.test.mjs`、`test/workspace-phase2.test.mjs`、`test/view-plugin-detail.test.mjs`、`test/view-installed-detail.test.mjs`、`test/view-skeleton.test.mjs`、`test/market-view.test.mjs`、`test/bundle-contract.test.mjs` 与 `acceptance-cases.md`；视觉与文案契约同步见 `visual.md`、`visual-row.md`、`installed-detail.md`、`client.md`、`market-routes.md` |

## 验收

每条登记都必须能指出来源（PRD 原文 / 宿主读数 / 队长决策 / 测试用例），没有一条是「因为我觉得」。登记与实现不符时，先改实现或先改登记，不允许两边并存。
