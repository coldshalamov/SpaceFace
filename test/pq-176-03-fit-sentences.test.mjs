// PQ-176.03 — the fit screen says the burst, and each module row carries one live sentence.
//
import test from 'node:test';
import assert from 'node:assert/strict';

import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { buildSlotList, fits, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { airSentenceForId, sustainedFireForFit } from '../src/ui/ship/fitReadout.js';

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

test('fitting an accelerator leaves ordinary fire unlimited and ordnance still draws charge', () => {
  const starter = NEW_GAME_STARTERS.find(s => s.id === 'starter_hitch');
  const fit = fittingsFromDefaultModules(starter.shipId, ['wpn_pulse_laser_s']);
  for (const fittings of [fit, withModule(starter.shipId, fit, SINK_ID)]) {
    const fire = sustainedFireForFit(starter.shipId, fittings);
    assert.equal(fire.limit, 'open');
    assert.equal(fire.seconds, Infinity);
    assert.equal(fire.energyDrawPerS, 0);
    assert.doesNotMatch(fire.sentence, /heat|cool|vent/i);
  }
  for (const id of ['wpn_pulse_laser_s', 'wpn_beam_laser_m', 'wpn_heavy_beam_l', 'unique_veil_cutter', 'unique_lighthouse_heavy_beam']) {
    assert.doesNotMatch(airSentenceForId(id), /heat|cool|vent|capacitor/i, id);
  }
  const rack = sustainedFireForFit('ship_hornet', fittingsFromDefaultModules('ship_hornet', ['wpn_missile_rack_m']));
  assert.ok(rack.energyDrawPerS > 0);
  assert.match(rack.sentence, /ordnance/i);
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
