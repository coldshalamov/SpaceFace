// The speed number is never the loudest type in the flight HUD (advisor call 3, UI ruling 4).
// The weapon and hull readouts are set at --dp-fs-read (about 24 px); no speed numeral may exceed it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const READ_PX = 24;
const files = ['src/ui/orrery/speedDial.js', 'src/ui/orrery/visorInstruments.js']
  .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

test('every .orr-speeddial .orr-numeral font-size is at most the weapon and hull readout size', () => {
  let seen = 0;
  for (const src of files) {
    for (const m of src.matchAll(/\.orr-speeddial[^{}]*\.orr-numeral[^{}]*\{([^}]*)\}/g)) {
      const fs = /font-size:\s*([^;}]+)/.exec(m[1]);
      if (!fs) continue;
      seen++;
      const v = fs[1].trim();
      if (v === 'var(--dp-fs-read)') continue;
      const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
      assert.ok(px, `unparsed numeral size: ${v}`);
      assert.ok(Number(px[1]) <= READ_PX, `speed numeral ${v} is larger than the readout size`);
    }
  }
  assert.ok(seen >= 3, 'expected base, l4 and l5 numeral rules');
});
