/**
 * The translate seat's shared types and the identity fallback.
 *
 * `identityTranslate` is defined here and nowhere else: the page, the toast host and the
 * markdown renderer all import it from this module so the fallback has one spelling.
 */

/** Translate one locale key, with optional `{name}` interpolation parameters. */
export type Translate = (key: string, params?: Record<string, unknown>) => string;

/** Fallback translate used only when a seat is rendered without a locale. */
export const identityTranslate: Translate = (key) => key;
