# AGENTS.md — dsh-skill-panel 维护者开工地图

只写「不写就会返工」的。契约细节在 `docs/contracts/*.md`（真源），本文件不复述；想知道「哪个文件是什么」看 `docs/contracts/file-map.md`。

## 命令

```bash
npm run build        # src/client/** → client.js（esbuild，产物入库）
npm run check:i18n   # zh/en 键集一致 + 入口键存在 + lib/ 与 src/ 无 CJK 字面量
npm run check:client # 重打一次与 client.js 逐字节比对 + 装载形状 + exports["./client"]
npm run check:docs   # 文档门禁 R1–R14：白名单/头注/章节/锚点/引用/零行号/体量/用例落点（自测见 test/docs-gate）
npm run check:board  # 看板格式与依据锚点（无 .agents/work/ 时跳过）
npm run check:syntax # 递归 node --check：lib 全部子目录 + 根 index.js/client.js + scripts/*.mjs（.jsx/.ts/.tsx 由 check:client 的 esbuild 与 check:types 守）
npm run check:arch   # 零依赖架构门禁：src/client/host-shell 与 domains 三条机械规则（支持 --root 临时树自测）
npm run check:types  # 两段 tsc：tsconfig.lib.json（include 显式 15 个已纳管文件，checkJs，无 @ts-nocheck）&& tsconfig.client.json（src/client 全量 TS，allowJs:false，新前端写 .ts/.tsx，TS 面 strict + noUncheckedIndexedAccess；0 error）
npm run check:docs:standards   # 标准文档门禁：dev-docs-standards 的 vendored 副本，已并入 npm run check（G14 清零后启用），升级方式见脚本头注
npm run check        # 共九门：i18n / client / docs / docs:standards / hosts / board / syntax / arch / types（check:hosts 守宿主声明与 scripts/hosts.mjs 一致）
npm run sync:host-tokens # 由 docs/reference/host-baseline.json 生成 src/client/host-shell/tokens.css（生成物不手改，--check 只校验；不接进 check）
npm test             # node scripts/run-tests.mjs 递归 test/**/*.test.mjs（四栏 unit/client/routes/contracts，跳过点目录/node_modules/fixtures，POSIX 排序；--import 预载 TS/CSS/primitives loader；Node 20.6+ 跨平台稳定；测试由 QA 维护）；真机冒烟另跑 npm run test:compat [-- --host <ver>]，隔离 DSH_HOME 起实例，不进本地门禁；npm run test:coverage 同一入口 + Node 原生 --experimental-test-coverage（只出报告、不设阈值、不进 check）
git tag v<version> && git push origin v<version>   # 正式发布只有这条路：push v* tag 触发 .github/workflows/publish.yml（npm 可信发布 / OIDC，无长期 token；prepublishOnly 自带 check+test+check-version，CI 里别重复跑；末尾一步顺带用 `scripts/release-body.mjs` 从 `docs/releases/` 下与 tag 同名的正文生成建 GitHub Release——漏了就用同一条命令手工补 `gh release create`，正文体例见 `docs/standards/release-doc-standard.md`）；本地 `npm publish` 降为应急且不受支持（仍需一次性 bypass token：2FA 绑通行密钥、CLI 的 --otp 只吃 TOTP，token 不进仓库、不进对话）；换宿主代际不再对旧代际版本执行 `npm deprecate`（Z-14 已废止）：代际隔离由 `engines.dsh` 与 `peerDependencies` 硬闸 + README / CHANGELOG / Release 的旧宿主安装指引承担，`npm deprecate` 仅保留给存在严重缺陷或完全不可用的特定版本
```

## 文档地图

