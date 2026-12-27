# 宿主支持面：区间、验证与换代

> 类型：契约
> 读者：改 `scripts/hosts.mjs`、判断「这版宿主装不装得上」、准备发版或改发布链的人
> 真源：`scripts/hosts.mjs`（区间/清单/peer）、`package.json` 派生声明、`docs/reference/host-baseline.json`、`scripts/test-compat.mjs`、`scripts/check-version.mjs`、`.github/workflows/publish.yml`（只读）
> 更新触发：宿主出现新代际、`supportedHosts` 增减版本、发布通道或 deprecate 纪律变化时同步改本文件
> 规模上限：300

## 范围

当前 `0.4.x` 支持区间、已验证宿主、真机验证面、换代纪律与 OIDC 发布契约。历史复核与历次区间移动交 `git log`；宿主原始形状见 [host-plugin-page.md](../reference/host-plugin-page.md) 与 `docs/reference/host-baseline.json`，装载面三档模块表见 [architecture.md](architecture.md)。

## 支持区间与声明面

唯一区间写法 `>=0.4.0-0 <0.5.0-0`：`-0` 不可省，semver 要求带预发布的版本其 `major.minor.patch` 出现在比较子里，省掉它 `0.4.0-alpha.*` 一个都进不来。`engines.dsh` 与七条 `@deepseek-ai/dsh-*` peer **同串**，但宿主侧 `satisfies(..., {includePrerelease: true})` 与 npm/pnpm 默认 peer 解析可给相反结论，别拿一侧推另一侧；宿主有 `engines.dsh` 时由它单独裁决，不读 peer。

唯一维护点在 `scripts/hosts.mjs`（`peerRange` / `supportedHosts` / `developmentHost` / `requiredHostPeers`）：`scripts/sync-hosts.mjs` 默认只校验、`--write` 才回写 `package.json` 与中英两条 README（徽标下限取 `supportedHosts[0]`）；`npm run check` 的 `check:hosts` 守派生一致，`test/contracts/hosts.test.mjs` 是第二道闸。宿主包不进 `devDependencies`，本地靠锁文件钉住 + `npm ci` 冷装。

`supportedHosts` 是真机跑过的信用记录，当前只列升序的 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-rc.1`；`developmentHost = 0.4.0-rc.1`。同代际内新增宿主版本只改清单与 `developmentHost`，区间、徽标与派生声明零改动。

## 验证面

往 `supportedHosts` 追加版本前，必须在该宿主上跑通 `node scripts/test-compat.mjs --host <ver>`：H1 基线与声明一致、H6 seed 表 3 项、H8 provides 5 项、health、面板挂载、宿主插件侧栏条目未 `disabled`（0.4 起在左侧分组栏，被折叠时先经侧栏搜索框筛出）、控制台无 error、全量路由无凭据可达；H9 顶栏与侧栏左缘贴齐（≤1px）、H10 切换零水平抖动（三态宽度变化 0px）、H11 版本栏垂直对齐（≤2px）、H12 暗色无硬编码溢出、H13 700px 窄屏切单列。它自建隔离 `DSH_HOME` 与只装本包的 profile，不碰真实 `~/.dsh`；不进 `npm test` / `npm run check` / CI。

boot 冒烟与「真装 → 落盘 → 台账 → 卸载」是两件事，每代首次必做。`npm run check:host-drift` 比对本机 `app.asar` 与 `docs/reference/host-baseline.json`（`--update-baseline` 才写基线）；`npm run sync:host-tokens` 由该基线生成 `src/client/host-shell/tokens.css`（生成物不手改，`--check` 只校验，不接进 check）。

宿主升级分级：L1 只更新 `supportedHosts` 与 `host-baseline.json`（`check:host-drift --update-baseline`），不改 UI 不发版；L2 记录 diff、攒到 rc 或正式版统一收口；L3 停止登记 `supportedHosts`，按 `host-drift` 的精确清单定向修复并发 patch。

## 换代纪律

新代际出现第一个预发布即触发（alpha/rc 无差别），不等正式版。同轮改 `scripts/hosts.mjs` 的区间与清单，并在 `CHANGELOG.md`、README、`docs/releases/` 写清旧宿主对应版本（DSH 0.3.x 使用 `1.2.2`；`1.3.0` 与 `1.2.2` 保持未废弃）。**换代不执行 `npm deprecate`**：仅版本本身存在严重缺陷或完全不可用时才单独废弃，旧宿主用户需继续安装对应旧代际最终版。极低概率对旧代际分支发热修时，发布须显式带 `--tag legacy-<gen>`，防止覆盖 npm `latest`。

## 发布契约与发版门禁

正式发布唯一入口 `git tag v<version> && git push origin v<version>`，触发 `.github/workflows/publish.yml`（该文件不手改）。工作流在 `push: tags v*` 上跑 `node scripts/check-version.mjs`（先失败先停：tag 与 `package.json` 版本逐字相等、`engines` 与 peer 同串且匹配清单、预发布禁发 `latest`、每版 Release 文档存在）→ `npm ci` → `npm publish --provenance --access public`；`prepublishOnly` 自带 `npm run check` + `npm test` + `check-version`，CI 不重复跑。

可信发布（OIDC）在 npmjs.com 一次性登记 Trusted Publisher：Provider GitHub、Repository `Ztqing4Agents/dsh-skill-panel`、Workflow filename `publish.yml`、Allowed actions `npm publish`；CI 用 Node 24（npm ≥ 11.5.1）而 `engines.node >=20`。防「配了反而发不出去」：不写 `NODE_AUTH_TOKEN`，`setup-node` 不加 `registry-url`。预发布只发 `--tag beta`、永不 `latest`；本地 `npm publish` 降为应急且不受支持（2FA 绑通行密钥、CLI `--otp` 只吃 TOTP，需一次性 bypass token，不进仓库与对话）。

Release 步骤排在 publish 之后：`scripts/release-body.mjs` 从 `docs/releases/<tag>.md` 去掉 `# vX.Y.Z` 标题与紧随空行后原样输出（不追加收尾句），漏建用同命令手工补 `gh release create`。registry 可见性延迟常见（dist-tags 约数分钟、tarball 更久），别据 404 判失败并重发。README 双语同构由评审保证、徽标与兼容行由 `check:hosts` 同步；Release/CHANGELOG 体例按 dev-docs-standards 规范，文件形状由 `test/contracts/release-docs.test.mjs`、`release-body.test.mjs` 与门禁 G6 守。

## 验收

`npm run check`（含 `check:hosts`）、`npm test`（含 `test/contracts/hosts.test.mjs`）、`npm run check:host-drift`、`node scripts/test-compat.mjs --host <ver>`、`node scripts/check-version.mjs`。
