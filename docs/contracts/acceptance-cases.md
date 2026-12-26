# 各轮用例编号（K28–K184）

> 类型：契约
> 读者：写测试头注、要核「每个 K 号归哪一轮、落在哪个测试」的人
> 真源：`test/**/*.test.mjs` 的头注与实际断言；分层与编号规则在 `docs/contracts/acceptance.md` D.1–D.4
> 更新触发：新增用例或退役编号时同步改本文件；编号只增不复用
> 规模上限：300

## 范围

用例编号与落点索引。断言细节与夹具以测试文件为唯一真源；L4 真机判据保留在 `docs/contracts/acceptance.md` 的真机清单。
K33 / K58 / K60 / K75 / K76 / K77 / K80 / K85 已退役；K50 / K51 / K109 为真机抽查，不进 `npm test`。

## 条款

### 附录 D 用例族（K28–K184）

编号只增不复用；改判据改测试与用例目标，不改号。

#### D.5 市场轮用例编号（K28–K61）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K28** | 市场页签挂载 | L3 · `test/client/view-page.test.mjs` |
| **K29** | 查询白名单与游标 | L1 · `test/unit/market-query.test.mjs` |
| **K30** | 错误码 → 状态表 | L1 · `test/unit/market-errors.test.mjs` |
| **K31** | 归一化与「缺 = null」 | L1 · `test/unit/market-normalize.test.mjs` |
| **K32** | 包内路径闸 | L1 · `test/unit/names.test.mjs` |
| **K33** | ZIP 读取器 | 退役 · 无落点 |
| **K34** | 安装链路十四阶段 | L2 · `test/unit/market-install.test.mjs` |
| **K35** | 五条路由的围栏 | L2 · `test/routes/market-routes.test.mjs` |
| **K36** | 四条数据路由的参数围栏与信封 | L2 · `test/routes/market-routes.test.mjs` |
| **K37** | 市场纯函数 | L1 · `test/client/market-model.test.mjs` |
| **K38** | 市场首屏与卡片（含陈旧结果） | L1 + L3 · `test/client/market-view.test.mjs` + `test/client/state.test.mjs` |
| **K39** | 内嵌详情与确认弹窗 | L3 · `test/client/market-view.test.mjs` |
| **K40** | 三道门禁与市场刻度 | 门禁 · `test/contracts/market-gates.test.mjs` |
| **K41** | 三条「不许再犯」+ 上游 origin 的边界 | 门禁 · `test/contracts/market-gates.test.mjs` |
| **K42** | 源注册表与装配 | L1 · `test/unit/market-sources.test.mjs` |
| **K43** | 上游出口与 302 白名单 | L1 · `test/unit/market-upstream.test.mjs` |
| **K44** | 客户端 api 六个市场方法（含 `marketIcons`，批量的语义细节见 K57；本地收藏写路由已全链路退役） | L1 · `test/client/api.test.mjs` |
| **K45** | store 的 market 子状态与全部 market action（清单是闭集，写死在用例里） | L1 · `test/client/state.test.mjs` |
| **K46** | 安装成功复用浮层座位 | L3 · `test/client/view-toast.test.mjs` |
| **K47** | 详情往返不丢已加载页数 | L3 · `test/client/market-view.test.mjs` |
| **K48** | 已安装页签零回归 | L3 · `test/client/market-view.test.mjs` |
| **K49** | 市场页头工具条整行 hidden；store 无 `marketReload`；市场工具栏刷新走面板回调 | 页头 `.skc_toolbar` 整行 `hidden`（工具条只服务已安装）；市场工具栏含刷新 `ghost/sm`（手动作第一页重取 + installed 重读，不离开市场、不丢查询），没有页头状态句 / 可见 `updatesNote`；`store.actions` 无 `marketReload`；切走再回 `pages>0` 仍不自动重取；「重试」与搜索/筛选驱动照旧 |
| **K50** | 真机：当前范围卡片与深浅色令牌全部解析 | L4 · 真机抽查（不进 `npm test`） |
| **K51** | 真机：装一个真实技能 + 断网降级（确认弹窗→落盘→台账→刷新可见；黑洞上游后「发现」报错而「我的」照常） | L4 · 真机抽查（不进 `npm test`） |
| **K52** | 市场头像三态（`MarketIcon`） | L3 · `test/client/market-view.test.mjs` |
| **K53** | 分类计数（chips 的数字从哪来） | L1 + L2 · `test/unit/market-counts.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K54** | chips 数量与格式（后缀跟界面语言） | L1 + L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` |
| **K55** | 单范围：默认「所有来源」、菜单三项、一次仍只问一个范围 | L1 + L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` |
| **K56** | 图标在 48 框内全幅铺满（object-fit: cover） | L3 + L4 · `test/client/market-view.test.mjs` + 真机专项 |
| **K57** | ClawHub 图标：列表零额外请求 + 批量补齐 | L3 + L2 · `test/unit/market-icons.test.mjs` + `test/unit/market-icons-names.test.mjs` |
| **K58** | Lucide 图标代理（第 10 条 exact） | 退役 · 无落点 |
| **K59** | 六组色板不随主题走 | L1 + 门禁 · `test/client/avatar.test.mjs` |
| **K60** | `clawhub-icon` 代理（第 12 条 exact） | 退役 · 无落点 |
| **K61** | 客户端渐进补齐（先字母后换图） | L1 · `test/client/market-icons-client.test.mjs` |

#### D.6 已安装行图标与标题用例编号（K62–K74）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K62** | 身份透出：`ScanCandidate.upstream` | L2 · `test/unit/scan-upstream.test.mjs` |
| **K63** | R1–R7 判据零回归 | L1 · `test/unit/classify-upstream.test.mjs` |
| **K64** | `POST icons` 收 per-item source | L2 · `test/routes/market-routes.test.mjs` |
| **K65** | SkillHub `icons()` | L1 · `test/unit/market-icons-skillhub.test.mjs` |
| **K66** | 单源失败不连坐 | L2 · `test/routes/market-routes.test.mjs` |
| **K67** | `iconBatch` 选择器 | L1 · `test/client/market-icons-batch.test.mjs` |
| **K68** | 图标瓦片三态与容器 | L3 · `test/client/view-icon-tile.test.mjs` |
| **K69** | 图标播种（`iconSeeds` / `marketIconsSeeded`） | L1 · `test/client/market-icons-client.test.mjs` |
| **K70** | 瓦片任何一帧都不空 | L3 · `test/client/view-icon-tile.test.mjs` |
| **K71** | `names` 契约（两源同形） | L1 · `test/unit/market-icons-names.test.mjs` |
| **K72** | 标题优先级 `rowTitleOf` | L1 · `test/client/market-names.test.mjs` |
| **K73** | 嵌套 `metadata.displayName` | L1 · `test/unit/frontmatter.test.mjs` |
| **K74** | 侧栏行标题渲染 | L3 · `test/client/view-row.test.mjs` |

#### D.7 更新检测与覆盖安装用例编号（K116–K125、K172、K174–K180）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K75** | 收藏 store（原收藏存储模块） | 退役 · 无落点（原 test/market-favorites.test.mjs） |
| **K76** | `POST market/favorite`（原第 13 条 exact 路由） | 退役 · 无落点（原 `test/routes/market-routes.test.mjs`） |
| **K77** | `bootstrap` 的 `favorites` / `favoritesOk` | 退役 · 无落点（原 `test/routes/market-routes.test.mjs`） |
| **K78** | `saves` / `score` 的两源取数与缺值口径 | L1 · `test/unit/market-normalize.test.mjs` |
| **K79** | 卡片结构与三段刻度 | L1 + L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` |
| **K80** | 收藏的乐观翻转与代次防乱序 | 退役 · 无落点（原 `test/client/state.test.mjs`） |
| **K81** | 点击层级门禁（一个动作位） | 门禁 · `test/contracts/market-gates.test.mjs` |
| **K82** | `tags` 的两源取数与归一化 | L1 · `test/unit/market-normalize.test.mjs` |
| **K83** | 标签行渲染与刻度 | L3 + 门禁 · `test/client/market-view.test.mjs` + `test/contracts/market-gates.test.mjs` |
| **K84** | 卡片新结构：头部两行块 + 单一动作位 + 三段新顺序 | L3 + 门禁 · `test/client/market-view.test.mjs` + `test/contracts/market-gates.test.mjs` |
| **K85** | 原「撤掉客户端收藏、保住后端」负向门禁 | 退役 · 无落点（原 `test/contracts/market-gates.test.mjs`） |
| **K86** | 镜像条目的归一化与身份兜底 | L1 · `test/unit/market-normalize.test.mjs` |
| **K87** | 镜像分页、游标与末页判定 | L2 · `test/unit/market-sources.test.mjs` |
| **K88** | 单源边界：目录 / 详情 / 安装包全部只走 `api.skillhub.cn` | L2 · `test/unit/market-clawhub-mirror.test.mjs` |
| **K89** | 图标管道与分类开关不回归（负向门禁） | 门禁 · `test/contracts/market-gates.test.mjs` |
| **K90** | 镜像包的完整性闸（`E_PACKAGE_INVALID` 全表） | L2 · `test/unit/market-clawhub-mirror.test.mjs` |
| **K91** | `fetchFile` 的 302 白名单与失败面 | L2 · `test/unit/market-clawhub-mirror.test.mjs` |
| **K92** | `icons()` 的双匹配、并发、缓存与降级 | L2 · `test/unit/market-clawhub-mirror.test.mjs` |
| **K93** | 单源退场（负向门禁） | 门禁 · `test/contracts/market-gates.test.mjs` |
| **K94** | 范围轴：`source` 的缺省与映射 | L1/L2 · `test/unit/market-query.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K95** | 身份轴：按行折叠与键空间 | L1 · `test/unit/market-normalize.test.mjs` |
| **K96** | 按 scope 的计数与缓存 | L2 · `test/unit/market-counts.test.mjs` |
| **K97** | 排序四项与映射 | L1 · `test/unit/market-query.test.mjs` |
| **K98** | 客户端：三个 scope + 四个排序 | L1/L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` + `test/client/state.test.mjs` |
| **K99** | 搜索框：× 在框内、清空即提交、IME 不误提交 | L3 · `test/client/market-search.test.mjs` |
| **K100** | 工具栏恒三子元素；加载更多提示在列表底部 | L3 · `test/client/market-view.test.mjs` |
| **K101** | 市场重取期间不换骨架、不插尾部占位卡 | L3 · `test/client/market-view.test.mjs` |
| **K102** | 追加下一页仍画尾部 3 张占位卡与「加载更多」行（不许回退） | L3 · `test/client/market-view.test.mjs` |
| **K103** | 重取与追加互斥：任何一刻 `role="status"` 最多一条 | L3 · `test/client/market-view.test.mjs` |
| **K104** | 搜索重取（关键词落定）期间同样只留旧列表 | L3 · `test/client/market-view.test.mjs` |
| **K105** | 切筛选（来源 / 分类 / 排序）保留列表、只清分页 | L1 · `test/client/state.test.mjs` |
| **K106** | 换来源的等待期不换骨架、不插尾部占位；答案落地整表替换 | L3 · `test/client/market-view.test.mjs` |
| **K107** | 换来源时 chips 行只有一行：旧数字就地换新，不叠占位行 | L3 · `test/client/market-view.test.mjs` |
| **K108** | 落点键（`source\|category\|sort\|keyword`）只被筛选与搜索改动 | L1 · `test/client/state.test.mjs` |
| **K109** | 真机：描述三行盒高 ≤60px、三处间距 8px、卡高 198/200（DPR 成对）、三段左沿逐卡相等 | L4 · 真机抽查（不进 `npm test`） |
| **K110** | 侧栏条目可点、滚动容器与 0.4 对齐 | L3 + 门禁 · `test/client/view-row.test.mjs` + `test/client/styles.test.mjs` |
| **K111** | 详情就地替换、返回不重拉、跨页签存活、刷新关详情 | L1 · `test/client/state.test.mjs` + `test/client/view-page.test.mjs` |
| **K112** | 统一详情正文与截断 | L3 · `test/client/view-installed-detail.test.mjs` |
| **K113** | 详情三态与失败重试 | L3 · `test/client/view-installed-detail.test.mjs` |
| **K114** | 版本 Tag | L3 · `test/client/view-installed-detail.test.mjs` |
| **K115** | 契约自洽门禁（路由表、码表、宿主参考重采、视觉令牌与产物/字典门禁同步） | 门禁 · `test/contracts/market-gates.test.mjs` + `test/contracts/bundle-contract.test.mjs` + `npm run check` |
| **K116** | `versions()` 适配器（§7.10） | L1 · `test/unit/market-sources.test.mjs` |
| **K117** | `market/versions` 路由（§3.7.1 #15） | L2 · `test/routes/market-routes.test.mjs` |
| **K118** | 版本检查的移植口径（宿主 1:1 + 会话内 TTL） | L1 + L3 · `test/client/model.test.mjs` + `test/client/view-page.test.mjs` + `test/client/workspace-phase2.test.mjs` |
| **K119** | 0.4 页头无可见更新提示 | L3 · `test/client/view-page.test.mjs` |
| **K120** | 版本区块五态（右轨普通流） | L3 · `test/client/view-installed-detail.test.mjs` |
| **K121** | 新版本展开列表 | L3 · `test/client/view-installed-detail.test.mjs` |
| **K122** | 更新按钮与确认弹窗 | L3 · `test/client/view-installed-detail.test.mjs` + `test/client/view-skill-dialogs.test.mjs` |
| **K123** | 更新成功与启用状态往返 | L1/L2 · `test/unit/market-install.test.mjs` + `test/client/model.test.mjs` |
| **K124** | 回滚四路与不变式 | L2 · `test/unit/market-install.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K125** | 门禁同步（路由表、字典键集、§8.6 单码行、产物上限与两份文档门禁同轮绿） | 门禁 · `test/contracts/market-gates.test.mjs` + `test/contracts/bundle-contract.test.mjs` |
| **K172** | `_meta.json` 的「只补不改」：一层平铺，我们只写八个键（`schemaVersion: 2` 领头） | L1 · `test/unit/market-install.test.mjs` |
| **K174** | `installedAt` 的形状：写侧只出一种（epoch 毫秒），读侧三态容忍 | L1 · `test/unit/market-install.test.mjs` |
| **K175** | 平铺回退的两个真空：`_skc` 迁移与无 meta 包的键继承 | L1 · `test/unit/market-install.test.mjs` |
| **K176** | 启动静默迁移 + 检查更新时顺手补空身份 | L1 + L2 · `test/unit/market-migrate.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K177** | 写入路径的并发与围栏（评审修复的验收） | L1 + L2 · `test/unit/market-concurrency.test.mjs` + `test/routes/market-routes.test.mjs` + `test/unit/scan-upstream.test.mjs` |
| **K178** | 评审四条修复 + 产物闸抬档（在飞拆分、git 环境白名单、TLS 超时锚点、publisherId 断链、两段式失败文案） | L1 + L2 + L3 · `test/client/market-check-flight.test.mjs` + `test/unit/local-git.test.mjs` + `test/unit/market-upstream.test.mjs` + `test/client/model.test.mjs` |
| **K179** | 刷新进度：按钮短计数 + 视觉隐藏播报（0.4 同形） | L1 + L3 · test/client/view-page.test.mjs |
| **K180** | 刷新是一个原子轮次：整轮 disabled/aria-busy，进行中再点无效，结束才恢复 | L3 · test/client/view-page.test.mjs |

