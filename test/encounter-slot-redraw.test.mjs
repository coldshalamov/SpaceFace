// A planned fight the pilot cannot trigger must give its slot to one they can. A new pilot with an
// empty hold used to lose the slot for the whole sector-day.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { encounterDirector, encounterPacingBlockReason } from '../src/systems/encounterDirector.js';
import { isHostileContact } from '../src/data/craftCadence.js';
import { ENCOUNTERS } from '../src/data/encounters.js';

function boot(sectorId, seed = 4242) {
  const sim = createSimulation({ seed, systems: [encounterDirector] });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 100, hull: 100, hullMax: 100, data: { intent: {}, ai: {} },
  });
  const { state } = sim;
  state.playerId = player.id;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.story = { beatIndex: 0 };
  sim.step(1);
  const dir = state.encounterDirector;
  Object.assign(dir, { pending: [], live: {}, window: [], cooldowns: {}, sessionRhythm: { phase: 'tension', enteredAt: 0, dwellS: 0 } });
  dir.pressure.combat = 140;
  dir.lastMeaningfulAt = -1e9;
  const director = sim.registry.get('encounterDirector');
  return {
    state, dir, director,
    queue(shapeId, extra = {}) {
      const item = {
        encounterId: `enc_${sectorId}_0_${shapeId}_0`, shapeId, tier: ENCOUNTERS[shapeId].tier, deck: ENCOUNTERS[shapeId].deck,
        sectorId, dueAt: 0, defers: 0, zoneCenter: { x: 0, z: 0 }, zoneRadius: 400, ships: [], ...extra,
      };
      dir.pending.push(item);
      return item;
    },
    pump(now) { state.simTime = now; director._pump(dir, state, now); },
  };
}

const CASES = [
  ['sector_sker_haven', 'pirate_toll', 'needs cargo'],
  ['sector_pallas_drift', 'minefield_wake', 'needs cargo and story'],
  ['sector_nyx_march', 'bounty_hunter', 'needs a bounty'],
];

for (const [sectorId, shapeId, why] of CASES) {
  test(`${shapeId} (${why}) is replaced at once by a fight a new pilot can meet in ${sectorId}`, () => {
    const t = boot(sectorId);
    assert.equal(t.director._gatesPass(ENCOUNTERS[shapeId], t.state), false, 'the row really is gated');
    t.queue(shapeId);
    t.pump(700);
    assert.equal(t.dir.pending.length, 1, 'still exactly one slot');
    const [next] = t.dir.pending;
    assert.notEqual(next.shapeId, shapeId);
    const shape = ENCOUNTERS[next.shapeId];
    assert.equal(shape.tier, ENCOUNTERS[shapeId].tier);
    assert.equal(shape.deck, 'combat');
    assert.equal(t.director._gatesPass(shape, t.state), true);
    assert.equal(next.dueAt, 700, 'due now, not after another wait');

    const twin = boot(sectorId);
    twin.queue(shapeId);
    twin.pump(700);
    assert.deepEqual(twin.dir.pending[0], next, 'the same seed redraws the same fight');
  });
}

test('a substitute is never on cooldown or already in play', () => {
  const t = boot('sector_nyx_march');
  t.dir.cooldowns.ambush_snare = 5000;
  t.dir.live.held = { id: 'held', shapeId: 'depth_h6_patrol_ambush', deck: 'mystery', tier: 'ambient', phase: 'offer', ids: [] };
  t.queue('pirate_toll');
  t.pump(700);
  assert.ok(!['ambush_snare', 'depth_h6_patrol_ambush'].includes(t.dir.pending[0].shapeId));
});

test('with nothing eligible the row keeps its place and waits', () => {
  const t = boot('sector_vesta_forge');
  const item = t.queue('winnow_throw');
  t.dir.cooldowns.the_last_tow = 5000;
  t.dir.cooldowns.the_deadweight = 5000;
  t.dir.cooldowns.salvage_watch = 5000;
  t.pump(700);
  assert.deepEqual(t.dir.pending, [item]);
  assert.equal(item.defers, 1);
  assert.ok(item.dueAt > 700);
});

test('a customs scan leaves the fight quota alone and stays out of lawless space', () => {
  const t = boot('sector_ceres_belt');
  const scan = t.queue('patrol_scan', { ships: [{ archetype: 'patrol_lawman', level: 1, pos: { x: 500, z: 0 }, factionId: 'faction_scn', context: 'patrol' }] });
  t.pump(700);
  assert.ok(t.dir.live[scan.encounterId], 'the scan ran');
  assert.deepEqual(t.dir.window, []);
  assert.notEqual(encounterPacingBlockReason(t.dir, t.state, ENCOUNTERS.belt_claim_jumpers, 760), 'combat_busy');

  const lawless = boot('sector_sker_haven');
  assert.equal(lawless.director._gatesPass(ENCOUNTERS.patrol_scan, lawless.state), false);
  lawless.queue('patrol_scan');
  lawless.pump(700);
  assert.equal(isHostileContact(ENCOUNTERS[lawless.dir.pending[0].shapeId]), true, 'its slot becomes a fight');
});
