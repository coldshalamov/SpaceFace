// Case-fold for words that arrive in capitals.
//
// The flat system sets its words in sentence case. Much of what a screen shows is written elsewhere —
// simulation receipts, data tables, section labels — in capitals, and a sheet cannot sentence-case a
// string. These helpers case a word or a line at the place it is shown and leave the source alone.
// A string its author wrote with lower case ("Freight Seal Clerk", "Hauler 12") is already cased and
// passes through untouched; only a shouty string (no lower-case letter in it) is folded.

/** True when the text has letters and none of them is lower case. */
export function isShouty(text) {
  const letters = String(text).replace(/[^A-Za-z]/g, '');
  return letters.length > 0 && letters === letters.toUpperCase();
}

const ROMAN = /\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g;

/**
 * Fold a shouty string to sentence case: lower case everywhere, a capital at the start of the string
 * and after sentence punctuation. Acronyms the game writes in capitals (CR) and roman numerals (IV)
 * keep their capitals.
 */
export function shoutyToSentence(text) {
  return String(text).toLowerCase()
    // The acronym and numeral restores run before the sentence pass: the sentence rule capitalizes
    // the first letter of the first letter-run, which would turn "CR" into "Cr" and then leave it
    // (the restores match lower case only). "500 CR DEDUCTIBLE" -> "500 CR deductible", not "500 Cr …".
    .replace(/(?<![a-z])cr(?![a-z])/g, 'CR')
    .replace(ROMAN, (word) => word.toUpperCase())
    .replace(/(^|[.!?]\s+)([^\p{L}]*)(\p{L})/gu, (_, lead, gap, letter) => lead + gap + letter.toUpperCase());
}

/** A short label: "STATUS" -> "Status", "HIRE TOW · 120CR" -> "Hire tow · 120CR"; a cased label as it is. */
export function labelCase(text) { return isShouty(text) ? shoutyToSentence(text) : String(text); }

/**
 * A receipt line leads with its speaker's name or its tag, which the reader cannot tell apart, and may
 * follow with the message: 'MIRA · YARD REGISTRY', 'DISTRESS · DRIVE DEAD · MANIFEST ABOARD.' The lead
 * stays as written; a shouty message is shown in sentence case. A line with no separator is a name
 * ('HAULER 12') unless it carries sentence punctuation, which no name does.
 */
export function labelCaseLine(line) {
  const text = String(line);
  const at = text.indexOf(' · ');
  if (at >= 0) return isShouty(text.slice(at + 3)) ? text.slice(0, at + 3) + shoutyToSentence(text.slice(at + 3)) : text;
  return /[.!?](\s|$)/.test(text) ? labelCase(text) : text;
}

/**
 * A line of ' · '-separated facts, each cased on its own — a table's note mixes its own capitals with
 * written lower case: 'STARTER RECOVERY · 500 CR DEDUCTIBLE · hull insurance' -> 'Starter recovery ·
 * 500 CR deductible · hull insurance'.
 */
export function labelCaseChain(text) {
  return String(text).split(' · ').map(labelCase).join(' · ');
}