#### D.8 添加/卸载技能用例编号（K126–K137、K169、K183–K184）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K126** | 添加侧的纯判据（`lib/local/rules.js`） | L1 · test/unit/local-rules.test.mjs |
| **K127** | 添加路由 S0–S5 | L2 · test/routes/local-routes.test.mjs |
| **K128** | 同名与影子 | L2 · test/routes/local-routes.test.mjs |
| **K129** | 添加落盘与不变式 | L2 · test/routes/local-routes.test.mjs |
| **K130** | 源目录清点与包内软链 | L2 · test/routes/local-routes.test.mjs |
| **K131** | 卸载路由 D0–D7 | L2 · test/routes/local-routes.test.mjs |
| **K132** | 卸载成功与台账 | L2 · test/routes/local-routes.test.mjs |
| **K133** | 详情动作组与删除入口 | L3 · `test/client/view-installed-detail.test.mjs` + `test/client/view-skill-dialogs.test.mjs` |
| **K134** | 添加弹窗三态 | L3 · test/client/view-skill-dialogs.test.mjs |
| **K135** | 卸载确认与结局 | L3/L1 · `test/client/view-installed-detail.test.mjs` + `test/client/state.test.mjs` |
| **K136** | 门禁同步（路由与码表、字典、产物上限、样式刻度与文档门禁同轮绿） | 门禁 · `test/contracts/market-gates.test.mjs` + `test/client/styles.test.mjs` |
| **K137** | 0.4 页头只有隐藏播报（旧可见状态位退役） | L3 · `test/client/view-page.test.mjs` |
| **K169** | `.skc_detailDanger` 与宿主 danger 等价（几何交给 primitive） | L1 · `test/client/styles.test.mjs` + `test/client/view-installed-detail.test.mjs` |
| **K183** | 绝对路径添加落入 local 组 | L2 · `test/routes/local-routes.test.mjs` + `test/unit/local-git.test.mjs` |
| **K184** | 存量 `source:'local'` 归位与已安装视图去污 | L1 + L2 · `test/unit/ledger.test.mjs` + `test/routes/market-routes.test.mjs` + `test/routes/local-routes.test.mjs` |

