// Locale-aware number formatting (PRO-03).
//
// The bug this exists to end: player-visible numbers were formatted with a PINNED 'en-US' tag, so a
// German player read "12,345" where their locale writes "12.345". Two call sites already had the
// right idea — src/combat/playerDefeat.js grew a local formatCredits() for exactly this — but the
// HUD kept hardcoding 'en-US', and the pattern had nowhere shared to live. This is that place.
//
// Lives in src/core/ (not src/ui/) so sim-side code — the combat defeat receipts — can share the
// one formatter without importing presentation. It deliberately adds NO dependency:
// Intl.NumberFormat is already what toLocaleString uses.
//
// The locale is resolved in this order, and every step has a reason:
//   1. an explicit tag (the caller knows better);
//   2. state.settings.locale — the player's own choice, which is the authoritative source and may
//      differ from the runtime locale (settings can be read before setGameLocale has been applied);
//   3. currentGameLocale() — the live runtime locale;
//   4. 'en-US' — the shipped default, and the only tag we trust exists.
//
// Every Intl call is guarded: a malformed or unsupported tag throws a RangeError in some engines,
// and a number readout must never be the thing that breaks a frame.

import { currentGameLocale } from '../localization/sourceText.js';

export const FALLBACK_NUMBER_LOCALE = 'en-US';

export function resolveNumberLocale(state, explicit) {
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const chosen = state && state.settings && typeof state.settings.locale === 'string'
    ? state.settings.locale.trim()
    : '';
  if (chosen) return chosen;
  try {
    const live = currentGameLocale();
    if (typeof live === 'string' && live.trim()) return live.trim();
  } catch {
    // no runtime locale available (headless, or the localization module is not initialized)
  }
  return FALLBACK_NUMBER_LOCALE;
}

/**
 * A grouped integer in the player's locale: 12345 -> "12,345" (en-US) / "12.345" (de-DE).
 * Non-finite input collapses to "0" rather than printing "NaN" into the HUD.
 */
export function formatNumber(value, state, options) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const tag = resolveNumberLocale(state, options && options.locale);
  try {
    return safe.toLocaleString(tag, options && options.intl);
  } catch {
    try {
      return safe.toLocaleString(FALLBACK_NUMBER_LOCALE, options && options.intl);
    } catch {
      return String(Math.round(safe));
    }
  }
}

/**
 * The ONE credit readout. "12,345 cr" in the player's locale, grouped by formatNumber.
 * Negative values keep their sign ("-50 cr"); options.sign adds "+" for positive amounts
 * ("+250 cr"). options.unit overrides the 'cr' suffix (e.g. 'Scrap'); options.bare omits
 * the unit entirely for callers that compose their own suffix. Never re-implement per
 * screen — INFERENCE_CLASSES.md guards this with test/player-money-format.test.mjs.
 */
export function formatCredits(value, state, options) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const magnitude = formatNumber(Math.round(Math.abs(safe)), state, options);
  const sign = safe < 0 ? '-' : (options && options.sign && safe > 0 ? '+' : '');
  const unit = options && options.bare ? '' : ` ${(options && options.unit) || 'cr'}`;
  return `${sign}${magnitude}${unit}`;
}

/** The common case: a rounded credit/quantity readout in the player's locale. */
export function formatCount(value, state, options) {
  return formatNumber(Math.max(0, Math.round(Number(value) || 0)), state, options);
}

const COUNT_WORDS_SMALL = Object.freeze([
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
]);

/**
 * The ONE singular/plural chooser. `pluralWord(1, 'leg')` is "leg",
 * `pluralWord(3, 'leg')` is "legs"; pass both arms for irregular nouns
 * (`pluralWord(n, 'trophy', 'trophies')`) and for verb agreement
 * (`pluralWord(n, 'was taken', 'were taken')`). Never re-implement per screen —
 * `INFERENCE_CLASSES.md` guards this with test/player-counts.test.mjs.
 */
export function pluralWord(count, singular, plural) {
  const n = Number(count);
  const whole = Number.isFinite(n) ? Math.abs(Math.round(n)) : 0;
  return whole === 1 ? singular : (plural == null ? `${singular}s` : plural);
}

/**
 * "<n> <noun>" with the count in the player's locale: counted(3, 'entry')
 * is "3 entries". options.words spells counts 0..9 ("three crates") — the old
 * saveLoad countPhrase behaviour; options.bare drops the numeral and returns
 * just pluralWord (same as calling pluralWord directly).
 */
export function counted(count, singular, plural, state, options) {
  const word = pluralWord(count, singular, plural);
  if (options && options.bare) return word;
  const n = Math.max(0, Math.round(Number(count) || 0));
  const figure = options && options.words && n < COUNT_WORDS_SMALL.length
    ? COUNT_WORDS_SMALL[n]
    : formatCount(n, state, options);
  return `${figure} ${word}`;
}

/**
 * True when this tag actually renders a grouping separator. Used by tests and by the pseudo-locale
 * audit; false means the tag is a valid locale that simply groups nothing (e.g. some CJK locales
 * do not group by default), which is correct behaviour, not a bug.
 */
export function localeGroupsThousands(tag) {
  const grouped = formatNumber(1234567, null, { locale: tag });
  return /[^\d]/.test(grouped.replace(/-/g, ''));
}
