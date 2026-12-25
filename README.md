# dsh-skill-panel

**简体中文** | [English](README.en.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.1-4B6EF5)](#安装指南) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

Skill panel for the DSH GUI: a two-column workspace for built-in, local and market-installed skills, plus a Discover market with list and grid views.

它在侧栏提供一个「技能」入口，以 **「我的」双栏工作区** 统一管理 **内置技能**、**本地技能** 与 **市场安装技能**，并提供接入 [SkillHub](https://skillhub.cn) 镜像站的 **「发现」** 技能市场，支持列表 / 网格双视图、搜索、安装、原地更新与无损启停控制。

![「我的」双栏工作区：左侧技能侧栏按已安装 / 本地 / 内置分组，右侧统一详情与启用、停用按钮](docs/assets/installed-page.png)

## 核心特性

- **原生一致的交互体验**：「我的 / 发现」页签命名、布局、52px 单行吸顶页头、响应式让位、双栏详情结构及侧栏行高均对齐 DSH 原生「插件」面板，保持一致的操作体验。
- **三源合一，真实归类**：基于磁盘软链、安装台账与元数据自动区分「内置 / 本地 / 已安装」三类技能；同名技能按宿主优先级去重，确保面板展示即模型实际加载的版本。
- **无损启停控制**：在详情页切换本地或已安装技能的「启用技能 / 停用技能」时，仅精确修改目标 `SKILL.md` 中的 `disable-model-invocation` 字段，完整保留原有的换行符（CRLF/LF）、BOM、注释与行序；内置技能在插件详情的「包含的技能」里用独立开关逐条启停，状态独立持久化于插件存储中。
- **「发现」技能市场（SkillHub 镜像）**：支持在 **所有来源 / SkillHub / ClawHub** 间切换，提供关键词搜索、场景分类筛选、多维度排序、工具栏手动刷新及无限滚动分页，并可在 **列表（默认）/ 网格** 双视图间切换；市场安装技能自动继承上游图标与展示名称。
- **灵活导入与原地更新**：支持从本地目录或 GitHub 仓库链接（含子目录）导入第三方技能；市场安装的技能支持在市场卡片与详情页原地更新（保留启用状态、失败自动回滚）以及彻底卸载。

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

- **双栏工作区**：左侧技能侧栏按「已安装 → 本地 → 内置」分组列出所有可用技能，支持按名称 / 描述 / 来源 / 插件名实时搜索、分组折叠（超过 10 条时折叠，选中项自动保留）与拖拽调宽（228–320px，宽度独立保存）；右侧为统一详情，默认显示欢迎态，窄屏选择后进入详情屏并可返回列表。
- **技能详情与启停**：点击侧栏任一技能，右侧可查看渲染后的 `SKILL.md` 正文、调用名（可直接选中复制）、磁盘真实路径、来源仓库与版本信息；详情头部提供 **「启用技能 / 停用技能」** 按钮（已启用时为描边按钮，仅未启用且无更新时为黑色主按钮）；内置插件详情内每条技能在「包含的技能」中提供独立 `Switch` 开关。
- **导入第三方技能**：点击工具栏 **「＋ 添加技能」**，支持以下三种输入方式：
  - **本地目录**：如 `~/my-skills/demo-skill`（校验通过后整份复制至 `$DSH_HOME/skills/`）
  - **GitHub 简写**：`github:owner/repo`
  - **GitHub 完整链接**：`https://github.com/owner/repo` 或指定分支子目录 `https://github.com/owner/repo/tree/<branch>/<subdir>`
- 点击按钮旁的下拉箭头，可直接跳转至宿主「让 Agent 创建技能」模式。

### 2. 「发现」技能市场
![「发现」：工具栏（来源、搜索、排序、刷新、列表 / 网格切换）、分类筛选与默认单列列表](docs/assets/market-page.png)

- **目录浏览与检索**：支持按数据源（所有来源（默认）/ SkillHub / ClawHub）切换，配合关键词搜索、场景分类筛选、排序（默认排序 / 最近更新 / 下载量 / 收藏量）与工具栏 **手动刷新**（只重取第一页，保留当前关键词、筛选与排序）；工具栏右侧可切换 **列表（默认）/ 网格** 两种视图，偏好独立保存，下次打开保持上次选择。
- **安装与生效时机**：技能默认安装至 `$DSH_HOME/skills/<name>`（默认 `~/.dsh/skills/<name>`），目录名取自包内 `SKILL.md` 声明的 `name`。**安装完成后，在新建的对话会话中即可直接调用**（当前已打开的会话仍沿用旧清单）。
- **版本更新与卸载**：打开技能详情时按 5 分钟会话缓存自动检查上游版本（桌面端在「我的」也会为已安装的市场技能自动检查并点亮更新圆点），手动点击工具栏 **「刷新」** 或详情里的 **「重新检查」** 可强制检查；存在新版本时，可直接在市场卡片 / 列表行或详情页点击 **「更新」**（更新会整体替换技能目录并保留启用状态）；点击 **「卸载」** 将同步清理技能目录与安装台账。已安装或已是最新的条目可点击 **「在我的技能中查看」** 跳回「我的」定位同一技能，详情里的 **返回「发现」** 会回到市场并保留原搜索、筛选、排序与滚动位置。

## 机制与已知限制

### 分区判定优先级（自上而下，首个命中即生效）

1. **内置**：随宿主或内置插件提供的技能。
2. **不展示（计入页脚统计）**：项目级、自定义根目录等非用户全局目录中的技能。
3. **本地**：技能目录为符号链接（Symlink）。
4. **已安装**：命中插件安装台账、包含有效市场来源元数据，或目录名符合市场安装命名格式。
5. **本地**：其余位于 `$DSH_HOME/skills/` 下的手工目录。

*注：跨作用域存在同名技能时，面板按宿主加载优先级（项目级 > 运行时 > 用户级 > 内置）去重，仅展示实际生效的那一条。*

### 已知边界与限制

- **命名规范校验**：宿主严格要求技能声明名为小写 `kebab-case`（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）。若市场包内 `SKILL.md` 的 `name` 不符合该规范，插件将拒绝安装以避免宿主无法加载。
- **同名冲突保护**：若目标路径下已存在同名技能目录，安装流程会拦截并提示路径，不会静默覆盖；如需更换版本，请先移除旧目录，或通过市场卡片 / 详情页执行「更新」。
- **软链技能只读**：软链引入的本地技能标记为「软链·只读」且不提供开关，服务端同步拒绝写入操作。
- **内置技能开关作用域**：内置技能的开关状态仅在本面板内部记录与展示，是否向模型注入仍由对应插件自身控制。
- **暂不支持版本回退**：更新操作为覆盖升级，如需回退旧版需手动移除目录后重新安装。
- **仅限本机访问**：所有后端路由均校验本机回环连接与浏览器同源请求，不对外网暴露。
- **离线仅影响「发现」**：网络异常时，「我的」页签不受影响；「发现」首次加载失败会显示整页错误态，已有结果时刷新失败则保留当前列表并在顶部提示重试。
- **台账写入异常处理**：若技能目录已安装成功但台账记录写入失败，再次安装会被同名检查拦截，移除对应技能目录后重新安装即可恢复。

## 本地开发

仓库已包含预构建的 `client.js`，常规安装无需执行构建步骤。如需修改前端界面（`src/client/**`）：

```bash
# 安装开发依赖
npm install

# 重新打包前端产物
npm run build
```

本地调试建议在测试 Profile 的 `package.json` 中通过 `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` 挂载，并在 `dsh.profile.bundles` 中注册该插件。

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