#### D.9 GitHub 添加用例编号（K138–K147）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K138** | 分类器：path 形态零回归 | L1 |
| **K139** | 分类器：接受面（宿主那一列是它自己 `parseInstallSpec` 跑出来的） | L1 |
| **K140** | 分类器：认不出 ⇒ `E_GIT_SPEC_INVALID`（400） | L1 |
| **K141** | 分类器：形态对但不在支持面 ⇒ `E_GIT_NOT_SUPPORTED`（400） | L1 |
| **K142** | G3 克隆：四条失败映射 + 加固 + 清理 | L2 |
| **K143** | G4/G5 定位三级与多候选 | L2 |
| **K144** | G6–G9：复用 S5–S9，一处不改 | L2 |
| **K145** | G10–G12 与台账 / 白名单 | L2 |
| **K146** | 出参形状与两种形态同构 | L2 |
| **K147** | L3 渲染：弹窗增量 | L3 |

#### D.10 添加菜单两项（K148）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K148** | chevron 菜单：两项、`MenuItemButton`、Creator 入口与降级 | L3 · `test/client/view-skill-dialogs.test.mjs` + `test/client/styles.test.mjs`；⑧ **添加进行中菜单锚点不禁用**：chevron 的 `disabled` 只跟「列表还没到手」（`state.payload === null`），不含 `addBusy`——primitives 的 `refocusAnchor` 会跳过 disabled 的 trigger，锚点一旦禁用，关菜单时焦点会掉到 body；忙碌只由主按钮的 `aria-busy` 表达（源码断言，把 `addBusy` 加回锚点即红） |

