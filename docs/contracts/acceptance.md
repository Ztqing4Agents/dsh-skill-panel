# 验收：分层、夹具与编号口径

> 类型：契约
> 读者：验收人（人或 agent）——回答「怎样算通过」「编号怎么发」
> 真源：`npm test` 与 `npm run check` 的九道门；本文件只解释分层与编号规则，不记用例数
> 更新触发：新增门禁、改分层或改验收口径时同步改本文件；新增用例编号落在 `docs/contracts/acceptance-cases.md`
> 规模上限：300

编号 附录 D.1–D.4 保持原值（原件见 `git show a8141eb:docs/system_design.md`）；D.5–D.16 在 `docs/contracts/acceptance-cases.md`，编号不变、不许重排。

## 范围

验收的规则面：三层分类（D.1）、夹具树（D.2）、编号规则（D.3）、A 组通过标准（D.4），以及只能真机验证的项与采集手法。

不覆盖：逐轮用例族（D.5–D.16）在 `docs/contracts/acceptance-cases.md`。

## 条款

### 附录 D 验收：分层、夹具与用例骨架

#### D.1 三层分类：什么能被自动断言

| 层 | 判定标准 | 模块 | 测试手段 |
| --- | --- | --- | --- |
| **L1 纯函数** | 无 I/O、无 `Date`、无 `Math.random`、无 DOM | `lib/names.js`、`lib/loopback.js`、`lib/http.js`（`asJsonObject`）、`lib/frontmatter.js`、`lib/classify.js`、`lib/ledger.js`（解析半）、`lib/provider-toggles.js`（序列化半）、`lib/market/identity.js`、`src/client/domains/installed/model.ts`、`src/client/domains/market/model.ts` | `node --test`，直接 import ESM，**不需要构建、不需要浏览器** |
| **L2 需临时目录 / 假请求** | 真实读写临时文件，或手工构造 `{socket, headers}` 对象 | `lib/scan.js`、`lib/write-skill.js`、`lib/routes.js` 与 `lib/routes/**`、`lib/provider-toggles.js`（读写半） | `node --test` + `fs.mkdtemp(os.tmpdir())`，每个用例自建 fixture 树，结束时 `rm -rf` |
| **L3 需假 DOM** | 组件树结构（不是几何） | `src/client/app/page.tsx`、`domains/installed/sidebar.tsx`、`domains/installed/detail.tsx`、`domains/installed/dialogs.tsx`、`shared/toast.tsx` | **`renderToStaticMarkup`**（`react-dom/server`）把组件渲染成字符串再断言结构；**不用 jsdom**：我们只验 DOM 结构与 ARIA，不验样式计算 |
| **L4 只能真机** | 像素几何、令牌解析、滚动停靠、深色模式、热刷新 | —— | 见文末「真机才能验证的项」清单，人工按 `docs/contracts/visual.md` A.9 的度量表逐项量 |

> `renderToStaticMarkup` 能覆盖的边界：组件必须接受显式 props（不允许在组件里直接 `fetch` 或读 `window`）。因此 `SkillsPage` 只从 `store` + `api` props 取数据，`PageHeader` 是纯 props 的 52px sticky 页头条（无 DOM 量测、无 effect），字符串渲染即可完整覆盖结构。

#### D.2 `test/fixtures/` 需要的四棵树

```
fixtures/skills-plain/       ← 本机五条真实样本的最小复刻（含 _meta.json 两种写法）
fixtures/skills-crlf/        ← 一个 CRLF 的 SKILL.md（照抄本机 indiv-guipi--find-skills 的首两行）
fixtures/skills-symlink/     ← 一个指向 fixtures/target-repo/ 的软链（git 仓库形态，只读）
fixtures/skills-messy/       ← .DS_Store、点文件、无 frontmatter 目录、非法 name、超长描述、
                               带 `disable-model-invocation: true  # 注释` 的技能、无 frontmatter 但合法目录
