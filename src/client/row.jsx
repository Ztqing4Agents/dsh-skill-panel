/**
 * One skill row: icon, name, description, and the one control the row owns.
 *
 * The icon is a letter avatar (`avatar.js`): the name's first letter on a pastel tile
 * whose colour is derived from the name, so rows are told apart before they are read.
 * It is decoration only - `aria-hidden`, because the name sits right next to it.
 *
 * The row opens the skill's detail view, and there is exactly one way that is allowed to
 * happen (hard constraint 9): the title is a button whose `::after` covers the whole row,
 * while the switch seat floats above it on its own layer. Nothing else in the row is
 * clickable, and the `<li>` itself stays a plain list item. A symlinked skill renders a
 * static read-only marker in the switch's seat instead of a switch, because this panel
 * never writes through a symlink - and the marker is not a control.
 *
 * **Nothing in this row carries a `title` attribute** except the symlink marker. The host's
 * `CardHead` gives neither its title button nor its description a tooltip, and hovering one of
 * our rows used to pop a native tooltip with the kebab name - text the reader never asked for
 * and the host never shows. What the host does instead is describe the button with the
 * description line (`aria-describedby`), which is what this row does too. The kebab name stays
 * visible in one place only, the call name on the detail page.
 */
import { useId } from 'react';
import {
  StateDot, Switch, Tag, IconLinkOutlineRegular, PluginArtworkDefault,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { IconTile } from './icon-tile.jsx';
import { cn } from './styles.js';
import { isPending, rowKey, rowViewState, switchMode } from './model.js';

/**
 * The static marker a symlinked skill carries.
 * @param {{row: object, t: Function}} props - the row and the translate function.
 * @returns {import('react').ReactElement} the marker.
 */
export function ReadonlyTag({ row, t }) {
  return (
    <span className={cn('roTag')} title={t('row.symlinkTitle', { path: row.realPath ?? '' })}>
      <IconLinkOutlineRegular size={12} aria-hidden="true" />
      {t('row.symlinkReadonly')}
    </span>
  );
}

/**
 * The switch seat: a fixed-width progress slot plus the host Switch.
 *
 * No `title` on the switch: the host's `EnableSwitch` only passes one on a read-only seat (to
 * explain why it cannot be flipped), and a normal seat is named by its `label` alone - which
 * the primitive renders as the aria-label. A tooltip here said "Enable {name}" while the
 * control's accessible name said the same thing, and a native tooltip on hover is exactly the
 * behaviour this row is being brought in line with.
 * @param {{row: object, t: Function, pending: boolean, onToggle: Function}} props - row, translate, state, and handler.
 * @returns {import('react').ReactElement} the seat.
 */
export function EnableSwitch({ row, t, pending, onToggle }) {
  return (
    <span className={cn('bundleToggle')}>
      <span className={cn('toggleProgress')} role="status">
        <span className={cn('progressAnnouncement')}>
          {pending ? t('row.applying', { name: row.name }) : ''}
        </span>
        {pending ? <StateDot state="ongoing" /> : null}
      </span>
      <Switch
        checked={row.enabled}
        label={t('row.enable', { name: row.name })}
        disabled={pending}
        onChange={(next) => onToggle(row, next)}
      />
    </span>
  );
}

/**
 * Render one row of the list.
 *
 * The "update available" badge is one `Tag` placed **directly** in `.skc_titleRow`, right after
 * the title button - the same shape the host's own plugin list uses, and that positioning is
 * what makes it line up: the title row is a flex container with `align-items:center`, so a
 * `Tag` that is its own flex child is centred on the title's line box. Wrapping it in a
 * `<span title>` (which is the only way to give the host `Tag` a tooltip, since the primitive
 * forwards no props) demotes it from a flex child to inline content, and inline content is
 * aligned on the baseline - the badge then sits a pixel or two low and can push the title row
 * taller. So: no wrapper, and therefore no tooltip; the target version is stated on the detail
 * page instead.
 *
 * Placement is also part of the click boundary (hard constraint 9): the badge is inside
 * `.skc_titleRow`, **after** the title button and **not** in the action seat - that seat floats
 * above the row's click layer, so a badge there would be a second dead control. Down here the
 * title button's `::after` (inset 0) still paints above it, which is why clicking the badge
 * opens the skill's detail page like the rest of the row. That is also why this element carries
 * no `z-index`, no `position`, no `pointer-events`, no handler, no `tabIndex` and no `style`:
 * any of them would carve a second click target out of a row that must have exactly one. The
 * badge text is readable (not an icon), so a screen reader announces it with the row; there is
 * no `aria-live`, because a screen of thirty rows each announcing itself is noise.
 * @param {{row: object, t: Function, rows: Map<string, object>, onToggle: Function,
 *   onOpen: Function, iconUrl?: string|null, title?: string, hasUpdate?: boolean}} props -
 *   the row, the translate function, per-row runtime state, the switch handler, the detail
 *   handler, the icon its `upstream` identity resolved to (null when it has no identity or no
 *   icon - the tile then draws the letter), the visible title when the caller resolved one
 *   (see `rowTitleOf`), and whether this row has something to install (`hasUpdateOf`; absent
 *   or false draws nothing).
 * @returns {import('react').ReactElement} the row.
 */
/**
 * One builtin provider, shown as a block instead of its rows.
 *
 * The block carries no control at all: the switch lives on each skill inside the provider's
 * page, so here the whole block is the single click target - the same technique as a row
 * (title button + `::after` covering the block, hard constraint 9), with no action seat. Like
 * the host's package card it carries no `title`: the visible package name is the button's
 * accessible name, and `IconTile`'s own `title` prop is the letter avatar's subject, never a
 * DOM attribute.
 * @param {{block: {key: string, provider: string, iconUrl: string|null, skills: object[]},
 *   t: Function, onOpen: Function}} props - the package block, translate and the open handler.
 *   Both package seats draw the same thing: `PluginArtworkDefault` at 36 inside a 48px box -
 *   the host's card / detail-head reading, not its row variant. A package is not a name, so a
 *   letter would be the wrong fallback here; `docs/contracts/client.md` §3.9.2 item 7.
 * @returns {import('react').ReactElement} the block.
 */
export function PluginBlock({ block, t, onOpen }) {
  return (
    <li className={cn('card')} data-skc-plugin={block.provider} data-skc-plugin-pkg={block.key}>
      <div className={cn('cardHead')}>
        <IconTile
          iconUrl={block.iconUrl ?? null}
          title={block.key}
          artwork={<PluginArtworkDefault size={36} />}
        />
        <div className={cn('cardMain')}>
          <div className={cn('titleRow')}>
            <button
              type="button"
              className={cn('cardTitle', 'cardOpen')}
              aria-label={t('row.open', { name: block.key })}
              onClick={() => onOpen?.(block.key)}
            >
              {block.key}
            </button>
          </div>
          <span className={cn('cardDesc')}>{t('plugin.skillsCount', { count: block.skills.length })}</span>
        </div>
      </div>
    </li>
  );
}

export function SkillRow({
  row, t, rows, onToggle, onOpen, iconUrl = null, title, hasUpdate = false,
}) {
  const key = rowKey(row);
  const view = rowViewState(row, rows);
  const reason = rows?.get?.(key)?.reason ?? null;
  const mode = switchMode(row);
  // The visible name only: the kebab name is what the model is invoked by, and it is spelled
  // out on the detail page's call-name line. Putting it in a `title` here produced a native
  // tooltip the host does not have.
  const label = title ?? row.name;
  // The host's `CardHead` describes its title button with its description line instead of a
  // tooltip; one id per row, generated once, shared by the button and the description.
  const descriptionId = useId();
  const end = mode === null
    ? (row.readonlyReason === 'symlink' ? <ReadonlyTag row={row} t={t} /> : null)
    : <EnableSwitch row={row} t={t} pending={isPending(rows, key)} onToggle={onToggle} />;
  return (
    <li className={cn('card')} data-skc-row={key} data-skc-state={view}>
      <div className={cn('cardHead')}>
        <IconTile iconUrl={iconUrl} title={row.name} />
        <div className={cn('cardMain')}>
          <div className={cn('titleRow')}>
            <button
              type="button"
              className={cn('cardTitle', 'cardOpen')}
              aria-label={t('row.open', { name: label })}
              aria-describedby={descriptionId}
              onClick={() => onOpen?.(row)}
            >
              {label}
            </button>
            {hasUpdate === true
              ? <Tag tone="info" className={cn('statusTag')}>{t('row.updateAvailable')}</Tag>
              : null}
          </div>
          <span className={cn('cardDesc')} id={descriptionId}>{row.description}</span>
        </div>
        {end === null ? null : <div className={cn('cardEnd')}>{end}</div>}
      </div>
      {reason === null ? null : <p className={cn('reason')} role="alert">{reason}</p>}
    </li>
  );
}