| 想知道什么 | 看哪份 | 编号 / 注意 |
| --- | --- | --- |
| 为什么这样接（接线、构建、数据源、视觉策略） | `docs/contracts/architecture.md` | §1 |
| 东西在哪、引了谁（文件清单、依赖包、市场半部文件） | `docs/contracts/file-map.md` | §2 §6 附录 G |
| 类型与判据（本地 / 市场） | `docs/contracts/data-model.md`、`docs/contracts/market-data.md` | §3.1 §3.2 / §3.8 |
| 路由与错误码（本地 / 市场） | `docs/contracts/routes.md`、`docs/contracts/market-routes.md` | §3.2.6 §3.3 §3.4 §8.1 / §3.7 §8.6 |
| 市场面（源适配器、数据流、刻度、安装链路） | `docs/contracts/market.md`、`docs/contracts/market-install.md` | §7 附录 F / §3.7.4 §7.11 |
| 前端（组件、状态机、命名、i18n、纯逻辑、已安装详情页） | `docs/contracts/client.md`、`docs/contracts/installed-detail.md` | §3.2.5 §3.5 §3.6 §3.9 §3.10 §8.2–§8.5 |
| 调用流程（读侧 / 写侧）与未定事项 | `docs/contracts/flows.md`、`docs/contracts/flows-write.md` | §4 §5 / §4.6–§4.9 |
| 视觉刻度（页面级 / 行级） | `docs/contracts/visual.md`、`docs/contracts/visual-row.md` | A.1–A.4 A.7–A.9 / A.5 A.6 |
| 验收（分层与编号规则 / 各轮用例族，K1 起只增不复用） | `docs/contracts/acceptance.md`、`docs/contracts/acceptance-cases.md` | D.1–D.4 与真机项 / D.5–D.16 |
| 决策登记（偏离 / 更正 / 假设；头注为「类型：规范」，因被源码与测试大量引用而留在本目录） | `docs/contracts/decisions.md` | 附录 B–AA |
| 宿主支持面（区间、验证面、换代纪律、历次移动） | `docs/contracts/host-support.md` | §12（Z-1–Z-19 的编号在这张表里保留，Z-14 已废止） |
| 宿主「插件」页长什么样（外部形状、稳定钩子、几何） | `docs/reference/host-plugin-page.md` | 带采集日期；宿主升级后整份重采（例外：能用字节级 diff 证明某节形状未变时只重采指针，须在正文 1.2 写明依据），不在旧值上打补丁 |
| 使用者能感知什么、升级要注意什么 | `README.md`、`README.en.md`、`CHANGELOG.md`、`docs/releases/` | 只写使用者视角；README 由用户本人维护、改写先问；体例分别见 `docs/standards/readme-standard.md`、`docs/standards/changelog-standard.md`、`docs/standards/release-doc-standard.md`（tag ↔ 文档硬闸登记在 `docs/contracts/decisions.md` 附录 W-4） |
| 过去是什么、为什么这么定；现在卡在哪 | `git log`（`git log -S`）；本地看板（见 `scripts/check-board.mjs`） | 仓库里没有 `archive/`，历史交 git；看板列约定在文件头，过程产物在 wip/ 与 scratch/，不入库 |

编号分区：**契约文档**里 `§x.y` 与 `附录 X.n` 在全仓库唯一，正文里看到编号就按上表定位；三份写作体例另用 `§9–§11` 的独立编号，契约续编从 `§12` 起（`docs/contracts/host-support.md`）。编号同时是 `test/**/*.test.mjs` 头注的锚点（K 号只增不复用），**不许重排或复用**（K33 / K58 / K60 / K75 / K76 / K77 / K80 / K85 已退役，号不复用）。

**新知识写哪**：可 grep 的断言 → 契约；不能做错的事 → 本文件「硬约束」；用户可感知的变化 → `CHANGELOG`；还没做的事 → 看板；**没定型的探索结论**才进项目记忆。文档里不放过程（PRD、测试报告、设计图）——已移出，见 commit `a8141eb`。

## 硬约束（改错就是返工）

1. **不要手改 `client.js`**：它由 `npm run build` 生成，`npm run check:client` 会逐字节比对。
   改了源码必须重新 build 并提交产物，否则真机装的还是旧代码。`src/client/styles.ts` 只拼装 `host-shell/tokens.css`、`host-shell/layout.css`、`shared/feature.css` 三份真实 CSS（构建与测试加载器把 `.css` 当文本导入并做原语类双写），不要再写回模板字符串；
   注释**不进**产物（`minifyWhitespace` 连注释一起剥、`legalComments: 'none'`），`src/client/**` 的注释只留「为什么不能改」，为可读不为体积。`locale/*.json` 也是构建输入（esbuild 内联）：改文案键必须重新 build，否则 `check:client` 红——`meta` 块被 `uiDictionary()` 滤掉，但字节仍进产物。
2. **不要在 `lib/**` 或 `src/client/**` 写中文**（注释也不行）：`check:i18n` 直接 exit 1。
   界面文案一律进 `locale/*.json`，代码里只出现键名。