```

#### D.3 用例编号（测试头注按此编号锚定）

**编号有门禁**：`check-docs` 的 R14 逐行读下面的用例表行（`| **K123** | …` 这种），要求每个号都在某个测试标题的**开头**出现，反向也查：测试标题里的号必须在 `docs/contracts/acceptance-cases.md` 有用例行。抓不到的是「标题带着号但断言搬去了别处」和断言内容对不对——那是评审的活。两批号有意不进 `npm test`，写在 R14 的豁免集里并注了理由：退役的 K33/K58/K60/K75/K76/K77/K80/K85、真机抽查的 K50/K51/K109；豁免会自己失效——那些号一旦有了落点，门禁就报「豁免已失效」要求删掉那一行。

| ID | 目标 | 断言（可直接写成 `assert`） | 层 |
| --- | --- | --- | --- |
| **K1** | 名称文法 | `isSkillName('dev-docs-standards') === true`；`isSkillName('a--b') === false`；`isSkillName('A') === false` | L1 |
| **K2** | 9 级阶梯逐级命中 | 9 组 `classifySkill(input)` 分别返回 `rule === 'R1'…'R9'`；R8 命中时 `confidence === 'medium'` | L1 |
| **K3** | 软链优先于来源元数据 | `{symlink:true, metaRelease:true, metaSource:true}` ⇒ `partition === 'local'`、`rule === 'R4'` | L1 |
| **K4** | 档位排序 | `rankOf('bundled') === 600`、`rankOf('runtime-ish') === 600`、`rankOf('user-dsh') === 400` | L1 |
| **K5** | 同名裁决与去重 | 同名 `bundled(600)` + `user-dsh(400)` ⇒ 输出 1 项且 `rank === 400`；`excluded + Σgroups === 输入去重后数量` | L1 |
| **K6** | 本机五条真机样本 | 用 `fixtures/skills-plain` 跑 `mergeCatalog`：`dev-docs-standards → local/R4`、两个 `clawhub-* → installed/R7`、两个 `indiv-* → installed/R8` | L2 |
| **K7** | CRLF 保真 | 对 `fixtures/skills-crlf` 的字节跑 `setDisableModelInvocation(b, true)`：输出**包含** `\r\n` 且**不含**裸 `\n`（除原文件已有的）；再跑一次 `changed === false` | L1 |
| **K8** | 逐字保真 | 只改一行：`diff(原, 新)` 的行集合恰为 `['disable-model-invocation: true']` 一条新增/替换；BOM 仍在首位 | L1 |
| **K9** | 保留注释与间距 | `disable-model-invocation: true  # 临时关闭` → `disable-model-invocation: false  # 临时关闭` | L1 |
| **K10** | 无 frontmatter 拒绝 | 抛 `NO_FRONTMATTER`；路由映射 409 `E_NOT_WRITABLE` | L1/L2 |
| **K11** | 扫描跳过噪声 | `fixtures/skills-messy` 扫描结果不含 `.DS_Store`、不含无 `name`/`description` 的条目、不含非法 name | L2 |
| **K12** | 软链识别 | `fixtures/skills-symlink` 条目 `symlink === true`、`path === null`、`realPath` 指向 target | L2 |
| **K13** | 原子写 + 回滚 | 写入后内容等于 `next`；把 rename 目标设为不可写目录 ⇒ `E_WRITE_FAILED` 且原文件字节不变 | L2 |
| **K14** | 指纹变化 + 写入状态表 | 写入窗口内文件被外部改 size（经 `writeDisableFlag` 的 `beforeVerify` 注入口，不靠 `touch` 抢时序）⇒ 409 `E_FILE_CHANGED`，外部字节留在盘上、面板的写入不落盘、无 `.tmp` 残留；`sameFingerprint` 的 size/mtimeMs/ino/dev 四字段任一不同即判为已变；导出的冻结表 `WRITE_STATUS` 六个码逐条对表（四个 409 + `E_VERIFY_FAILED`/`E_WRITE_FAILED` 两个 500）且表外的码兜底 500，status 与信封 `code` 成对（不出「409 配 `E_INTERNAL`」）；`asLocalError({code}).status === WRITE_STATUS[code]` 在它认识的那三个 409 码上是钉子——`E_FILE_CHANGED`/`E_VERIFY_FAILED`/`E_WRITE_FAILED` 不在 `asLocalError` 已知集，只经 `statusOf` 出站（`routes.md` §8.1）；403 围栏与 2xx 都不进表 | L2 · `test/unit/write-skill.test.mjs` + `test/routes/routes.test.mjs` |
| **K15** | provider 存储损坏降级 | `provider-toggles.json` 内容为 `{`、`[]`、`{"version":9}`、超 64 KiB ⇒ `read()` 返回空集且不抛；`stat` 非 `ENOENT` 错误（如 EACCES）同样降级为空集并留 `provider-toggles:unreadable` 诊断 | L1/L2 |
| **K16** | provider 存储幂等 | 连续两次停用同一身份 ⇒ 文件里 1 条；启用不存在的身份 ⇒ 文件字节不变；并发 8 个不同身份停用不丢、同身份停/启竞态与最后一次一致；失败后队列不 poison，下次 setEnabled 仍成功；无 `.tmp` 残留 | L2 |
| **K17** | loopback 围栏 | `{socket:{remoteAddress:'127.0.0.1'}, headers:{host:'127.0.0.1:5173'}}` ⇒ true；改成 `10.0.0.2` / `host:'evil.com'` / 带 `x-forwarded-for` / `sec-fetch-site:'cross-site'` ⇒ false | L1 |
| **K18** | 路由身份校验四分支 | 404（name 不在）/ 409 `E_SYMLINK_READONLY`（软链）/ 409 `E_STALE_PATH`（同名换路径）/ 200（身份一致），且**软链那条的 `SKILL.md` 字节前后完全相同** | L2 |
| **K19** | 路由方法与围栏 | `GET /toggle` ⇒ 405；非 loopback ⇒ 403 且**不触盘**（用一个会记账的 mock deps 证明没调用 `scan`） | L2 |
| **K20** | body 上限 | 70 KiB body ⇒ 400 `E_BAD_REQUEST` | L2 |
| **K21** | list payload 形状 | `groups` 三个 key 顺序恒为 `builtin/local/installed`；`counts.excluded` 等于被 R3 排除数 | L2 |
| **K22** | 侧栏条目结构 | 已安装/本地/内置三组 | `.skc_entry` 是行内唯一按钮（无开关、无 `<a>`、无第二可点区），`aria-current="page"` 选中；24px 图标槽内图 22×22 `contain`，无图/失败画 22 字母；停用行 `data-enabled=false` 文字 tertiary、图标 opacity .65；6×6 更新圆点 `role="img"` + aria-label「可更新」 | L3 |
| **K23** | 分组与欢迎态 | payload 三组 | 侧栏组序 已安装→本地→内置；组标题 14/20/400 tertiary、组距 24、条目 gap 2；默认不自动选中首项，右侧欢迎态（有技能未选中 / 暂无技能两态，120×120 图标 + 16/24 + 14/20）；>10 默认折叠、选中不在前 10 占末位槽、展开按钮 28/触屏 44 `aria-expanded`；搜索临时展开命中、隐藏展开按钮、只留命中组 | L3 |
| **K24** | 首屏 loading / error | 无 payload | loading 工作区显示 `.skc_workspaceLoading[role=status]`「正在读取技能…」，无旧骨架卡；error 显示 `.skc_failure` alert + 重试按钮 | L3 |
| **K25** | 两个页签 | 默认 / 切市场 | 默认已安装（两个 `role=tab`）；切市场挂载 `.skc_marketSection`，`.skc_workspace` 退场，页头工具条整行 `hidden` | L3 |
| **K26** | 页头不渲染计数与可见更新句 | 0.4 页头 | 整棵树没有 `.skc_status`（无论检测结论是否齐全），不出现「共 N 个技能」「个已停用」与旧 `updatesNote` 文案；结论只在侧栏 `.skc_updateDot` 与详情版本区块 | L3 · `test/client/view-page.test.mjs` |
| **K27** | 不硬编码中文 | `scripts/check-i18n.mjs`：`src/client/**` 与 `lib/**` 的 CJK 计数为 0；`zh.json`/`en.json` 键集相等；`panel.label`（侧栏行）与 `meta.title`（插件名）各自取值、允许不同 | 门禁 |

