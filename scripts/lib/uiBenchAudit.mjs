// The --audit judges (scripts/ui-bench.mjs --audit). Pure functions over records the in-page
// collector (tools/ui-bench-controls.js `collectAuditText`) gathered from the bench page, over the
// screen's innerText, and over the composited screenshot pixels (scripts/ui-contrast.mjs `measure`).
// Kept out of the bench file so the rules stay testable with no browser:
// test/ui-bench-audit.test.mjs builds the same records by hand.
//
// Hard fails (exit 1 under --audit) only unambiguous defects: text clipped or covered by the
// action/dock bar, dev strings, and text whose hue equals its own fill. Insets, composited
// contrast and off-palette colours are a report the builder reads, never a gate
// (brief ui-screens.ds-bench-audit §3; LEAD ANSWERS 22:15 2026-12-06 override the intent).
// The layout kit check shares its four-rule judge with this file (judgeKitLayout in
// ui-layout-measure.mjs): clipped text with a full-text path is a report here too, and
// measured kit boxes a caller supplies are hard lines (OVERFLOW / CONTROL OVERLAP /
// TOUCH TARGET) under the same tags the kit check reports.
import { measure, luminance, contrast } from '../ui-contrast.mjs';
import { parseCssColor } from '../../tools/ui-bench-controls.js';
import { judgeKitLayout } from './ui-layout-measure.mjs';

