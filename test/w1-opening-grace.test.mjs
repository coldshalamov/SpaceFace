// W1-OPENING-GRACE — a bump in the flying lesson is an accident, not a crime.
//
// Until the dock beat (the span openingQuiet covers) a collision kill or collision hit by the
// player on harbour traffic is an accident: outcome 'accident', no charge, no heat, no standing,
// no hunter. Gunfire, a collision that ends a sustained assault, and anything after the dock beat
// are priced by the ordinary law. Payloads mirror the real emitters (entity:killed with
// `cause`/`presentation`, combat:damage with `origin: { kind: 'collision' }`).
//
// Run: node --test test/w1-opening-grace.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { heat, isPlayerWanted } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { factions } from '../src/systems/factions.js';
import { openingContactGrace } from '../src/onboarding/openingQuiet.js';

const SECTOR = 'sector_tethys_junction';

function boot({ opening }) {
  const sim = createSimulation({ seed: 43117, systems: [lawSecurity, heat, factions] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 30;
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.onboarding = opening
    ? { active: true, finished: false, currentBeat: 1, beatDoneAt: { tether: 28 } }
    : { active: false, finished: true, currentBeat: 5, beatDoneAt: { tether: 28, berth: 50, dock: 50 } };
  state.player.heat = 0;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  // A lawful patrol close enough to see the act: the witness is real, so only the grace can save the pilot.
  sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn',
    pos: { x: 140, z: 0 }, hull: 80, hullMax: 80, radius: 8, data: { ai: { lawful: true } },
  });
  const berthHauler = () => sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free',
    pos: { x: 80, z: 0 }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' } },
  });
  const adjudicated = [];
  const receipts = [];
  bus.on('law:killedAdjudicated', (p) => adjudicated.push(p));
  bus.on('law:reportIncidentReceipt', (p) => receipts.push(p));
  return { sim, state, bus, berthHauler, adjudicated, receipts };
}

function killPayload(run, victim, overrides = {}) {
  return {
    id: victim.id,
    killerId: run.state.playerId,
    type: 'ship',
    pos: { x: victim.pos.x, z: victim.pos.z },
    victimClass: 'hauler',
    factionId: 'faction_free',
    factionLawful: false,
    targetHostileToPlayer: false,
    ...overrides,
  };
}

function hit(run, victim, extra = {}) {
  run.bus.emit('combat:damage', {
    attackerId: run.state.playerId,
    targetId: victim.id,
    factionId: 'faction_free',
    factionLawful: false,
    targetHostileToPlayer: false,
    applied: 5,
    ...extra,
  });
}

test('the one opening grace covers a collision for exactly the opening span', () => {
  // One predicate for the hit, the kill and the heat ledger (fair start, 2026-12-13).
  assert.equal(openingContactGrace({ onboarding: { active: true, finished: false, beatDoneAt: { rope: 1 } } }, 'collision'), true);
  assert.equal(openingContactGrace({ onboarding: { active: true, finished: false, beatDoneAt: { dock: 5 } } }, 'collision'), false);
  assert.equal(openingContactGrace({ onboarding: { active: false, finished: true } }, 'collision'), false);
  assert.equal(openingContactGrace({}, 'collision'), false);
});

test('opening: ramming two berth haulers is an accident, with no heat, no charge and no standing change', () => {
  const run = boot({ opening: true });
  run.bus.emit('game:started', {}); // seed faction standings so there is a baseline to compare
  const standingBefore = JSON.stringify(run.state.factions.faction_free);
  for (let i = 0; i < 2; i++) {
    const victim = run.berthHauler();
    // the ram's contact harm, then the kill
    hit(run, victim, { origin: { kind: 'collision' }, impactorId: run.state.playerId });
    run.state.simTime += 1;
    run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'ship_collision' }));
    run.state.simTime += 1;
  }
  assert.equal(run.adjudicated.length, 2, 'the law still publishes its one witness truth per kill');
  for (const truth of run.adjudicated) {
    assert.equal(truth.outcome, 'accident');
    assert.equal(truth.kind, null, 'an accident carries no charge kind');
  }
  assert.equal(run.receipts.length, 0, 'no incident is filed');
  assert.equal(run.state.player.heat, 0, 'no heat');
  assert.equal(isPlayerWanted(run.state), false, 'two opening rams leave the pilot un-WANTED');
  assert.equal(JSON.stringify(run.state.factions.faction_free), standingBefore,
    'no standing change with the victim faction');
  run.sim.dispose();
});