#### D.4 验收口径（A 组：通过标准，每条都能现场执行）

| 编号 | 验收动作 | 通过标准 | 由谁保证 |
| --- | --- | --- | --- |
| A1 | 打开面板，对照本机 5 个真实样本 | 三分区归属 5/5 命中 | 自动：K6 |
| A2 | 造一个手写目录 + 一个假 `clawhub-a--b` 空目录 + 一个软链，刷新 | 手写 → 本地；空 `clawhub-a--b` → 已安装（中置信）；软链 → 本地 | 自动：K6 + K11 + K12 |
| A3 | 停用本地技能后 `git diff` 该 `SKILL.md` | 只有 `disable-model-invocation` 这一行变成 `true`（原无该键时表现为多一行，原为 `false` 时只换值），其余字节（含 CRLF/BOM/注释）不变；**字节总数不是判据**（`false`→`true` 少 1 字节） | 自动：K7 + K8 + K9 |
| A4 | 停用后重启 DSH | 面板仍显示为停用 | 真机抽检 1 次（磁盘是唯一真源，重启读的就是同一字节） |
| A5 | 把 `provider-toggles.json` 改成非法 JSON | 面板正常打开、全部显示为启用、不报错 | 自动：K15 |
| A6 | 读取期制造权限不足 | 首次失败 → 原位错误 + 重试；有缓存 → 列表保留 + toast | 自动：K24 + 真机注入 |
| A7 | 窗口从 1200px 拖到 560px | ≤767px 内边距 20px；<600px 时页签与图标操作同行（页签在左），600–767px 页签独占下一行 | 真机（L4，容器查询只能在浏览器里看） |
| A8 | `prefers-reduced-motion: reduce` | 骨架不呼吸、页签指示块无位移过渡 | 真机（CSS 层已写 `animation:none`，字符串渲染断言不到） |
| A9 | `npm test && npm run check` | 全绿 | 门禁 |

