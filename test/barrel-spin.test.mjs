import assert from 'node:assert/strict';
import test from 'node:test';
import { barrelSpin, turnBarrels } from '../src/combat/barrelSpin.js';
import { RECIPES } from '../src/data/audioRecipes.js';

const def = { spinUpS: 1 }, at = { x: 3, z: 4 };
const hold = (w, held, s, heard) => { for (let i = 0; i < Math.round(s * 60); i++) turnBarrels(w, def, held, 1 / 60, at, { emit: (n, p) => heard.push(p.id) }); };

test('barrels wind up over a second, coast down, and are heard doing each once', () => {
  const w = {}, heard = [];
  assert.equal(barrelSpin(def, w), 0.2);
  assert.equal(barrelSpin({}, w), 1, 'an ordinary gun is never slowed');
  hold(w, true, 1.5, heard);
  assert.equal(barrelSpin(def, w), 1);
  hold(w, false, 0.1, heard); hold(w, true, 0.1, heard);
  assert.deepEqual(heard, ['sfx_emergent_barrels_up', 'sfx_emergent_barrels_down'], 'a feathered trigger does not restart the wind-up');
  hold(w, false, 2, heard);
  assert.ok(Math.abs(barrelSpin(def, w) - 0.2) < 1e-9);
  hold(w, false, 1, heard);
  assert.equal(heard.length, 3);
  for (const id of heard) assert.ok(RECIPES.some(recipe => recipe.id === id), id);
});
