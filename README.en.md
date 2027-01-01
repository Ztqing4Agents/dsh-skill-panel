# dsh-skill-panel

**English** | [简体中文](README.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-0.4.x-4B6EF5)](#installation) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

A skill management entry for DSH that matches the native Plugins panel in visual and interaction experience, unifying built-in, local, and market skills in one place, with the built-in SkillHub / ClawHub markets and support for custom Git repository and `.well-known` JSON index sources.

![My skills: skills grouped by source alongside details and enable/disable actions for the selected skill](docs/assets/installed-page.png)

## Features

- **One entry for every skill**: built-in, local, and market-installed skills live in one place, classified by their real source; duplicate names keep only the copy that is actually active.
- **Native panel experience**: layout, toolbar, controls, and interactions follow the DSH Plugins panel, staying consistent with the rest of the host.
- **Multi-source market and custom index sources**: browse, search, and one-click install skills from SkillHub / ClawHub and custom index sources in Discover, with installed entries updatable in place; add custom Git repository and `.well-known` JSON index sources, and show or hide built-in sources as needed.
- **Safe toggles and updates**: enabling or disabling only changes the necessary switch field rather than rewriting the whole file; failed updates roll back to the previous version.

## Installation

> ℹ️ DSH reads its plugin list only at startup: **a restart is required after installing or upgrading**. Still on DSH 0.3.x? Install `@ztqing4agents/dsh-skill-panel@1.2.2`.

### Option 1: Desktop App (Recommended)

1. Open the DSH desktop app and go to the **Plugins** page in the sidebar.
2. Click **Add plugin**, enter the package name `@ztqing4agents/dsh-skill-panel` and confirm; to install from source, enter `github:Ztqing4Agents/dsh-skill-panel`.
3. Once the **Skills** entry appears in the sidebar, it is ready to use.

*(The desktop profile is managed exclusively by the Electron client; do not modify it from the CLI.)*

### Option 2: CLI / Custom Profile

Make sure `pnpm` is on your `PATH`, then run (`--profile` is required):

```bash
dsh plugin --profile <your-profile-name> add @ztqing4agents/dsh-skill-panel
```

*An internet connection is required: the command fetches the needed dependencies from the npm registry and can be run repeatedly.*

## Usage

### 1. My skills

- **Browse and search**: skills are grouped as Installed → Local → Built-in in the sidebar, with search by name, description, source, and plugin name, collapsible groups, drag-to-resize width, and a manual **Refresh** in the toolbar.
- **Details and toggles**: select a skill to see its rendered `SKILL.md`, invocation name, real disk path, source repository, and version; the detail header offers **Enable skill / Disable skill**, and built-in plugin details provide an independent switch for each skill under **Included skills**.
- **Add skills**: click **＋ Add skill** in the toolbar and enter a local directory (e.g. `~/my-skills/demo-skill`), `github:owner/repo`, or a full GitHub URL (with `tree/<branch>/<subdir>` supported); the dropdown arrow next to it opens the host's **Let the Agent create a skill** mode.
- **Market skills**: installed market skills light up an update dot when a newer version exists, and can be viewed and updated here; use **View in My skills** from Discover to jump here with the same skill selected.

### 2. Discover

![Discover: toolbar with source, search, sort, view switch, and refresh above category filters and the skill list](docs/assets/market-page.png)

- **Browse and search**: switch sources (built-in SkillHub / ClawHub and custom index sources) and use **Manage index sources…** to add custom Git or `.well-known` JSON sources or hide built-in sources you do not need; combine keyword search, category filters, sorting (Default / Recently updated / Downloads / Favorites), manual **Refresh**, and the **List** (default) / **Grid** view switch on the right side of the toolbar.
- **Install**: skills install to `$DSH_HOME/skills/<name>` (default `~/.dsh/skills/<name>`), named after the `name` declared in `SKILL.md`; newly installed skills can be invoked right away in new chat sessions.
- **Update and uninstall**: when a newer version is available, click **Update** on a market card, list row, or detail pane to replace the directory in place while keeping the enabled state; **Uninstall** removes both the skill directory and the install record. Click **Re-check** in the detail pane to check upstream versions immediately.

## Notes and known limits

- **Restart to apply**: DSH reads its plugin list only at startup, so installing, upgrading, or removing a plugin requires a restart.
- **Skill names**: only lowercase letters, digits, and hyphens are supported, e.g. `my-skill`; other forms are rejected.
- **No silent overwrite**: if a skill with the same name already exists, installation stops and reports the path; remove the old directory or use Update instead.
- **Symlinks are read-only**: local skills brought in through symlinks are marked `symlink · read-only`, have no toggle, and the server refuses writes to them.

More details (classification by source, scope of built-in switches, offline behavior, access scope) live in the [architecture contract](docs/contracts/architecture.md), [API contract](docs/contracts/backend-api.md), [client contract](docs/contracts/client.md), and an [index sources contract](docs/contracts/index-sources.md).

## Local development

The repository ships a prebuilt `client.js`, so regular installation needs no build step; after changing the frontend (`src/client/**`), run `npm install`, `npm run build`, then `npm run check` for the gates and `npm test` for the full test suite. For local debugging, mount the plugin in a test profile's `package.json` via `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` and register it in `dsh.profile.bundles`. The maintainer map, common commands, and hard rules live in [AGENTS.md](AGENTS.md).

## Related projects

DeepSeek Harness plugins and engineering skills maintained by the same author:

- **[dsh-notify](https://github.com/Ztqing4Agents/dsh-notify)** (`@ztqing4agents/dsh-notify`) — native OS desktop notifications for DeepSeek Harness that preserve the native app icon, alert on approvals, questions, and finished turns, and jump back to the session on click.
- **[dev-docs-standards](https://skillhub.cn/skills/indiv-ztqing/dev-docs-standards)** ([GitHub source](https://github.com/Ztqing4Agents/Skills/tree/skill/dev-docs-standards)) — a standardized writing and gate guide for development docs; searchable and installable directly from **Discover** or **＋ Add skill** once this plugin is installed.

## Acknowledgements

Thanks to [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness), [dsh-market/dsh-market](https://github.com/dsh-market/dsh-market), [montersy123/dsh-skill-market](https://github.com/montersy123/dsh-skill-market), and [michengai/dsh-skills-manager](https://github.com/michengai/dsh-skills-manager) for the reference and inspiration across the host framework, extension mechanisms, and skill management.

## License

Open source under the [MIT](LICENSE) license.