test('opening: the same kill by gunfire still charges', () => {
  const run = boot({ opening: true });
  const victim = run.berthHauler();
  hit(run, victim);
  run.state.simTime += 1;
  run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'weapon' }));
  assert.equal(run.receipts.length, 1);
  assert.equal(run.receipts[0].kind, 'unlawful_kill');
  assert.notEqual(run.adjudicated[0].outcome, 'accident');
  run.sim.dispose();
});

test('opening: a collision that ends a sustained assault still charges unlawful_kill', () => {
  const run = boot({ opening: true });
  const victim = run.berthHauler();
  for (let i = 0; i < 4; i++) {
    hit(run, victim); // gunfire chips are recorded as harm
    run.state.simTime += 1;
  }
  run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'ship_collision' }));
  assert.equal(run.receipts.length, 1);
  assert.equal(run.receipts[0].kind, 'unlawful_kill');
  assert.equal(run.adjudicated[0].sustainedAssault, true);
  run.sim.dispose();
});

test('opening: a run of rams on one hauler is remembered, so the ram that kills it is an unlawful kill', () => {
  // The grace covers a bump, not a deliberate ramming run: each contact is still recorded as harm
  // (SF-159), so repeated rams on one hull end in the same verdict as repeated gunfire.
  const run = boot({ opening: true });
  const victim = run.berthHauler();
  for (let i = 0; i < 4; i++) {
    hit(run, victim, { origin: { kind: 'collision' }, impactorId: run.state.playerId });
    run.state.simTime += 1;
  }
  run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'ship_collision' }));
  assert.notEqual(run.adjudicated[0].outcome, 'accident', 'a ramming run is not an accident');
  assert.equal(run.adjudicated[0].sustainedAssault, true);
  assert.equal(run.receipts.at(-1).kind, 'unlawful_kill');
  run.sim.dispose();
});

test('a grinding ram is one pass: six contact hits 0.2 s apart then the kill stay an accident in the opening and reckless after it', () => {
  // The collision pair cooldown admits a hit every 12 ticks while two hulls grind, so one clumsy ram
  // can emit many harm events. W-2: contacts closer than 0.75 s are the same pass, never a "run".
  for (const opening of [true, false]) {
    const run = boot({ opening });
    const victim = run.berthHauler();
    for (let i = 0; i < 6; i++) {
      hit(run, victim, { origin: { kind: 'collision' }, impactorId: run.state.playerId });
      run.state.simTime += 0.2;
    }
    run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'ship_collision' }));
    assert.equal(run.adjudicated[0].sustainedAssault, false, `grind is one pass (opening=${opening})`);
    if (opening) assert.equal(run.adjudicated[0].outcome, 'accident');
    else assert.equal(run.receipts.at(-1).kind, 'reckless_kill');
    run.sim.dispose();
  }
});

test('after the dock beat the same collision kill charges reckless_kill as before', () => {
  const run = boot({ opening: false });
  const victim = run.berthHauler();
  hit(run, victim, { origin: { kind: 'collision' }, impactorId: run.state.playerId });
  run.state.simTime += 1;
  run.bus.emit('entity:killed', killPayload(run, victim, { cause: 'ship_collision' }));
  assert.equal(run.receipts.length, 1);
  assert.equal(run.receipts[0].kind, 'reckless_kill');
  assert.ok(run.state.player.heat > 0);
  run.sim.dispose();
});