// Words that are never copy. Pip and Spanner are deliberately NOT here: they are the shipped crew
// characters (src/ui/orrery/pipSpannerCrew.js), ruled crew, not dev strings (lead, 22:15).
// Dev strings (lead, 22:15): undefined, null, NaN, TODO/FIXME, lorem, [object Object], an
// unresolved i18n key (a dotted lowercase key shown as text), and a raw content id shown as text
// (snake_case with a digit or mk suffix, e.g. wasp_mk2). Word boundaries so "nullable" and
// "Pippin" never hit; TODO/FIXME and NaN stay case-sensitive so prose never trips them.
export const DEV_STRINGS = [
  { pattern: /\bundefined\b/, why: 'the literal "undefined" reached the glass' },
  { pattern: /\bnull\b/, why: 'the literal "null" reached the glass' },
  { pattern: /\bNaN\b/, why: 'the literal "NaN" reached the glass' },
  { pattern: /\bTODO\b|\bFIXME\b/, why: 'an unfinished-work marker reached the glass' },
  { pattern: /\blorem\b/i, why: 'placeholder copy reached the glass' },
  { pattern: /\[object/, why: 'a stringified object reached the glass' },
  { pattern: /\b[a-z][a-z0-9_]+(?:\.[a-z][a-z0-9_]+)+\b/, why: 'a dotted lowercase i18n key shown as text' },
  { pattern: /\b[a-z]{2,}(?:_[a-z0-9]+)*_(?:mk\d+|[a-z]*\d+[a-z]*)\b/, why: 'a raw content id shown as text' },
];

// Starting values, judged by the lead's look at a clean and a dirty report — never gates.
const HUE_WINDOW = 20;      // degrees: text and fill hues within this arc are "the same colour"
const HUE_SAT = 0.30;       // only colours this saturated carry a hue a player can name
const SAME_HUE_MIN_CONTRAST = 3; // WCAG: same hue under 3:1 is a clash; 3:1+ reads clearly (job content.ui-audit-same-hue-luminance)
const LAMP_HUE = [20, 65];  // the amber/orange band the deckplate lamp token (#f2b950, 39°) sits in
const INSET_PX = 12;        // closest a run may sit to its card's edge, scaled by --sf-text-scale
const REPORT_CAP = 24;      // report lines printed per screen before a tail note
const PALETTE_CAP = 12;     // off-palette colours printed per screen before a tail note

const KIT_AUDIT_TAGS = Object.freeze({
  'child-overflow': 'OVERFLOW',
  'control-overlap': 'CONTROL OVERLAP',
  'control-too-small': 'TOUCH TARGET',
});

/** One screen's audit: `{hard, report, palette}` line arrays plus the counts. See judgeAudit. */
export function judgeAudit({ id, viewport = { width: 0, height: 0 }, records = [], screenText = '',
  png = null, file = '', usedColors = [], tokenColors = [], kitBoxes = [] }) {
  const at = `${id || 'screen'}@${viewport.width}x${viewport.height}`;
  const hard = [], report = [], palette = [];
  const devSeen = new Set();
  for (const record of records) {
    const where = record.selector || '(unknown)';
    const quoted = `"${record.text}"`;
    if (record.clipped && record.fullTextPath) {
      report.push(line('CLIP PATH', at, where, quoted, `${clipNote(record.clipped)}, full text reachable (title, focus-expand clamp or aria label)`, file));
    } else if (record.clipped) hard.push(line('CLIP', at, where, quoted, clipNote(record.clipped), file));
    if (record.coveredBy) hard.push(line('COVERED', at, where, quoted, `covered by ${record.coveredBy}`, file));
    for (const [index, { pattern, why }] of DEV_STRINGS.entries()) {
      const hit = pattern.exec(record.text);
      if (!hit) continue;
      devSeen.add(index);
      hard.push(line('DEV', at, where, quoted, `${why} (${hit[0]})`, file));
    }
    const textColour = parseCssColor(record.color);
    const fillColour = record.fill && record.fill.color ? parseCssColor(record.fill.color) : null;
    const same = sameHue(textColour, fillColour);
    if (same) hard.push(line('SAME HUE', at, where, quoted, `hue ${same.hue}° on hue ${same.fillHue}° fill`, file));
    else if (greyOnLamp(textColour, fillColour)) {
      report.push(line('GREY ON LAMP', at, where, quoted, 'unsaturated text on the lamp band, read the pixels', file));
    }
    if (!record.inBar && record.fill && !record.insetExempt
      && Number.isFinite(record.inset) && record.inset < INSET_PX * record.textScale) {
      report.push(line('INSET', at, where, quoted,
        `${fmt(record.inset)}px to its card edge, floor ${fmt(INSET_PX * record.textScale)}px`, file));
    }
    const contrast = measureRun(png, record, viewport);
    if (contrast && contrast.ratio < contrast.required) {
      report.push(line('CONTRAST', at, where, quoted,
        `${contrast.ratio.toFixed(2)}:1 on the composited pixels, needs ${contrast.required}`, file));
    }
  }
  // Measured kit boxes (the layoutProbe shape) under the kit check's own judge. Text-clipped
  // is excluded: the records above already hard-fail it as CLIP, so one defect is one line.
  // Touch targets apply at phone widths, mirroring the kit check's 390px show size.
  if (kitBoxes && kitBoxes.length) {
    const touch = viewport.width > 0 && viewport.width <= 480;
    for (const finding of judgeKitLayout({ boxes: kitBoxes, touch, surfaceId: id || null })) {
      if (finding.rule === 'text-clipped') continue;
      const tag = KIT_AUDIT_TAGS[finding.rule];
      if (!tag) continue;
      hard.push(line(tag, at, finding.victim, finding.occluder ? `"vs ${finding.occluder}"` : '(kit box)', finding.detail, file));
    }
  }
  // A dev string the collector's floors skipped but the screen's innerText still shows.
  if (screenText) {
    for (const [index, { pattern, why }] of DEV_STRINGS.entries()) {
      if (devSeen.has(index)) continue;
      const hit = pattern.exec(screenText);
      if (hit) hard.push(line('DEV', at, '(screen text)', `"${hit[0]}"`, why, file));
    }
    // Wave and Round naming the same counter in one screen is a naming slip, never a failure
    // (lead, 22:15). One report line per screen.
    if (/\bWave\b/.test(screenText) && /\bRound\b/.test(screenText)) {
      report.push(line('WAVE ROUND', at, '(screen text)', '"Wave … Round …"', 'both words name a counter in one screen', file));
    }
  }
  const tokens = new Set(tokenColors);
  for (const { color, uses } of usedColors) {
    if (!tokens.has(color)) palette.push(line('OFF PALETTE', at, '(screen)', `"${color}"`, `${uses} use${uses === 1 ? '' : 's'}`, file));
  }
  return { at, hard, report, palette, file };
}

/** The printed block: one line per defect plus a header, or a single clean line. Every line starts
 * with two spaces and an uppercase tag (never four spaces then `[`, which ui-contrast parses). */
export function formatAudit(result, { cap = REPORT_CAP, paletteCap = PALETTE_CAP } = {}) {
  const at = result?.at || 'screen';
  const hard = result?.hard || [], report = result?.report || [], palette = result?.palette || [];
  const file = result?.file && !result.file.includes('\n') ? result.file : '';
  const counted = `${hard.length} hard, ${report.length} report, ${palette.length} off palette`;
  if (!hard.length && !report.length && !palette.length) {
    return [`  AUDIT CLEAN  ${at}  ${counted}${file ? `  ${file}` : ''}`];
  }
  const lines = [`  AUDIT  ${at}  ${counted}${file ? `  ${file}` : ''}`];
  lines.push(...hard);
  lines.push(...report.slice(0, cap));
  if (report.length > cap) lines.push(`  REPORT TAIL  ${at}  ${report.length - cap} more report lines not printed`);
  lines.push(...palette.slice(0, paletteCap));
  if (palette.length > paletteCap) lines.push(`  PALETTE TAIL  ${at}  ${palette.length - paletteCap} more off-palette colours not printed`);
  return lines;
}

/** The exit rule (T9): --audit hard lines make the cell not ok; the same lines without --audit only
 * grow the finding count, so no existing caller's exit code changes. */
export function applyAuditToCell(cell, result, { enforce = false } = {}) {
  const hard = result?.hard?.length || 0;
  return { ok: !!cell.ok && (!enforce || hard === 0), findingCount: (cell.findingCount || 0) + hard };
}

function line(tag, at, selector, text, numbers, file) {
  return `  ${tag}  ${at}  ${selector}  ${text}  ${numbers}${file ? `  ${file}` : ''}`;
}

function clipNote(clipped) {
  if (clipped.kind === 'card') return `${fmt(clipped.px)}px past its card`;
  return `${fmt(clipped.px)}px cut by a panel that cannot scroll`;
}

function hueSat({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s };
}

function hueArc(a, b) {
  const d = Math.abs(a - b);
  return Math.min(d, 360 - d);
}

function sameHue(text, fill) {
  if (!text || !fill) return null;
  const a = hueSat(text), b = hueSat(fill);
  if (a.s < HUE_SAT || b.s < HUE_SAT || hueArc(a.h, b.h) > HUE_WINDOW) return null;
  const ratio = luminanceRatio(text, fill);
  if (ratio !== null && ratio >= SAME_HUE_MIN_CONTRAST) return null;
  return { hue: Math.round(a.h), fillHue: Math.round(b.h) };
}

function luminanceRatio(text, fill) {
  const effFill = compositeOverBlack(fill);
  const effText = compositeOver(effFill, text);
  const l1 = luminance(effText.r, effText.g, effText.b);
  const l2 = luminance(effFill.r, effFill.g, effFill.b);
  return contrast(l1, l2);
}

function compositeOverBlack(color) {
  const a = color.a ?? 1;
  if (a >= 1) return { r: color.r, g: color.g, b: color.b };
  return { r: color.r * a, g: color.g * a, b: color.b * a };
}

function compositeOver(bg, fg) {
  const a = fg.a ?? 1;
  if (a >= 1) return { r: fg.r, g: fg.g, b: fg.b };
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
}

function greyOnLamp(text, fill) {
  if (!text || !fill) return false;
  const a = hueSat(text), b = hueSat(fill);
  if (a.s >= HUE_SAT || b.s < HUE_SAT) return false;
  return b.h >= LAMP_HUE[0] && b.h <= LAMP_HUE[1];
}

/** Composited-pixel contrast for one run: its rect scaled into image pixels (png.width /
 * viewport.width, so a 2x --phone shot still lands on the right pixels), then scripts/ui-contrast.mjs.
 * A null measure (too few pixels) is skipped, never failed. */
function measureRun(png, record, viewport) {
  if (!png || !viewport.width || !(png.width > 0)) return null;
  const box = record.box || null;
  if (!box || !(box.width >= 1) || !(box.height >= 1)) return null;
  const scale = png.width / viewport.width;
  return measure(toRgb(png), {
    x: Math.round(box.left * scale), y: Math.round(box.top * scale),
    w: Math.max(1, Math.round(box.width * scale)), h: Math.max(1, Math.round(box.height * scale)),
    color: record.color, size: record.fontSize, weight: record.fontWeight,
  });
}

/** pngjs reads RGBA; scripts/ui-contrast.mjs measures RGB. Pass a 3-byte image through untouched. */
function toRgb(png) {
  if (png.data.length === png.width * png.height * 3) return { w: png.width, h: png.height, data: png.data };
  const out = new Uint8Array(png.width * png.height * 3);
  for (let i = 0, j = 0; j < out.length; i += 4, j += 3) {
    out[j] = png.data[i]; out[j + 1] = png.data[i + 1]; out[j + 2] = png.data[i + 2];
  }
  return { w: png.width, h: png.height, data: out };
}

function fmt(value) {
  return Number.isFinite(value) ? String(Math.round(value * 10) / 10) : String(value);
}