3. **入口名与插件名都只在 `locale/*.json` 里改**（`panel.label` = 侧栏行标题，`meta.title` = 插件名，**两键可独立取值**：侧栏 `技能`/`Skills`，插件名 `技能面板`/`Skill Panel`），代码零改动。
4. **不写同名 `--dsw-*` 变量**，不引第二套样式系统。宿主类名是构建哈希，不许出现在选择器里；页骨架用 `skc_` 前缀，规则体逐字来自宿主「插件」页（`docs/contracts/visual.md`）；**覆盖宿主 primitive 的规则不许靠加载顺序取胜**——源码写单类 `.skc_x`，构建期按 `host-shell/primitives.ts` 的 39 项白名单由 `scripts/client-css.mjs` 自动展开为 `.skc_x.skc_x` 把特异性提到 (0,2,0)、取值不变（实测 18 个原语类，判据 K154；边界见 A.9）；布局刻度经 `--skc-host-*` 取值。
5. **软链技能只读，三层同时拦**：扫描层给 `symlink` 事实 → 前端渲染只读标记不渲染开关 →
   写路由返回 `409 E_SYMLINK_READONLY`。任何一层被去掉都算回归。
6. **写路由不得信任请求里的路径**：先按 name 重新扫描，`row.path !== path` 即 `409 E_STALE_PATH`。
7. **frontmatter 改写只能走 `lib/frontmatter.js`**：现成实现（含 skill-explorer 的
   `setFrontmatterField`）会把 CRLF 洗成 LF。本机 `indiv-guipi--find-skills/SKILL.md` 就是 CRLF 样本。
8. **`exports["./client"]` 必须是字符串 `"./client.js"`**：宿主 `clientExportOf()` 硬契约。
9. **点击边界按页签划**：「我的」工作区的侧栏条目 `.skc_entry` 是普通 `<button>`（`aria-current="page"` 选中，行内没有开关、没有 `<a>`、没有 `::after` 覆盖层），点击只负责选中并打开右侧统一详情；详情里的更新 / 启用停用（`Button role=switch`）/ 更多菜单 / 卸载都是普通按钮，**没有第二可点区、没有复制入口**；「发现」默认 `list`（可选 `grid`）同样以标题按钮 `.skc_marketCardOpen::after{inset:0}` 铺满条目 + 唯一动作位 `.skc_marketCardEnd{z-index:1}`（已安装 / 已是最新为可点 `ghost/sm`，点击切回「我的」并定位详情）；两页都不许用 JS 拦冒泡代替层级，行 hover 只出现在有悬停媒体查询下。
10. **不写别人的存储**：`~/.dsh/skills-manager/state.json`、`skill-market/*`、`.skills-lock.json` 只读。
11. **Client 半部 `inject` 与 `ctx.*` 严格对齐**：读到未声明的服务会抛 `cannot get property "X" without inject`，
    后果是**整页 web boot 失败**（不是单个面板不显示），宿主还会把 entry 打成 `disabled: true`。`ctx.effect` 是核心能力、不要写进 inject；
    当前声明 `['slots', 'locale', 'uiWorkspace']`，`uiWorkspace` 只为「让 Agent 创建技能」调 `startSession`——**读它之前必须在 inject 里**，`test/client/client-entry.test.mjs` 用严格 Proxy ctx 守这条。
12. **`locale/*.json` 必须是单层扁平点号键**：`ctx.locale` 只做字面量查找，嵌套字典会让整页显示 `page.title` 这种原始键名（真机踩过）；
    唯一例外是顶层 `meta` 块（只给宿主插件列表读，改平会让插件名掉回包名）。`check:i18n` 与 `test/client/i18n.test.mjs` 双向守，见 `docs/contracts/client.md` §8.3。
