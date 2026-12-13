// W1 OPENING GRACE (hostiles): until the first job is accepted or the dock beat ends, the opening is
// quiet. A bump or a thrown rock on harbour traffic is an accident (no incident, no heat, no
// WANTED), no hostile encounter is admitted, and no warrant hunter lands; firing on a hauler is
// still a crime, and after the grace the ordinary rules apply unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { heat, isPlayerWanted } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { factions } from '../src/systems/factions.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { openingHostileQuiet, openingContactGrace } from '../src/onboarding/openingQuiet.js';

const SECTOR = 'sector_tethys_junction';

function boot({ opening = true, jobAccepted = false } = {}) {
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
  if (jobAccepted) state.missions = { ...(state.missions || {}), active: [{ id: 'job-1' }] };
  state.player.heat = 0;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  sim.spawn({ type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: 140, z: 0 }, hull: 80, hullMax: 80, radius: 8, data: { ai: { lawful: true } } });
  const hauler = () => sim.spawn({ type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 80, z: 0 }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' } } });
  const receipts = [];
  bus.on('law:reportIncidentReceipt', (p) => receipts.push(p));
  return { sim, state, bus, hauler, receipts };
}

const hit = (run, victim, extra = {}) => run.bus.emit('combat:damage', {
  attackerId: run.state.playerId, targetId: victim.id, factionId: 'faction_free', factionLawful: false,
  targetHostileToPlayer: false, applied: 5, ...extra,
});

test('the hostile quiet is the opening, ended by the first accepted job or the dock beat', () => {
  assert.equal(openingHostileQuiet({ onboarding: { active: true, finished: false, beatDoneAt: { tether: 1 } } }), true);
  assert.equal(openingHostileQuiet({ onboarding: { active: true, finished: false, beatDoneAt: { tether: 1 } }, missions: { active: [{ id: 'j' }] } }), false,
    'an accepted job ends it even before the rail notices');
  assert.equal(openingHostileQuiet({ onboarding: { active: true, finished: false, beatDoneAt: { dock: 5 } } }), false);
  assert.equal(openingContactGrace({ onboarding: { active: true, finished: false, beatDoneAt: {} } }, 'throw'), true);
  assert.equal(openingContactGrace({ onboarding: { active: true, finished: false, beatDoneAt: {} } }, 'weapon'), false, 'gunfire is never graced');
  assert.equal(openingHostileQuiet({ onboarding: { active: true, finished: false, beatDoneAt: {} },
    missions: { active: [{ id: 'm_1', source: 'storyInstalled' }] } }), true,
  'a contract the story installed (the 47-A cold start) is not a job the pilot took');
});

test('opening: bumps and thrown rocks on a hauler, many and close together, never raise heat or WANTED or open an incident', () => {
  const run = boot();
  const victim = run.hauler();
  for (const origin of [{ kind: 'collision' }, { kind: 'throw' }, { kind: 'thrown_mass' }, { kind: 'collision' }, { kind: 'collision' }]) {
    hit(run, victim, { origin, impactorId: run.state.playerId });
    run.state.simTime += 0.3;
  }
  assert.equal(run.receipts.length, 0, 'no incident');
  assert.equal(run.state.player.heat, 0, 'no heat');
  assert.equal(isPlayerWanted(run.state), false);
  run.sim.dispose();
});

test('opening: firing on a hauler is still a crime and raises heat', () => {
  const run = boot();
  const victim = run.hauler();
  hit(run, victim, { origin: { kind: 'weapon' } });
  run.state.simTime += 1;
  run.bus.emit('entity:killed', { id: victim.id, killerId: run.state.playerId, type: 'ship', pos: { x: victim.pos.x, z: victim.pos.z },
    victimClass: 'hauler', factionId: 'faction_free', factionLawful: false, targetHostileToPlayer: false, cause: 'weapon' });
  assert.ok(run.receipts.length >= 1, 'a charge is filed');
  assert.ok(run.state.player.heat > 0, 'heat rises');
  run.sim.dispose();
});

test('after the grace (job accepted) a thrown rock on a hauler is priced by the ordinary law again', () => {
  const run = boot({ jobAccepted: true });
  assert.equal(openingContactGrace(run.state, 'throw'), false);
  run.sim.dispose();
});

test('the encounter director admits no hostile (combat) shape during the opening and the same shape after it', () => {
  const shape = { id: 'reaver_ambush_probe', deck: 'combat', gates: {} };
  const opening = boot();
  const gate = (state) => encounterDirector._gatesPass.call({ _currentSectorId: () => SECTOR }, shape, state);
  assert.equal(gate(opening.state), false, 'no hostile request in the opening');
  const open = boot({ opening: false });
  assert.notEqual(open.state.onboarding.active, true);
  assert.equal(openingHostileQuiet(open.state), false);
  opening.sim.dispose();
  open.sim.dispose();
});
