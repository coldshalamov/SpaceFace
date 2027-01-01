// The 300-Scrap kinetic turret bought from the Foundry floor must survive leaving the run:
// Resume restores the run's modifiers, and the resumed floor raises the gun again for free —
// no second charge, no lost purchase.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { buildSlotList } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { runSession as runSessionProto } from '../src/systems/runSession.js';
import { ships as shipsProto } from '../src/systems/ships.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { SWARM_FLOOR_PLANS, SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote } from '../src/data/swarmFloor.js';

const HORNET_SLOTS = buildSlotList(SHIPS.find((s) => s.id === 'ship_hornet'));
const SOUTH_GUN = SWARM_FLOOR_PLANS.helios_core.wallGuns.find((g) => g.id === 'foundry-gun-south');
const isTurret = (e) => e.alive !== false && e.data?.swarmFortify?.deviceId === 'kinetic_turret';

test('a bought floor turret is raised again on Resume, without a second charge', async () => {
  const seed = 73311;
  const fittings = Array(HORNET_SLOTS.length).fill(null);
  fittings[0] = 'wpn_pulse_laser_s';
  const owned = { defId: 'ship_hornet', fittings };
  const h = await bootRealPath({
    seed,
    systems: [runSessionProto, shipsProto, survivalRewards, survivalArena, 'weapons', 'physics'],
    hulls: [{ hullId: owned.defId, fittings: owned.fittings, isPlayer: true, pos: { x: 0, z: -600 } }],
  });
  const { state, bus, player } = h;
  const helpers = h.runtime.getHelpers();
  const receipt = (wave) => ({ wave, plan: planWave({ seed, arenaId: FOUNDRY_ARENA_ID, wave, mode: 'swarm' }) });
  try {
    state.player.ownedShips = [owned];
    state.player.activeShipIndex = 0;
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }),
      { arenaId: FOUNDRY_ARENA_ID, wave: 2, phase: 'wave_intro' });
    bus.emit('run:awardRequested', { credits: SOUTH_GUN.price, reason: 'test_stake' });
    bus.emit('run:wavePlanned', receipt(2));
    const pad = state.entityList.find(e => e.alive !== false && e.data?.swarmFloorPad?.padId === 'foundry-gun-south');
    assert.ok(pad, 'the south turret pad stands');
    player.pos.copy(pad.pos);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(pad));
    bus.emit('pickup:collected', { pickupId: pad.id, collectorId: player.id });
    h.step(1);
    const turret = state.entityList.find(isTurret);
    assert.ok(turret, 'the bought turret rises');
    assert.equal(state.run.credits, 0, 'the 300 Scrap left the purse');
    assert.ok((state.run.modifiers || []).some((row) => row && row.kind === 'swarm_wall_gun' && row.price === SOUTH_GUN.price),
      'the purchase stamps a run record the resume slot carries');

    // Leave and Resume: a new run envelope with the saved modifiers, the old turret gone.
    const savedModifiers = structuredClone(state.run.modifiers);
    helpers.removeEntity(turret.id);
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }),
      { arenaId: FOUNDRY_ARENA_ID, wave: 2, phase: 'wave_intro', credits: 0, modifiers: savedModifiers });
    const debits = [];
    bus.on('run:spent', (row) => debits.push(row));
    bus.emit('run:wavePlanned', receipt(2));
    h.step(1);
    assert.ok(state.entityList.find(isTurret), 'the resumed floor raises the bought turret again');
    assert.equal(state.run.credits, 0, 'no second charge');
    assert.equal(debits.length, 0, 'the reinstall spends nothing');
    assert.ok(!state.entityList.some(e => e.alive !== false && e.data?.swarmFloorPad?.padId === 'foundry-gun-south'),
      'the pad does not stand for a gun already bought');
  } finally {
    h.dispose();
  }
});