13. **浏览器半部不直连上游**：单上游 `api.skillhub.cn`（三个 scope）一律走 Host 代理（`lib/market/upstream.js` 是唯一出口）；`src/client/**` 里出现 `fetch('https://api.skillhub.cn…')` 即返工。
14. **安装只写清单里的文件**：不执行包内脚本、不跟随包内符号链接、不写包外路径；任一步失败必须删掉 `.skc-install-*` 临时目录，`skills/<name>` 与自有台账要么都有、要么都没有（唯一例外：台账写失败时目录保留并报 `E_INSTALL_IO`，见 `docs/contracts/market-routes.md` §3.7）。`files` 形态下**空清单 / 无 `SKILL.md` / 路径不安全**三态一律 `E_PACKAGE_INVALID`——镜像单源之后这是唯一的包闸。
15. **验收用例行只在契约里发号，且与测试标题双向绑**：用例族在 `docs/contracts/acceptance-cases.md`（`acceptance.md` 只留分层与口径），`check-docs` 的 R14 扫整个 `docs/contracts/`。K115 还钉死 `installed-detail.md`(3 处)、`client.md`(2 处 `detail.*`)、`routes.md` §3.3「十五条 exact 路由」与 `market-routes.md` §3.7「市场面 N 条」——改措辞或改键数须与 `locale/`、`ROUTES` 同轮改，否则红。
16. **契约文档 300 行满档**：`check-docs` 的 R11 比 `wc -l` 多 1，要 0 warn 就 ≤299；超线先按容器拆文件（每份一个读者任务），别删边缘条件。引用「尚未创建」的仓库路径不能加反引号（R8 会校验存在）；文档里不许引 `.agents/work/` 下的瞬态产物（R13；不入库，必然腐化）——工作现场入口 `BOARD.md` 与 `BOARD-archive.md` 除外。不写装饰性 `---` 分隔线，块起始行（`#` 标题、`|` 表格）前留空行（`check-docs` 不校验空行，紧贴会渲染坏而门禁全绿）；拆或搬契约小节要同轮改测试头注与 `sectionOf` 的切片源，否则 R7 成批红。
17. **npm 包名（scoped `@ztqing4agents/dsh-skill-panel`）≠ 插件内部 id（短名 `dsh-skill-panel`）**：cordis `name`、15 条 `/api/dsh-skill-panel/*`、`NS`/`PANEL_ID`/`STYLE_ID`、`$DSH_HOME/dsh-skill-panel/`、patch 的 `insert[].id` 一律不动，只有 `client.js` 的装载 id 跟包名（宿主强制，`check-client` 守 `id == pkg.name`）——别「顺手统一」成一处。
18. **宿主区间只有一个写法：`>=0.4.0-0 <0.5.0-0`**，`engines.dsh` 与七条 `@deepseek-ai/dsh-*` peer 同串，`-0` 不许省（省了预发布判 false）；改区间只改 `scripts/hosts.mjs` 一处（`check:hosts` 守声明一致）。**宿主与 npm 是两套规则**：宿主走 `includePrerelease`、npm/pnpm 的 peer 解析不纳入预发布，同一条区间两侧可给相反结论，别拿一侧推另一侧；宿主包不进 `devDependencies`，本地验版本靠锁文件钉住、`npm ci` 冷装。逐条实测与换代纪律见 `docs/contracts/host-support.md` §12（Z-1–Z-19，Z-14 已废止）。
19. **身份两个字段不许混写**：`_meta.json` / 自有台账 / `scan.upstream` / `MarketItem` 里，`publisherId` 装发布者**稳定 id**（`publisherIdOf`：SkillHub 取 `namespace.displayName`，ClawHub 取 `upstream_owner_login`），`ownerHandle`（浏览器侧仍叫 `owner`）装**装载那一刻的 handle**；`ownerHandle` 缺失 ⇔ 旧记录，那种记录的 id 槽里装的是 handle，`scan.upstream.publisherId` 必须给 `null`、不许冒充 id。我们的字段叫 `publisherId`，不叫 `ownerId`（后者是上游包顶层数值账号 id），两套 id 空间不许混写；读侧兼容旧拼法 `ownerId` 但只当别名、绝不写回。`publisherId` 只由 `plan()` 从清单响应取，浏览器不许送（硬约束 6）；`id` / `identityOf` / 图标与名称缓存键 / `withLock` 键公式一律不动。**`_meta.json` 只有一层**：只写自己的八个键（`schemaVersion`（恒 `2`）/`source`/`publisherId`/`ownerHandle`/`slug`/`version`/`name`/`installedAt`），其余键（上游数值 `ownerId`、`publishedAt`、未知键）原样保留、只读不改；`slug`/`version` 与上游重叠时以本机实际装的为准。写盘只补不改，不生成 `_meta.upstream.json`；唯一例外：文档是我们写的且顶层 `ownerId` 不是纯数字时丢掉它（R7/R8 塞在 id 槽里的 handle），纯数字是上游账号 id 照留。**启动迁移只改形态、不补身份**（`lib/market/migrate.js`：拍平 `_skc`、搬旧 id、补 `schemaVersion`、ISO 时间戳转毫秒；纯上游文档一个字节不动，幂等、原子、单条失败只记日志）；身份缺失由 `market/versions` 解析后顺手补空值（`lib/market/backfill.js`，不联网、不改版本）。口径与三态见 `docs/contracts/decisions.md` 附录 AD。
20. **Client 分层红线**：domains 不互引对方 `store.*`/`store/**`，domains 不直连 `@deepseek-ai/dsh-client-ui-primitives`（只经 `host-shell/primitives.ts`），host-shell 不 import domains；跨切片联动只走 `app/coordinator.ts`；store 由 `app/runtime.ts` 的 `createAppRuntime()` 每 apply 建一套（无模块级单例，`dispose()` 收订阅/定时器/代际令牌）；新前端写 `.ts/.tsx` 过 `check:types`；`host-shell/tokens.css` 由 `npm run sync:host-tokens` 生成不手改。由 `check:arch`/`check:types` 与 `test/client/{app-runtime,coordinator}.test.mjs` 守。
21. **后端写路由红线**：写路由走 `wrapper.js`（`parseBody`、`mutating:true` 受 Origin 回环校验、校验失败 throw `RouteError`/`marketError`/`localError`，统一 responder 查表定 status、每次失败一行日志）；所有写共用 `lib/shared/write-lock.js` 同一锁实例（`local:<name>` / 市场身份 / `github:<owner>/<repo>` / `__provider_toggles__`），同 key 或全局满 2 立即 `429 E_INSTALL_BUSY`；安装只经 `createInstaller`，install-fetch/stage/swap 拆分与三级回滚语义不得回并。

