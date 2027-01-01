# dsh-skill-panel

**简体中文** | [English](README.en.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-0.4.x-4B6EF5)](#安装指南) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

为 DSH 提供与原生「插件」面板视觉和交互体验一致的技能管理入口，统一管理内置、本地与市场技能，内置 SkillHub / ClawHub 市场，并支持添加自定义 Git 仓库与 `.well-known` JSON 索引源。

![「我的」页：按来源分组的技能列表与所选技能的详情和启停操作](docs/assets/installed-page.png)

## 核心特性

- **统一技能入口**：内置、本地与市场安装的技能集中在同一处，按真实来源自动归类，同名技能只保留实际生效的一条。
- **原生面板体验**：页面布局、工具栏、控件与交互沿用 DSH「插件」面板的习惯，与宿主其余页面保持一致。
- **多来源市场与自定义索引源**：在「发现」中浏览、检索并一键安装来自 SkillHub / ClawHub 与自定义索引源的技能，已安装的条目可原地升级；可添加自定义 Git 仓库与 `.well-known` JSON 索引源，并按需显示或隐藏内置源。
- **安全启停与更新**：启用或停用只改必要的开关字段，不重写整个文件；更新失败自动回滚到原版本。

## 安装指南

> ℹ️ DSH 只在启动时读取插件列表：**安装或升级完成后需要重启 DSH 生效**。仍使用 DSH 0.3.x 的用户请安装 `@ztqing4agents/dsh-skill-panel@1.2.2`。

### 方式一：桌面 App 安装（推荐）

1. 打开 DSH 桌面端，进入侧栏 **「插件」** 页面。
2. 点击 **「添加插件」**，输入包名 `@ztqing4agents/dsh-skill-panel` 并确认；如需从源码安装，输入 `github:Ztqing4Agents/dsh-skill-panel`。
3. 侧栏出现 **「技能」** 入口后即可使用。

*（桌面端 Profile 由 Electron 客户端独占，请勿通过命令行操作 `desktop` Profile。）*

### 方式二：CLI / 自定义 Profile 安装

确保 `pnpm` 已加入系统 `PATH`，执行以下命令（`--profile` 为必填参数）：

```bash
dsh plugin --profile <your-profile-name> add @ztqing4agents/dsh-skill-panel
```

*需联网安装：命令会从 npm registry 拉取所需依赖，可重复执行。*

## 使用说明

### 1. 「我的」

- **浏览与检索**：左侧按「已安装 → 本地 → 内置」分组列出可用技能，支持按名称、描述、来源与插件名搜索，分组可折叠、侧栏可拖宽，工具栏可手动刷新。
- **详情与启停**：选中技能可查看渲染后的 `SKILL.md` 正文、调用名、磁盘真实路径、来源仓库与版本信息；详情头部提供 **「启用技能 / 停用技能」**，内置插件详情里每条技能在「包含的技能」中另有独立开关。
- **添加技能**：点击工具栏 **「＋ 添加技能」**，可填写本地目录（如 `~/my-skills/demo-skill`）、`github:owner/repo` 或完整的 GitHub 链接（支持 `tree/<branch>/<subdir>`）；旁边的下拉箭头可进入宿主「让 Agent 创建技能」模式。
- **市场技能**：已安装的市场技能有新版时会点亮更新圆点，可在这里查看与更新；在「发现」中点 **「在我的技能中查看」** 会跳转到此处并定位同一技能。

### 2. 「发现」

![「发现」页：工具栏含来源、搜索、排序、视图切换与刷新，下方是分类筛选与技能列表](docs/assets/market-page.png)

- **浏览与检索**：按来源（内置 SkillHub / ClawHub 与自定义索引源）切换，并可在「管理索引源…」中添加自定义 Git / `.well-known` JSON 源或隐藏不需要的内置源；配合关键词搜索、场景分类筛选、排序（默认排序 / 最近更新 / 下载量 / 收藏量）、手动刷新，以及工具栏右侧的列表（默认）/ 网格视图切换。
- **安装**：技能安装到 `$DSH_HOME/skills/<name>`（默认 `~/.dsh/skills/<name>`），目录名取自包内 `SKILL.md` 声明的 `name`；安装完成后在新建的对话会话中即可直接调用。
- **更新与卸载**：有新版时可在市场卡片、列表行或详情页点 **「更新」**，原地替换目录并保留启用状态；点 **「卸载」** 会同时清理技能目录与安装记录。详情里的 **「重新检查」** 可立即检查上游版本。

## 注意事项与已知限制

- **重启生效**：DSH 只在启动时读取插件列表，安装、升级或卸载插件后都需重启。
- **技能名规则**：仅支持小写字母、数字与连字符，如 `my-skill`；其他写法会被拒绝。
- **同名不覆盖**：目标目录已有同名技能时，安装会被拦截并提示路径；请先移除旧目录或改用更新。
- **软链只读**：以软链引入的本地技能标记为「软链·只读」，不提供开关，服务端也拒绝写入。

其余细节（按来源分区判定、内置技能开关的作用域、离线表现、访问范围）见 [架构契约](docs/contracts/architecture.md)、[接口契约](docs/contracts/backend-api.md)、[前端契约](docs/contracts/client.md) 与 [索引源契约](docs/contracts/index-sources.md)。

## 本地开发

仓库已包含预构建的 `client.js`，常规安装无需构建步骤；修改前端（`src/client/**`）后执行 `npm install`、`npm run build`，再用 `npm run check` 跑门禁、`npm test` 跑全量单测。本地调试建议在测试 Profile 的 `package.json` 中通过 `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` 挂载，并在 `dsh.profile.bundles` 中注册该插件。维护者开工地图、常用命令与硬约束见 [AGENTS.md](AGENTS.md)。

## 相关推荐

同作者维护的 DeepSeek Harness 生态插件与工程技能：

- **[dsh-notify](https://github.com/Ztqing4Agents/dsh-notify)**（`@ztqing4agents/dsh-notify`）—— 为 DeepSeek Harness 提供原生桌面通知的插件，保留应用原生图标，支持审批、提问与回合结束提醒及点击回到会话。
- **[dev-docs-standards](https://skillhub.cn/skills/indiv-ztqing/dev-docs-standards)**（[GitHub 源码](https://github.com/Ztqing4Agents/Skills/tree/skill/dev-docs-standards)）—— 面向开发文档的标准化编写与门禁规范技能，安装本插件后可在「发现」或「＋ 添加技能」中直接检索安装。

## 致谢

感谢 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)、[dsh-market/dsh-market](https://github.com/dsh-market/dsh-market)、[montersy123/dsh-skill-market](https://github.com/montersy123/dsh-skill-market) 与 [michengai/dsh-skills-manager](https://github.com/michengai/dsh-skills-manager) 在宿主框架、扩展机制与技能管理思路上提供的参考与启发。

## 开源协议

本项目基于 [MIT](LICENSE) 协议开源。