补充验收点：K17–K20 覆盖围栏、方法、body 上限与路由身份校验；K18 是「软链零写入」的验收点（队长决策 2）。
真机逐项清单（几何、深色模式、页头停靠、标题栏安全区、页面切换、热刷新）见文末「真机才能验证的项」。

### 真机才能验证的项（不进自动化测试）

1. 像素几何：内边距、页签 34px、行高 66px（基线 DPR 1）/ 65px（基线 DPR 2）、图标 48 内容盒（外框 50 / 49）、开关 36×20（`HIDDER/AGENTS.md` 的教训：几何只能由真实浏览器量）。
2. 深色模式：所有 `--dsw-*` 解析成功（失败表现为「透明边框 / 看不见的文字」，`HIDDER/docs/reference/settings-ui.md` 的 9 节）。
3. 页头是 **52px sticky 单行**（`top:0 z-index:5`、不透明底、`.5px` 底边、`min-height:52px`、`padding-block:8px`、`grid minmax(0,1fr) auto`、`gap:12px`），滚动时标题由 `clip-path: inset(50%)` 视觉隐藏、下划线页签与工具条留在同一行；列表滚动范围不随滚动变化，无旧 `data-compact` / `data-natural` 中间态。
4. darwin 标题栏安全区（含侧栏收起时的 8px 特例）。
5. 打开任意会话 → 主区回到会话正文；回到「技能」→ 页签保持。
6. 改完 frontmatter 后模型目录热刷新（`skill-filesystem` 的 `watch`）：停用一个技能后，下一轮会话的可用技能列表减少。
7. `prefers-reduced-motion: reduce` 下骨架不呼吸、页签指示块无位移过渡。
8. 市场卡片：深浅两主题下两枚来源图形的可见性与 16px 辨识度；同一屏任意两张卡，`.skc_marketStat` 的 `getBoundingClientRect().left` 逐格相等（280px 窄屏一列与 960px 三列各量一次），**并量任意两张卡的 `.skc_marketTag` 行左沿相等**；安装四态（安装 / 已安装 / 安装中… / 重试）各截一张，确认标题只在变宽时收缩、动作位不换行。
9. **卸载一个正在被当前会话使用的技能**（队长裁决：**不加**「本会话正在使用」守卫，宿主的 `stop-profile` / `bundle-in-use` 两层不搬）：确认目录删除成功、面板那一行消失、**下一次 `list` 不含该行**；同时观察当前会话里模型是否仍能调用它（观察到「面板没了但仍可调用」才算登记过的事实，不改判据）。
10. **添加 `2000` 个条目的上限边界**：造一个 `2001` 项的源目录 ⇒ `422 E_PACKAGE_INVALID` 且 `skills/<name>` 不存在、`.skc-install-*` 不存在、台账逐字节未变；造恰好 `2000` 项 ⇒ 成功（上限是「≤2000」）。同样的边界各量一次单文件 8 MiB 与总计 64 MiB。
11. **真 repo 克隆 / 多候选 / 无 git 环境**：子目录仓库（`anthropics/skills#path:skills/pdf`）走完整链路且副本无 `.git`；不带 `#path:` 的多候选举前 10 项、点一条只改写输入不二次提交；无 git 环境 ⇒ `500 E_GIT_MISSING` + 中文文案 + 零残留。仓库根直接放 `SKILL.md` 无真机样本，仅 K143 用 L2 目录树钉。
12. **宿主升级后的 boot 冒烟 + 安装链路**（每换一个宿主代际的当轮必做）：起隔离实例走一遍——侧栏入口在、「技能」页可开、控制台无 `cannot get property … without inject`、插件没被宿主打成 `disabled: true`、`/api/dsh-skill-panel/health` 通；再真装一个包走完 添加 → 落盘 → 台账 → 卸载。契约面比对（`docs/reference/host-plugin-page.md` §1 的五条计数 + 注入服务与座位的形状）只能证明「形状没变」，证不了 boot。执行方式见 `scripts/test-compat.mjs`；历次结果见 `CHANGELOG.md` 与 `git log`。

