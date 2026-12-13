import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The sim publishes ONE lead each flight tick (state.player.aimLead = { targetId, dx, dz, valid },
// an offset from the target). The world glyph and the minimap's lead cross read it; neither solves its own.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the world glyph and minimap read the sim lead without solving their own', () => {
  const glyph = read('src/render/targetReticle.js'), radar = read('src/ui/chart/chartMinimap.js');
  assert.match(glyph, /player\.aimLead/);
  assert.match(glyph, /rec\.valid === true/);
  assert.match(glyph, /rec\.targetId === sub\.id/);
  assert.match(radar, /state\.player\.aimLead/);
  assert.match(radar, /rec\.valid !== true/);
  assert.match(radar, /rec\.targetId !== tgt\.id/);
  assert.match(radar, /state\.player\.targetId !== tgt\.id/);
  for (const src of [glyph, radar]) {
    assert.doesNotMatch(src, /truthLeadSolution|lineLeadSolution|solveLeadAngle/, 'presentation has no lead solve of its own');
  }
});
