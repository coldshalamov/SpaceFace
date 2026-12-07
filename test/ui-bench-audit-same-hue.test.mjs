import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeAudit } from '../scripts/lib/uiBenchAudit.mjs';

// Same-hue luminance gate (job content.ui-audit-same-hue-luminance): a text node is a hard
// SAME HUE only when the hues match AND WCAG contrast is under 3:1. A matching hue at 3:1 or
// more is not reported at all. No browser: records are hand-built like test/ui-bench-audit.test.mjs.

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
const run = (text, over = {}) => ({
  text, selector: 'span.x', color: 'rgb(232, 226, 212)', fontSize: 16, fontWeight: '400', textScale: 1,
  rects: [box(100, 100, 80, 20)], box: box(100, 100, 80, 20),
  fill: null, inset: null, insetExempt: false, inBar: false, clipped: null, coveredBy: null, ...over,
});
const judge = (records, extra = {}) => judgeAudit({
  id: 'test', viewport: { width: 1920, height: 1080 }, records, screenText: '', png: null, file: '.devshots/ui-bench/test.png', ...extra,
});
const tags = (lines, tag) => lines.filter((l) => l.startsWith(`  ${tag}  `));

const AMBER = 'rgb(242, 184, 75)'; // #f2b84b, the chip label ink
const DARK_AMBER_FILL = 'rgb(58, 42, 16)'; // #3a2a10, the dark amber button fill — 7.7:1 under WCAG
const MID_AMBER_FILL = 'rgb(154, 112, 41)'; // #9a7029, a mid amber with similar lightness — 2.5:1

const fill = (color) => ({ color, rect: box(76, 76, 300, 40), radius: 8, alpha: 1, image: false });

test('same-hue luminance: bright amber on dark amber is clean (3:1 or more is not reported at all)', () => {
  const result = judge([run('All stock', { color: AMBER, fill: fill(DARK_AMBER_FILL), inset: 24, insetExempt: false })]);
  assert.deepEqual(tags(result.hard, 'SAME HUE'), [], '7.7:1 amber-on-dark must not be a hard SAME HUE');
  assert.deepEqual(tags(result.report, 'SAME HUE'), [], 'a matching hue at 3:1 or more is not reported at all');
  assert.deepEqual(result.hard, [], 'no hard lines for the clean pair');
  assert.deepEqual(result.report, [], 'no report lines for the clean pair');
});

test('same-hue luminance: amber on a mid amber of similar lightness is hard (under 3:1)', () => {
  const result = judge([run('All stock', { color: AMBER, fill: fill(MID_AMBER_FILL), inset: 24, insetExempt: false })]);
  assert.equal(tags(result.hard, 'SAME HUE').length, 1, '2.5:1 same-hue text on fill is a clash');
  assert.match(tags(result.hard, 'SAME HUE')[0], /"All stock".*hue 39° on hue 38° fill/);
});