13. **弱网首屏骨架**：`Network.emulateNetworkConditions` 限速（1500ms / 50 KB/s）后进「技能市场」页签，首屏要截到 **6 张卡骨架 + 6 个 chip 占位**且真卡 0（K38 口径按占位专属类计数，别按 `skc_marketCard`），骨架盒刻度按 A.6 / A.9 逐项量。
14. **触底连续加载与「短页 + next 非空」**：滚到底连续加载三轮（真卡按 `data-skc-market-id` 数、id 不重复、scrollTop 不被拉回、请求页号递增），再验上游给短页但 `total` 未到时**继续加载**而不是画「没有更多了」——`nextPage()` 以 `total` 为准，短页本身不是到底的证据。
15. **已安装行 >12 时的渐进换图**：已安装页签里放 **>12 行有上游身份、且上游确实有图**的技能（两源各 ≥13 行更严格），图标由 `market/icons` 分批补——客户端**每源每批 ≤12、合计 ≤24** 是选批口径（`docs/contracts/client.md` §3.9.2 第 8 条），服务端只认合计 ≤24（`docs/contracts/market-routes.md` §3.7.5）。要验：每批落地时**行高 66（基线 DPR 1）/ 65（基线 DPR 2）与图标盒 48 内容盒不变**（换图不引起行跳动）、字母头像在被替换前**一直在位**（「瓦片不空」：探测图 `display:none`、`onload` 后才换可见图）、批次跑完后**凡是有图的身份都换成了真图**、没有本该换却卡在字母态的行、控制台 0 error。判据：按 `Network.responseReceived` 的 `market/icons` 划批，逐批数 `.skc_cardIcon` 里的**可见**真图（`.skc_marketIconImg`）与字母两种行数——真图逐批**只增不减**、字母逐批**只减不增**、两列之和恒等于行数；别用截图肉眼判。
16. **上游坏 JSON 时图标失败只落在图标位**：照第 11 条的**临时副本**先例改本地入口（不碰仓库里的生产代码），把**图标这条请求**的上游响应改成非 JSON（`market/icons` 背后的 detail / 列表查询回一段 HTML 或截断的 JSON）。要验：已安装行不退化成空白、**保持首字母头像**（`docs/contracts/market.md` §7.4：`iconUrl` 缺失与加载失败都回落字母，破图由 `onError` 兜住），列表本身照常可用（能滚动、能点进详情），失败只体现在图标位；按 §3.7.5 的失败隔离，一个源整体失败只让**该源条目 `null`**、`#11` 仍 `200`，客户端整批失败也只记 `iconsTried`（负结果同样只问一次）。判据：**整页错误态不出现**（`market.errorTitle` / `.skc_marketFailure` 不在已安装页签），`E_SOURCE_BAD_RESPONSE` 全程不出现——它只属于 #6/#7，图标这条路上本就没有这个码（出现了即违规）；可见图 `.skc_marketIconImg` 要么不存在、要么 `naturalWidth > 0`，**不许**出现「可见图在、`naturalWidth === 0`」的破图（探测图是 `display:none` 的 eager `<img>`，按设计允许 `naturalWidth` 为 0，判破图只看可见图）。
17. **陈旧行滚动锚定、更新弹窗焦点、深色对比度、40 字防御句在卡内的排布**：陈旧行只出现在 offset 0；弹窗 DOM 顺序与视觉一致、焦点与 Tab 循环受控；深色行底色与错误令牌均来自宿主（不得改色）；40 字防御句两行不溢出、动作位尺寸不变。

### 真机采集手法：上面那些条目怎么复现

上面每一条都只能由真实浏览器量出来；下面四组是「照着做就能量到」的最小集，每组点名的都是踩过的坑，别按直觉换做法。

