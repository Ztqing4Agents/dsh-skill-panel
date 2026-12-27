# dsh-skill-panel

**English** | [简体中文](README.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-0.4.x-4B6EF5)](#installation) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

A skill panel for the DSH GUI: a Skills entry in the sidebar with a My skills two-column workspace for built-in, local, and market-installed skills, plus a Discover market powered by the SkillHub mirror.

![My skills two-column workspace: a left sidebar grouped into Local / Built-in, and a unified detail pane with a Disable skill action on the right](docs/assets/installed-page.png)

## Features

- **One place for every skill**: built-in, local, and market-installed skills are classified by their real source, and duplicate names keep only the copy the host actually loads.
- **Safe toggles, original file preserved**: enable or disable a skill from its detail pane; only the necessary switch field changes, never the whole file.
- **Browse the market**: switch between the SkillHub and ClawHub mirrors with search, category filters, sorting, manual refresh, and List / Grid views.
- **Install and update**: import third-party skills from a local directory or a GitHub link; market-installed skills support in-place updates (preserving enabled state, rolling back on failure) and clean uninstallation.
- **Native DSH feel**: layout, toolbar, control sizes, and interactions follow the host's Plugins panel.

## Installation

> ℹ️ DSH reads its plugin list only at startup. **Restart DSH after every install or upgrade for changes to take effect.**
> Still on DSH 0.3.x? Install `@ztqing4agents/dsh-skill-panel@1.2.2` (1.2.2 remains undeprecated).

### Option 1: Desktop App (Recommended)

1. Open the DSH desktop app and navigate to the **Plugins** page in the sidebar.
2. Click **Add plugin**, enter the package name below, and confirm (to install from source, use `github:Ztqing4Agents/dsh-skill-panel`):
   ```text
   @ztqing4agents/dsh-skill-panel
   ```
3. Restart the app to see the **Skills** entry in the sidebar.

*(Note: the `desktop` profile is managed exclusively by the Electron client; do not modify it via the CLI.)*

### Option 2: CLI / Custom Profile

Ensure `pnpm` is available on your `PATH`, then run (`--profile` is required):

```bash
dsh plugin --profile <your-profile-name> add @ztqing4agents/dsh-skill-panel
```

*Installation automatically fetches required peer dependencies from the npm registry. Re-running the command is idempotent.*

## Usage

### 1. My skills two-column workspace

- **Two-column workspace**: the left sidebar lists all available skills in the order Installed → Local → Built-in, with live search by name / description / source / plugin name, collapsible groups, and drag-to-resize width; the right pane shows the unified detail view, starting from a welcome state, and on narrow screens opens the detail screen with a back bar.
- **Skill details and toggles**: select any skill in the sidebar to see the rendered `SKILL.md` body, invocation name, real disk path, source repository, and version metadata; the detail header provides **Enable skill / Disable skill** actions, and built-in plugin details offer an independent switch for each skill under **Included skills**.
- **Import third-party skills**: click **＋ Add skill** in the toolbar using any of the following inputs:
  - **Local directory**: e.g. `~/my-skills/demo-skill` (copied into `$DSH_HOME/skills/` after validation)
  - **GitHub shorthand**: `github:owner/repo`
  - **Full GitHub URL**: `https://github.com/owner/repo` or a branch subdirectory `https://github.com/owner/repo/tree/<branch>/<subdir>`
- Click the dropdown arrow next to the button to open the host's **Let the Agent create a skill** mode.

### 2. Discover skill market
![Discover: toolbar (source, search, sort, list / grid toggle, refresh), category filters, and the default single-column list](docs/assets/market-page.png)

- **Browse and search**: switch between data sources (All sources (default) / SkillHub / ClawHub) with keyword search, category filters, sorting (Default / Recently updated / Downloads / Favorites), and a toolbar **Refresh** button that re-reads the first page while keeping the current keyword, filters, and sort; the toolbar's right side switches between **List (default)** and **Grid** views, with the choice saved independently for next time.
- **Installation path and activation**: skills install into `$DSH_HOME/skills/<name>` (default `~/.dsh/skills/<name>`), named after the `name` field in `SKILL.md`. **Newly installed skills are immediately available in new chat sessions** (existing open sessions keep their previous snapshot).
- **Updates and uninstallation**: opening a skill's detail page checks upstream versions automatically with a 5-minute session cache (on desktop, My skills also checks installed market skills automatically and lights up the update dot); click **Refresh** in the toolbar or **Re-check** in the detail pane to force a check. When an update is available, click **Update** on the market card / list row or in the detail pane (replaces the skill directory while preserving its enabled state); click **Uninstall** to remove both the directory and the ledger record. Installed or up-to-date entries offer **View in My skills**, which jumps back to My skills at the same skill; the detail's **Discover** back button returns to the market with the previous search, filters, sort, and scroll position preserved.

## How it works and known limits

- **Restart DSH after installing or upgrading**: DSH reads its plugin list only at startup.
- **Skill names must be lowercase kebab-case**: packages whose name fails `^[a-z0-9]+(?:-[a-z0-9]+)*$` are rejected to prevent host load failures.
- **Duplicate names are never overwritten silently**: if the target directory exists, installation stops and reports the path; use **Update** or remove the old directory first.
- **Symlinked skills are read-only**: symlinked local skills are marked `symlink · read-only`, have no toggle, and the server rejects writes to them.

<details>
<summary>More details (classification, offline behavior, ledger failures, access scope)</summary>

- **Classification** (first match wins): built-in → hidden (counted in the footer) → local (symlink) → installed (install ledger / source metadata / directory name pattern) → local (other manual directories). Duplicate names across scopes are deduplicated by host load priority (project > runtime > user > built-in), showing only the active copy.
- **Built-in switch scope**: built-in toggle states are tracked within this panel only; actual model injection remains controlled by the owning plugin.
- **No version rollback**: updates overwrite the directory in place; to revert, remove the directory and reinstall manually.
- **Offline affects Discover only**: the **My skills** tab stays fully functional offline; Discover shows a full-page error on initial failure and keeps loaded cards with an inline retry banner on refresh failure.
- **Ledger write failure**: if a skill directory installs but the ledger write fails, re-installing is blocked by the duplicate-name check; remove the directory and install again to recover.
- **Local-only access**: all backend routes enforce loopback connections and browser same-origin checks and are never exposed externally.

See the [architecture contract](docs/contracts/architecture.md), [API contract](docs/contracts/backend-api.md), and [client contract](docs/contracts/client.md) for invariants.
</details>

## Local development

The repository ships a prebuilt `client.js`, so standard installation requires no build step. To modify the frontend (`src/client/**`):

```bash
# Install dev dependencies
npm install

# Rebuild the frontend bundle
npm run build

# Gates and full test suite
npm run check
npm test
```

For local debugging, link the plugin in a test profile's `package.json` via `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` and register it in `dsh.profile.bundles`. Maintainer map, commands, and hard rules live in [AGENTS.md](AGENTS.md).

## Recommended skills

Once installed, you can try the author's engineering-standards skill directly from **Discover** or via **＋ Add skill**:

- **[dev-docs-standards](https://skillhub.cn/skills/indiv-ztqing/dev-docs-standards)** ([GitHub source](https://github.com/Ztqing4Agents/Skills/tree/skill/dev-docs-standards)) — a standardized documentation writing and organization guide for Agents to produce clear, consistent technical docs.

## Acknowledgements

This project draws inspiration from and integrates with the following open-source projects:

- **[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)** — the official DSH host framework providing plugin loading, native panel UI patterns, and the underlying skill system.
- **[dsh-market/dsh-market](https://github.com/dsh-market/dsh-market)** — a DSH plugin market ecosystem project informing extension mechanisms and package management flows.
- **[montersy123/dsh-skill-market](https://github.com/montersy123/dsh-skill-market)** — an early DSH skill market project inspiring skill catalog aggregation and distribution.
- **[michengai/dsh-skills-manager](https://github.com/michengai/dsh-skills-manager)** — an open-source DSH skills manager informing local skill state management and organization.

## License

Open source under the [MIT](LICENSE) license.
