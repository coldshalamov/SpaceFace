// PQ-176.03 — the fit screen says the burst, and each module row carries one live sentence.
//
// The live fit readout is fitReadout.js: sustainedFireForFit reads the gun's own energy draw,
// heat and cooling off the same weapon runtime buildWeaponList hands the sim. The module row
// sentences come from the live module data the fit screen displays.

import test from 'node:test';
import assert from 'node:assert/strict';

import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { buildSlotList, fits, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { sustainedFireForFit } from '../src/ui/ship/fitReadout.js';

const SINK_ID = 'mod_thermal_sink_s';

function withModule(shipId, fittings, moduleId) {
  const moduleDef = MODULES.find((row) => row.id === moduleId);
  const shipDef = SHIPS.find((row) => row.id === shipId);
  const slots = buildSlotList(shipDef);
  const next = fittings.slice();
  let index = slots.findIndex((slot, i) => !next[i] && fits(slot, moduleDef));
  if (index < 0) index = slots.findIndex((slot) => fits(slot, moduleDef));
  assert.ok(index >= 0, `${moduleId} has an empty or swappable slot on ${shipId}`);
  next[index] = moduleId;
  return next;
}

test('the starter fit says the burst before the heat stops it', () => {
  const hitch = NEW_GAME_STARTERS.find((starter) => starter.id === 'starter_hitch');
  const fittings = fittingsFromDefaultModules(hitch.shipId, hitch.fittedModules);

  const fire = sustainedFireForFit(hitch.shipId, fittings, null);
  assert.equal(fire.limit, 'heat', 'the starter gun is stopped by heat, not by a made-up timer');
  assert.ok(fire.seconds > 0 && Number.isFinite(fire.seconds), 'the burst is a real length');
  assert.ok(fire.energyDrawPerS > 0, 'energy draw is part of the burst');
  assert.ok(fire.heatPerS > fire.coolingPerS, 'heat outruns cooling, which is why the burst ends');
  assert.ok(fire.coolingPerS > 0, 'cooling is part of the burst');
  const fromRates = fire.heatMax / (fire.heatPerS - fire.coolingPerS);
  assert.ok(Math.abs(fire.seconds - fromRates) < 0.002, 'the burst is heat max over heat minus cooling');
  assert.match(fire.sentence, /holds for .* s before the heat stops it/);
  assert.equal(fire.sentence.includes('\n'), false);
});

test('fitting a heatsink changes how long the gun can keep firing', () => {
  const hitch = NEW_GAME_STARTERS.find((starter) => starter.id === 'starter_hitch');
  const beforeFit = fittingsFromDefaultModules(hitch.shipId, hitch.fittedModules);
  const afterFit = withModule(hitch.shipId, beforeFit, SINK_ID);
  const before = sustainedFireForFit(hitch.shipId, beforeFit, null);
  const after = sustainedFireForFit(hitch.shipId, afterFit, null);
  assert.ok(after.coolingPerS > before.coolingPerS);
  assert.ok(after.seconds > before.seconds);
  assert.notEqual(before.seconds, after.seconds);
  assert.equal(after.energyDrawPerS, before.energyDrawPerS,
    'the sink changes cooling, not the gun\'s energy draw');
});

test('every starter fit and every module the player can fit has one line', () => {
  for (const starter of NEW_GAME_STARTERS) {
    const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
    const fire = sustainedFireForFit(starter.shipId, fittings, null);
    assert.ok(fire.sentence.length > 0, `${starter.id} states a burst`);
    assert.equal(fire.sentence.includes('\n'), false, `${starter.id} states the burst on one line`);
  }
  const missing = MODULES.filter((mod) => typeof mod.sentence !== 'string' || !mod.sentence.trim() || mod.sentence.includes('\n'));
  assert.deepEqual(missing.map((mod) => mod.id), [], 'every module carries one player sentence');
});