#### D.11 市场卡片描述取值链（K149）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K149** | 描述本地化优先、原文兜底（列表 / 详情两条链） | L1 · `test/unit/market-normalize.test.mjs` |

#### D.12 市场卡片署名取值链（K150）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K150** | 署名四级回落（列表 `ownerName` / 详情 `owner.displayName`） | L1 · `test/unit/market-normalize.test.mjs` |

#### D.13 市场概览的中文译本通道（K151）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K151** | 概览读中文译本、安装只装原文 | L1/L2 · `test/unit/market-overview-lang.test.mjs` |

#### D.14 宿主代际的兼容判据（K152–K155）与真机冒烟 H5–H8

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K152** | asar 数据区起点 = `8 + u32@4`（4 字节对齐），不是 `16 + jsonLength` | L2 · `test/unit/asar-read.test.mjs` |
| **K153** | 十五条 exact 路由逐条显式 `auth: 'anonymous'` | L1 · `test/routes/routes-auth.test.mjs` |
| **K154** | 传给 primitive 的 `skc_` 类：构建期把 18 个原语类选择器自动双写（`.skc_x.skc_x`） | L1 · `test/client/styles.test.mjs` |
| **K155** | git-less 兜底分支不读 test/.build/，也不许变成全盲 | L2 · `test/contracts/docs-gate.test.mjs` |

