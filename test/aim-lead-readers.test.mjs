import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The sim publishes ONE lead each flight tick (state.player.aimLead = { targetId, dx, dz, valid },
// an offset from the target). The HUD pip and the radar mark read it; neither solves its own.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the HUD pip and the radar read state.player.aimLead and carry no lead solve of their own', () => {
  const hud = read('src/ui/hud.js'), radar = read('src/ui/radar.js');
  assert.match(hud, /simLeadSolution/);
  assert.match(hud, /state\.player\.aimLead/);
  assert.doesNotMatch(hud, /truthLeadSolution|lineLeadSolution/, 'the HUD has no lead solve of its own');
  assert.match(radar, /state\.player\.aimLead/);
  assert.doesNotMatch(radar, /solveLeadSolution|playerProjSpeed/, 'the radar has no lead solve of its own');
  for (const [name, src] of [['hud', hud], ['radar', radar]]) {
    assert.match(src, /rec\.valid\s*(!==|===)\s*true/, `${name} hides the pip when the lead is not valid`);
    assert.match(src, /rec\.targetId\s*!==/, `${name} hides the pip when the lead is for another target`);
    assert.match(src, /state\.player\.targetId\s*!==/, `${name} hides the pip when it is not the current lock`);
  }
});
