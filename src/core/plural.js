// The ONE singular/plural chooser, with no imports, so modules the title chunk loads before the
// locale owner (src/localization/sourceText.js -> barks) can use it without an import cycle.
// src/core/numberFormat.js re-exports it next to counted(); import from either.

/**
 * `pluralWord(1, 'leg')` is "leg", `pluralWord(3, 'leg')` is "legs"; pass both arms for irregular
 * nouns (`pluralWord(n, 'trophy', 'trophies')`) and for verb agreement
 * (`pluralWord(n, 'was taken', 'were taken')`). Never re-implement per screen —
 * `INFERENCE_CLASSES.md` guards this with test/player-counts.test.mjs.
 */
export function pluralWord(count, singular, plural) {
  const n = Number(count);
  const whole = Number.isFinite(n) ? Math.abs(Math.round(n)) : 0;
  return whole === 1 ? singular : (plural == null ? `${singular}s` : plural);
}