#### D.15 英文界面分类名与详情短稿（K156–K160）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K156** | 分类名按语言取槽：`en` 取 `nameEn`、其余取 `name`、两列都空取 `key` | L1 + L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` + `test/client/client-entry.test.mjs` |
| **K157** | `hasOverview:true` ⇒ 多次请求，`overview` 等于短稿正文 | L1 · `test/unit/market-overview-short.test.mjs` |
| **K158** | 短稿 `url` 不在白名单 ⇒ 一次都不去取，回落 `SKILL.md` | L1 · `test/unit/market-overview-short.test.mjs` |
| **K159** | `/overview` 404 ⇒ 回落现有链路，不抛错 | L1 · `test/unit/market-overview-short.test.mjs` |
| **K160** | `hasOverview:false` ⇒ 与原链路逐字相同 | L1 · `test/unit/market-overview-short.test.mjs` |

#### D.16 市场页「已装 ⇒ 更新」入口（K161）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K161** | 台账命中 ⇒ 卡面按版本分档，确认后只走 #16 | L1 + L3 · `test/client/market-model.test.mjs` + `test/client/market-view.test.mjs` + `test/client/state.test.mjs` |

#### D.17 行内更新提示与上游身份漂移（K162–K168、K170–K173、K181）

| ID | 目标 | 层 / 落点 |
| --- | --- | --- |
| **K162** | 行内可更新圆点 | L3 · `test/client/view-row.test.mjs` + `test/client/styles.test.mjs` |
| **K163** | 漂移端到端：认领 → 弹窗「作者 A → B」→ 更新 → 换名落盘 → 转最新 | L2 + L3 · `test/routes/market-routes.test.mjs` + `test/client/market-view.test.mjs` |
| **K164** | 判据反向：`slug` / `source` 不等 ⇒ 409 且磁盘一格不动 | L2 · `test/routes/market-routes.test.mjs` |
| **K165** | 读侧兜底：严格失败才发生，解析不到仍失败，10 分钟内不重复打上游 | L1 · `test/unit/market-drift.test.mjs` |
| **K166** | 护栏：新包声明名合规但不属于本机 ⇒ 422 `E_SKILL_NAME_MISMATCH` | L2 · `test/unit/market-install.test.mjs` |
| **K167** | 判据纯函数：`identityKeyOf` / `slugKeyOf` / `sameSkill` / `pickRow` | L1 · `test/unit/market-identity.test.mjs` |
| **K168** | 详情头状态与更新态 | L3 · `test/client/view-installed-detail.test.mjs` |
| **K170** | 稳定 id 档：用发布者 id（`namespace.displayName`）认出改名后的同一技能 | L1 + L2 · `test/unit/market-identity.test.mjs` + `test/unit/market-drift.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K171** | `(publisherId, slug)` 身份与三态（A 老 / B 新 / C 半） | L1 + L2 + L3 · `test/unit/market-identity.test.mjs` + `test/routes/market-routes.test.mjs` + `test/unit/market-install.test.mjs` + `test/client/market-model.test.mjs` |
| **K173** | 两种 id 空间不许混：我们的叫 `publisherId`，上游顶层的 `ownerId` 只读 | L1 + L2 · `test/unit/market-install.test.mjs` + `test/unit/scan-upstream.test.mjs` + `test/routes/market-routes.test.mjs` |
| **K181** | 收藏全链路下线（负向门禁） | 门禁 · `test/contracts/market-gates.test.mjs` |

## 验收

每个 `| **Knnn** |` 行都要有测试落点：`npm run check:docs` 的 R14 双向核对测试标题首号与契约用例行，退役与真机项走豁免集。逐轮用例族见上表；分层、夹具与编号规则见 `docs/contracts/acceptance.md`。
