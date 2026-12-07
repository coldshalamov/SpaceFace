// The Text scale setting reaches the screens' own fixed sizes (they ignored it before), exactly as
// authored at 100%, never below 12px, and never twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scaledFontSize, scaleDocumentStylesheets, syncTextScaleOwner } from '../src/ui/textScaleOwner.js';

const S = 'var(--sf-text-scale, 1)';

test('a fixed size follows the setting, exact at 100% and floored at 12px', () => {
  assert.equal(scaledFontSize('16px'), `max(min(16px, 12px), calc(16px * ${S}))`);
  assert.equal(scaledFontSize('clamp(14px, 1.2vw, 18px)'), `max(min(clamp(14px, 1.2vw, 18px), 12px), calc(clamp(14px, 1.2vw, 18px) * ${S}))`);
  assert.equal(scaledFontSize('0.9rem'), `max(min(0.9rem, 12px), calc(0.9rem * ${S}))`);
});

test('sizes that already follow something are left alone', () => {
  for (const v of ['', 'inherit', 'small', '0', '0px', '1.2em', '90%', '2ch', 'var(--dp-fs-body)',
    'calc(14px * var(--sf-text-scale, 1))', `max(min(16px, 12px), calc(16px * ${S}))`]) {
    assert.equal(scaledFontSize(v), null, v);
  }
});

function fakeRule(selectorText, fontSize, priority = '') {
  const props = new Map([['font-size', { value: fontSize, priority }]]);
  return {
    selectorText,
    style: {
      getPropertyValue: (p) => (props.get(p) || {}).value || '',
      getPropertyPriority: (p) => (props.get(p) || {}).priority || '',
      setProperty: (p, value, prio) => props.set(p, { value, priority: prio }),
    },
    get size() { return props.get('font-size'); },
  };
}

test('stylesheets are rewritten once, keep !important, skip SVG text, and reach nested rules', () => {
  const plain = fakeRule('.sx-tile__label', '12px', 'important');
  const svg = fakeRule('.con-stage svg text', '11px');
  const nested = fakeRule('.sxb-launch__label', '15px');
  const media = { cssRules: [nested] };
  const sheet = { cssRules: [plain, svg, media] };
  const doc = { styleSheets: [sheet] };
  assert.equal(scaleDocumentStylesheets(doc), 2);
  assert.equal(plain.size.value, `max(min(12px, 12px), calc(12px * ${S}))`);
  assert.equal(plain.size.priority, 'important');
  assert.equal(svg.size.value, '11px', 'SVG labels keep their size; their placement is computed from it');
  assert.equal(nested.size.value, `max(min(15px, 12px), calc(15px * ${S}))`);
  assert.equal(scaleDocumentStylesheets(doc), 0, 'a sheet is rewritten once');
});

test('nothing is installed while the setting is 100%', () => {
  const rule = fakeRule('.x', '14px');
  const doc = { styleSheets: [{ cssRules: [rule] }], head: {}, defaultView: null, addEventListener() {} };
  syncTextScaleOwner(1, doc);
  assert.equal(rule.size.value, '14px');
  syncTextScaleOwner(1.3, doc);
  assert.equal(rule.size.value, `max(min(14px, 12px), calc(14px * ${S}))`);
});
