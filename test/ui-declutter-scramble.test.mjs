// UI-DECLUTTER-1: a decrypt reveal may only draw glyphs the interface faces carry.
// The old noise set used block-drawing characters that rendered as tofu boxes on the station
// dossier, so a job title mid-reveal read as corrupted data.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DECRYPT_NOISE } from '../src/ui/orrery/text.js';

test('decrypt noise stays inside the ASCII the UI faces carry', () => {
  assert.ok(DECRYPT_NOISE.length >= 8, 'the scramble still looks like noise');
  for (const ch of DECRYPT_NOISE) {
    const code = ch.codePointAt(0);
    assert.ok(code > 0x20 && code <= 0x7e, `"${ch}" is not a printable ASCII glyph`);
  }
  // Block-drawing (U+2580–U+259F) and the escape-looking backslash were the two visible failures.
  assert.doesNotMatch(DECRYPT_NOISE, /[\u2580-\u259f\\]/, 'no box-drawing blocks or backslashes');
  assert.doesNotMatch(DECRYPT_NOISE, /[\u25a0-\u25ff]/, 'no geometric-shape tofu');
});
