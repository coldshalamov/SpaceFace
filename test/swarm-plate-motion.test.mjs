import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SWARM_JUICE_CSS as css } from '../src/ui/swarmJuiceHud.js';

// Behaviour read off the stylesheet the HUD actually installs: every live plate
// animation strikes at full ink (no keyframe fades through opacity 0), and the
// round/boss-down plates are hard cuts with no motion of their own.
// a123990e19 [FND:FX-ROUND-TITLE-CARD] retired the old slam/stampin/drop motion
// (the round opens on a hard-cut title slab; boss-down is cut the same way), so
// this reads whatever keyframes the live CSS carries instead of naming dead ones.
test('the live plates strike at full ink', () => {
  const frames = name => css.match(new RegExp('@keyframes ' + name + '\\s*\\{[\\s\\S]*?\\}\\s*\\}'))[0];
  const names = [...css.matchAll(/@keyframes (sf-sj-[\w-]+)/g)].map(m => m[1]);
  assert.ok(names.length > 0, 'the juice stylesheet carries live plate animations');
  for (const name of names) {
    assert.doesNotMatch(frames(name), /opacity:\s*0(?![\d.])/, `${name} must not fade from zero ink`);
  }
  // The round's card and the boss-down plate are hard cuts: no animation, no transition.
  assert.doesNotMatch(css.match(/\.sf-sj__title\s*\{[^}]*\}/)[0], /animation|transition/);
  assert.doesNotMatch(css.match(/\.sf-sj__bossdown\s*\{[^}]*\}/)[0], /animation|transition/);
});
