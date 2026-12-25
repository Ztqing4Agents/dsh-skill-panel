# dsh-skill-panel

**English** | [简体中文](README.md) | [Changelog](CHANGELOG.md)

[![npm package](https://img.shields.io/npm/v/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20package)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![npm downloads](https://img.shields.io/npm/dt/%40ztqing4agents%2Fdsh-skill-panel?label=npm%20downloads)](https://www.npmjs.com/package/@ztqing4agents/dsh-skill-panel) [![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.1-4B6EF5)](#installation) ![Node](https://img.shields.io/badge/Node-%3E%3D20-339933) [![license](https://img.shields.io/github/license/Ztqing4Agents/dsh-skill-panel)](LICENSE)

Skill panel for the DSH GUI: a two-column workspace for built-in, local and market-installed skills, plus a Discover market with list and grid views.

It adds a **Skills** entry to the sidebar with a **My skills** two-column workspace for **built-in skills**, **local skills**, and **market-installed skills**, plus a **Discover** skill market powered by the [SkillHub](https://skillhub.cn) mirror supporting list/grid views, search, installation, in-place updates, and lossless on/off control.

![My skills workspace: a left sidebar grouped into Installed / Local / Built-in, and a unified detail pane with Enable / Disable actions on the right](docs/assets/installed-page.png)

## Features

- **Native look and feel**: the **My skills / Discover** tab names, layout, 52px single-row sticky page header, responsive step-down, two-column detail structure, and sidebar row height all align with DSH's native **Plugins** panel for a seamless experience.
- **Three sources, accurate grouping**: automatically classifies skills into built-in / local / installed based on symlinks, the install ledger, and metadata; duplicate names are deduplicated by host priority so the list always reflects the active copy.
- **Lossless on/off control**: using **Enable skill / Disable skill** on a local or installed skill in its detail pane rewrites only the `disable-model-invocation` field in `SKILL.md`, preserving original line endings (CRLF/LF), BOM, comments, and line order; built-in skills are toggled individually with a `Switch` in the plugin detail's **Included skills** list, with their states persisted in plugin storage.
- **Discover skill market (SkillHub mirror)**: switch across **All sources / SkillHub / ClawHub** with keyword search, category filters, multi-dimensional sorting, a manual refresh button, and infinite scrolling, plus **List (default) / Grid** views; market-installed skills inherit upstream icons and display names.
- **Flexible import and in-place updates**: import third-party skills from local directories or GitHub repository URLs (including subdirectories); market-installed skills support in-place updates from both market cards and detail pages (preserving enabled state with automatic rollback on failure) and complete uninstallation.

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

- **Two-column workspace**: the left sidebar lists all available skills in the order Installed → Local → Built-in, with live search by name / description / source / plugin name, collapsible groups (folded when a group has more than 10 entries, keeping the selected one visible), and drag-to-resize width (228–320px, saved independently); the right pane shows the unified detail view, starting from a welcome state, and on narrow screens opens the detail screen with a back bar.
- **Skill details and toggles**: select any skill in the sidebar to see the rendered `SKILL.md` body, invocation name (selectable and copyable), real disk path, source repository, and version metadata on the right; the detail header provides **Enable skill / Disable skill** actions (outline when enabled; the black primary button is reserved for enabling a disabled skill without an available update), and built-in plugin details offer an independent `Switch` for each skill under **Included skills**.
- **Import third-party skills**: click **＋ Add skill** in the toolbar using any of the following inputs:
  - **Local directory**: e.g. `~/my-skills/demo-skill` (copied into `$DSH_HOME/skills/` after validation)
  - **GitHub shorthand**: `github:owner/repo`
  - **Full GitHub URL**: `https://github.com/owner/repo` or a branch subdirectory `https://github.com/owner/repo/tree/<branch>/<subdir>`
- Click the dropdown arrow next to the button to open the host's **Let the Agent create a skill** mode.

### 2. Discover skill market
![Discover: toolbar (source, search, sort, refresh, list / grid toggle), category filters, and the default single-column list](docs/assets/market-page.png)

- **Browse and search**: switch between data sources (All sources (default) / SkillHub / ClawHub) with keyword search, category filters, sorting (Default / Recently updated / Downloads / Favorites), and a toolbar **Refresh** button that re-reads the first page while keeping the current keyword, filters, and sort; the toolbar's right side switches between **List (default)** and **Grid** views, with the choice saved independently for next time.
- **Installation path and activation**: skills install into `$DSH_HOME/skills/<name>` (default `~/.dsh/skills/<name>`), named after the `name` field in `SKILL.md`. **Newly installed skills are immediately available in new chat sessions** (existing open sessions keep their previous snapshot).
- **Updates and uninstallation**: opening a skill's detail page checks upstream versions automatically with a 5-minute session cache (on desktop, My skills also checks installed market skills automatically and lights up the update dot); click **Refresh** in the toolbar or **Re-check** in the detail pane to force a check. When an update is available, click **Update** on the market card / list row or in the detail pane (replaces the skill directory while preserving its enabled state); click **Uninstall** to remove both the directory and the ledger record. Installed or up-to-date entries offer **View in My skills**, which jumps back to My skills at the same skill; the detail's **Discover** back button returns to the market with the previous search, filters, sort, and scroll position preserved.

## How it works and known limits

### Classification priority (top to bottom, first match wins)

1. **Built-in**: skills shipped with the host or built-in plugins.
2. **Hidden (counted in footer)**: skills in project-level or custom non-global directories.
3. **Local**: skill directories that are symlinks.
4. **Installed**: skills recorded in the install ledger, carrying valid market source metadata, or matching the market naming pattern.
5. **Local**: all other manually placed directories under `$DSH_HOME/skills/`.

*Note: when duplicate skill names exist across scopes, the panel deduplicates by host load priority (project > runtime > user > built-in) and displays only the active copy.*

### Known limits

- **Naming validation**: the host strictly requires lowercase `kebab-case` names (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). Packages whose `SKILL.md` declares an invalid `name` are rejected to prevent host load failures.
- **Duplicate-name protection**: if a directory with the same name already exists, installation halts and reports the path instead of silently overwriting; remove the existing directory first or use **Update** on the market card or detail page.
- **Symlinked skills are read-only**: symlinked local skills are marked `symlink · read-only` without a toggle, and the server rejects write requests to them.
- **Built-in switch scope**: built-in skill toggle states are tracked within this panel only; actual model injection remains controlled by the owning plugin.
- **No version rollback**: updates overwrite the directory in place; to revert to an older version, remove the directory and reinstall manually.
- **Local-only access**: all backend routes enforce loopback connections and browser same-origin checks and are never exposed externally.
- **Offline mode affects Discover only**: the **My skills** tab remains fully functional offline; on the Discover tab, initial load failures show a full-page error while failed refreshes preserve loaded cards with an inline retry banner.
- **Ledger write failure recovery**: if a skill directory installs successfully but the ledger write fails, re-installing is blocked by duplicate-name protection; remove the skill directory and install again to recover.

## Local development

The repository ships a prebuilt `client.js`, so standard installation requires no build step. To modify the frontend (`src/client/**`):

```bash
# Install dev dependencies
npm install

# Rebuild the frontend bundle
npm run build
```

For local debugging, link the plugin in a test profile's `package.json` via `"@ztqing4agents/dsh-skill-panel": "link:/path/to/dsh-skill-panel"` and register it in `dsh.profile.bundles`.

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