1. **起一个隔离实例，把插件真的装进去。** `ELECTRON_RUN_AS_NODE=1` 跑 App 内的 `app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js web --no-open --port 0`，stdout 打印带 token 的 URL——运行中 GUI 的 token 是进程级随机值，推不出来，所以验收一律起自己的实例。
   - 自建 `DSH_HOME`：`profiles/<p>/package.json` 写 `dsh.profile.bundles`，`node_modules/<插件>` 软链**主仓**——`npm test` 覆盖的 `client.js` 就是主仓产物，软链别处等于量了另一份代码。
   - `link:` 样本放 profile 目录内；放 `/tmp` 会报 `ERR_MODULE_NOT_FOUND`（相对 `link:` 按 profile 解析）。
   - 要验「内置技能」区块，把 `dsh-univer-office` 也写进 `dsh.profile.bundles` 并软链进 `node_modules/`，否则整页只有一个「这个部署没有内置技能」；宿主「已安装插件」分区只在 `profiles/web` 存在时才渲染。
   - 要验断网 / 坏响应，不改 hosts、也不在 CDP 侧拦：把仓库复制到临时目录、只把 `lib/market/sources/mirror.js` 的 `ORIGIN` 换成不可达地址，profile 的 `node_modules/<包名>` 软链指向副本。
2. **量帧、量色。** 逐帧窗口常只有 ~120ms：在页面内用 `requestAnimationFrame` 采样（CDP 轮询会漏帧），且首行读数常落在触发之前，要等第一帧变化再取。
   - 宿主启动弹窗会压住整页（遮罩吃掉 `elementFromPoint`）：按文案 / `aria-label` 点到 `[role="dialog"]` 归零再开始，否则截图发灰、点到空处。首启有两个导模态，**必须真的点掉**——主按钮是「登录」，点进去会掉进等待登录的死循环。
   - 自建 CDP 驱动时 `launch` 的 `hideScrollbars` 必须显式给 `false`（默认隐藏会把滚动条沟槽抹平，宽度差就没了）；`documentElement` 的底色是透明的，判深色要往上找第一个非透明祖先。
   - 量带 `.5px` 描边的几何先确认实例的**基线 DPR**：边框取整跟着基线走，`Emulation` 设 dpr 不参与取整（基线 1 的实例无论设 1 / 2 / 3 都读到 computed 1px、chip 20；基线 2 的实例则恒 0.5px、19）。要量 Retina（DPR 2）必须 `--force-device-scale-factor=2` 起实例——`scripts/cdp.mjs` 的 `launch()` 只设 `Emulation` 的 dpr，不能拿它判 DPR 相关取整；同一元素在真 DPR 2 与基线 1 下天然差 1px（tag 19/20、卡高 198/200、图标外框 49/50），成对记。
3. **量几何与滚动距离。** 刷新的滚动落点实测只有 300 或 228（列表变短被夹），只能断言「不为 0 且不大于原值」；测「重取抖动」按「首次卡片集合变化」切窗，别按时间切。
   - 判内容有没有动用**文档坐标** `rect.top + scrollTop`，不用视口坐标。
   - 盒高要按档位断言。`.skc_callRow` 是 content-box：首行 74/61，其后每行多出一条 `.5px` 顶边框，量到 74.5/61.5——量「档」先减 `borderTopWidth`；空描述那一档用同宽克隆删掉 `.skc_callDesc` 再量。
   - 多行截断别断言 computed `display`（Blink 把 `-webkit-box` 序列化成 `flow-root`）：验 `scrollHeight > clientHeight` **且**盒高 ∈ {1,2,3}×`lineHeight`。
4. **数「真卡」、认 L3 与真机各自能验到哪。** 市场页的字符串渲染里数真卡按 `data-skc-market-id`，别按 `skc_marketCard`（骨架与尾部卡复用同类名）。
   - 0.4 页头是纯 CSS sticky（无滚动量测）；工具条整行在市场页签带 `hidden` 属性（仍在 DOM），L3 可断言 `hidden`，像素几何仍只在真机量。
   - 「让 Agent 创建技能」真机只验到「会话区切到创造模式草稿 + 输入区出现」（`data-agent-preset` / `data-preset` 在真机上是空的、屏幕文字里没有 `cordis`），别指望验到更多。
   - 判插件名用**精确相等**（`includes('技能')` 会被「技能面板」蒙混）；切语言走应用内「设置 → 通用 → 语言」，`resolveText` 即时换、不用重载。

## 验收

- 本文件自身的验收是 `npm run check:docs`：R14 要求每个 `K` 编号都有测试落点、同一编号只发一次，退役与真机项走豁免集。
- 分层本身可观察：L1 用例在 node 里跑得起来（`npm test` 全绿），L3/L4 用例在标题里写明「不进 `npm test`」。
