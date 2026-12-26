/**
 * The page stylesheet, assembled from three real CSS files.
 *
 * Two sources, and only two: the host's `--dsw-*` tokens, and the rule bodies of the
 * host's own Plugins page, transcribed with a `skc_` prefix. Host class names are
 * build-hashed and cannot be reused; the rule bodies are stable, so they are copied
 * verbatim instead of reinvented. Nothing here declares a `--dsw-*` variable - overriding
 * a host token is `ctx.theme.overrideTokens`'s job, and a second copy would outlive an
 * uninstall.
 *
 * The one transparent literal (`border-color:#0000`) is the host's own.
 *
 * Assembly order is tokens -> layout -> feature. The source rules write a primitive's
 * class once (`.skc_x`); the build and the test loaders expand every primitive class in a
 * selector prelude to `.skc_x.skc_x` (specificity 0,2,0) with the same values. Since 0.2.3
 * the primitives' CSS is installed by the renderer while the page mounts, i.e. after this
 * stylesheet, so at equal specificity the host would win and the declaration would be
 * lost silently - a 20px box padded by 10px on each side has no room left for its icon.
 * Raising specificity is the only fix that keeps the values; a single-class rule on such
 * an element is the same bug waiting to happen (docs/contracts/visual.md A.9).
 */
import tokens from './host-shell/tokens.css';
import layout from './host-shell/layout.css';
import feature from './shared/feature.css';

/** Prefix every class of this page carries, so no host class name is reused. */
const PREFIX = 'skc_';

/** The style element identity the host lets a plugin own. */
const STYLE_ID = 'dsh-skill-panel/client.css';

/**
 * Build a class name from one of this stylesheet's own keys.
 * @param {...(string|null|undefined)} names - camelCase keys declared in the stylesheet.
 * @returns {string} the class attribute value.
 */
export function cn(...names: Array<string | null | undefined>): string {
  // Call sites pass optional class names (`cn('cardIcon', className)`), so a missing one
  // must simply be absent - never `skc_undefined` in the DOM. Strings keep their exact
  // old behaviour, empty string included (`cn('')` has always been `skc_`, and
  // `test/styles.test.mjs` pins that).
  return names
    .filter((name) => typeof name === 'string')
    .map((name) => `${PREFIX}${name}`)
    .join(' ');
}

/** The stylesheet text. */
const CSS: string = [tokens, layout, feature].join('\n');

/**
 * Install the stylesheet once per document, keyed by the plugin's own hook.
 * @returns {void}
 */
export function injectStyles(): void {
  if (typeof document === 'undefined') return;
  const selector = `style[data-plugin-css=${JSON.stringify(STYLE_ID)}]`;
  if (document.querySelector(selector) !== null) return;
  const tag = document.createElement('style');
  tag.dataset.pluginCss = STYLE_ID;
  tag.textContent = CSS;
  document.head.appendChild(tag);
}
