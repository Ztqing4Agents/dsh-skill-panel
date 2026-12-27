# dsh-skill-panel

**简体中文** | [English](README.en.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-0.4.x-4B6EF5)](#安装指南) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

一个给 DSH 图形界面用的技能面板：在侧栏新增「技能」入口，用「我的」双栏工作区统一管理内置、本地与市场安装的技能，并在「发现」里浏览、安装来自 SkillHub 镜像的技能。

![「我的」双栏工作区：左侧技能侧栏按本地 / 内置分组，右侧统一详情与「停用技能」按钮](docs/assets/installed-page.png)

## 核心特性

- **一处管好全部技能**：内置、本地与市场安装的技能按真实来源自动归类，同名技能按宿主加载优先级只保留实际生效的一条。
- **安全启停，原样保存**：详情页一键启用或停用，只改必要的开关字段，不重写整个文件。
- **「发现」逛市场**：在 SkillHub 与 ClawHub 镜像之间切换来源，支持搜索、分类筛选、排序、手动刷新与列表 / 网格双视图。
- **装得上，也更新得了**：从本地目录或 GitHub 链接导入第三方技能；市场安装的技能可原地更新（保留启用状态、失败自动回滚）并彻底卸载。
- **对齐 DSH 原生体验**：页面布局、工具栏、控件尺寸与交互都与宿主「插件」面板保持一致。

## 安装指南

> ℹ️ DSH 仅在启动时读取插件列表，**所有安装或升级操作完成后均需重启 DSH 生效**。
> 仍使用 DSH 0.3.x 的用户请安装 `@ztqing4agents/dsh-skill-panel@1.2.2`（1.2.2 保持未废弃）。

### 方式一：桌面 App 安装（推荐）

1. 打开 DSH 桌面端，进入侧栏 **「插件」** 页面。
2. 点击 **「添加插件」**，输入以下包名并确认（如需从源码安装，可输入 `github:Ztqing4Agents/dsh-skill-panel`）：
   ```text
   @ztqing4agents/dsh-skill-panel
   ```
3. 重启应用后，侧栏将出现 **「技能」** 入口。

*(注：桌面端 Profile 由 Electron 客户端独占，请勿通过命令行操作 `desktop` Profile。)*

### 方式二：CLI / 自定义 Profile 安装

确保 `pnpm` 已加入系统 `PATH`，执行以下命令（`--profile` 为必填参数）：

```bash
dsh plugin --profile <your-profile-name> add @ztqing4agents/dsh-skill-panel
```

*安装过程中会自动从 npm registry 拉取所需的 peer dependencies，请确保网络畅通。重复执行该命令是幂等的。*

## 使用说明

### 1. 「我的」双栏工作区

- **双栏工作区**：左侧技能侧栏按「已安装 → 本地 → 内置」分组列出所有可用技能，支持按名称 / 描述 / 来源 / 插件名实时搜索、分组折叠与拖拽调宽；右侧为统一详情，默认显示欢迎态，窄屏选择后进入详情屏并可返回列表。
- **技能详情与启停**：点击侧栏任一技能，右侧可查看渲染后的 `SKILL.md` 正文、调用名、磁盘真实路径、来源仓库与版本信息；详情头部提供 **「启用技能 / 停用技能」** 按钮，内置插件详情内每条技能在「包含的技能」中提供独立开关。
- **导入第三方技能**：点击工具栏 **「＋ 添加技能」**，支持以下三种输入方式：
  - **本地目录**：如 `~/my-skills/demo-skill`（校验通过后整份复制至 `$DSH_HOME/skills/`）
  - **GitHub 简写**：`github:owner/repo`
  - **GitHub 完整链接**：`https://github.com/owner/repo` 或指定分支子目录 `https://github.com/owner/repo/tree/<branch>/<subdir>`
- 点击按钮旁的下拉箭头，可直接跳转至宿主「让 Agent 创建技能」模式。

### 2. 「发现」技能市场
![「发现」：工具栏（来源、搜索、排序、列表 / 网格切换、刷新）、分类筛选与默认单列列表](docs/assets/market-page.png)

- **目录浏览与检索**：支持按数据源（所有来源（默认）/ SkillHub / ClawHub）切换，配合关键词搜索、场景分类筛选、排序（默认排序 / 最近更新 / 下载量 / 收藏量）与工具栏 **手动刷新**（只重取第一页，保留当前关键词、筛选与排序）；工具栏右侧可切换 **列表（默认）/ 网格** 两种视图，偏好独立保存，下次打开保持上次选择。
- **安装与生效时机**：技能默认安装至 `$DSH_HOME/skills/<name>`（默认 `~/.dsh/skills/<name>`），目录名取自包内 `SKILL.md` 声明的 `name`。**安装完成后，在新建的对话会话中即可直接调用**（当前已打开的会话仍沿用旧清单）。
- **版本更新与卸载**：打开技能详情时按 5 分钟会话缓存自动检查上游版本（桌面端在「我的」也会为已安装的市场技能自动检查并点亮更新圆点），手动点击工具栏 **「刷新」** 或详情里的 **「重新检查」** 可强制检查；存在新版本时，可直接在市场卡片 / 列表行或详情页点击 **「更新」**（更新会整体替换技能目录并保留启用状态）；点击 **「卸载」** 将同步清理技能目录与安装台账。已安装或已是最新的条目可点击 **「在我的技能中查看」** 跳回「我的」定位同一技能，详情里的 **返回「发现」** 会回到市场并保留原搜索、筛选、排序与滚动位置。

## 机制与已知限制

- **安装或升级后需重启 DSH**：DSH 只在启动时读取插件列表。
- **技能名须为 lowercase kebab-case**：不符合 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 的包会被拒绝安装，避免宿主加载失败。
- **同名技能不会静默覆盖**：目标目录已存在时安装会拦截并提示路径；要换版本请用「更新」或先移除旧目录。
- **软链技能只读**：软链引入的本地技能标记为「软链·只读」，不提供开关，服务端也拒绝写入。

<details>
<summary>更多说明（分区判定、离线表现、台账异常、访问范围）</summary>

- **分区判定**（首个命中即生效）：内置 → 不展示（计入页脚统计）→ 本地（软链）→ 已安装（安装台账 / 来源元数据 / 目录名格式）→ 本地（其余手工目录）。跨作用域同名时按宿主加载优先级（项目级 > 运行时 > 用户级 > 内置）只展示生效的一条。
- **内置技能开关作用域**：内置技能的开关状态仅在本面板内部记录与展示，是否向模型注入仍由对应插件自身控制。
- **暂不支持版本回退**：更新操作为覆盖升级，如需回退旧版需手动移除目录后重新安装。
- **离线仅影响「发现」**：「我的」页签不受影响；「发现」首次加载失败会显示整页错误态，已有结果时刷新失败则保留当前列表并提示重试。
- **台账写入异常**：技能目录已装好但台账写入失败时，再次安装会被同名检查拦截，移除对应技能目录后重新安装即可恢复。
- **仅限本机访问**：所有后端路由均校验本机回环连接与浏览器同源请求，不对外网暴露。

机制细节与不变量见 [架构契约](docs/contracts/architecture.md)、[接口契约](docs/contracts/backend-api.md) 与 [前端契约](docs/contracts/client.md)。
</details>

## 本地开发

仓库已包含预构建的 `client.js`，常规安装无需执行构建步骤。如需修改前端界面（`src/client/**`）：

```bash
# 安装开发依赖
npm install

# 重新打包前端产物
npm run build

# 门禁与全量单测
npm run check
npm test
```

本地调试建议在测试 Profile 的 `package.json` 中通过 `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` 挂载，并在 `dsh.profile.bundles` 中注册该插件。维护者开工地图、常用命令与硬约束见 [AGENTS.md](AGENTS.md)。

## 推荐技能

安装本插件后，可以通过「发现」或「＋ 添加技能」直接体验作者维护的工程规范类技能：

- **[dev-docs-standards](https://skillhub.cn/skills/indiv-ztqing/dev-docs-standards)**（[GitHub 源码](https://github.com/Ztqing4Agents/Skills/tree/skill/dev-docs-standards)）——一套面向开发文档的标准化编写与组织规范，帮助 Agent 输出结构清晰、风格一致的技术文档。

## 致谢

本项目的开发与生态接入参考了以下优秀开源项目，在此表示感谢：

- **[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)**——DSH 官方宿主框架，提供了插件加载机制、原生面板交互范式与底层技能系统支持。
- **[dsh-market/dsh-market](https://github.com/dsh-market/dsh-market)**——DSH 插件市场生态项目，为本插件的扩展机制与包管理流程提供了参考。
- **[montersy123/dsh-skill-market](https://github.com/montersy123/dsh-skill-market)**——面向 DSH 的早期技能市场实践项目，为技能目录聚合与分发思路带来了启发。
- **[michengai/dsh-skills-manager](https://github.com/michengai/dsh-skills-manager)**——DSH 技能管理相关开源实现，为本地技能状态管理与组织方式提供了参考。

## 开源协议

本项目基于 [MIT](LICENSE) 协议开源。