## 宿主升级 SOP

1. 每次 DSH 更新，先跑 `npm run check:host-drift` 与 `node scripts/test-compat.mjs --host <ver>`。
2. 两者只在本机有宿主时手动跑，不进 `npm run check` / `npm test` / CI。
3. L1：只更新 `scripts/hosts.mjs` 的 `supportedHosts` 与 `docs/reference/host-baseline.json`（`npm run check:host-drift -- --update-baseline`），不改 UI、不发版。
4. L2：记录 diff，攒到 rc 或正式版统一收口，本轮不改业务代码。
5. L3：停止登记 `supportedHosts`，按 `host-drift` 输出的精确清单定向修复并发布 patch。
6. 换代际不跑 `npm deprecate`（Z-14 已废止）。
7. 若极低概率对旧代际分支发热修，发布须显式带 `--tag legacy-<gen>`，防止覆盖 npm `latest`。

## 四处容易踩的真机坑

- **`SkillSummary` 不暴露 `rank`**：`lib/registry.js` 用 `source`/`provider` 反推档位（表见 `docs/contracts/architecture.md` §1.4.3）加新来源先补表，否则同名裁决会错。
- **frontmatter 写入与读侧是两套规则**：`setDisableModelInvocation` 只做字节手术、只替换一行；`parseFrontmatter` 只负责读（含块标量，见 `docs/contracts/data-model.md` §3.2.4）。改一侧不影响另一侧；QA 踩过 `description: >`。
- **宿主 primitives 在浏览器侧由 `@deepseek-ai/dsh-client-ui-primitives/client` 子路径提供**（0.4.0-alpha.1 起裸包根只导出空 `apply`，与宿主插件页同一 specifier；0.3.0 起它不再进 shell 的 3 项 seed，见 `docs/contracts/architecture.md` §1.2.4 的三档表）；node 里测组件先映射 `/client`（`docs/contracts/acceptance.md` 附录 D.1 的 L3 层）；`useSyncExternalStore` 必须带第三个参数，否则 SSR 直接抛。
- **市场面只有一个上游（`api.skillhub.cn`）**：ClawHub 的目录 / 详情 / 安装包全走镜像；**三个 scope 不等于三个身份**——`all`（不传 source）/`skillhub`（`community`）/`clawhub` 只决定查询，`MarketItem.sourceId` 只有 `skillhub`/`clawhub` 两个值且**按行折叠**（`enterprise` 归 `skillhub`），`all` 传给 `detail`/`install` 就是 400；末页按 `data.total` 判（无 total 才退回短页）；分类计数**按 scope 各算、缓存 key 用 `sourceParam`**；`namespace` 不能猜（`keyword=<slug>` + 双匹配）；安装只认 `/files` 清单。

## 改完自检

```bash
npm run check && npm test   # 宿主漂移 / 真机冒烟另按宿主升级 SOP 手动跑
```
