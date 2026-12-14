import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { input } from '../src/systems/input.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { applyLaneCameraFrame, laneCameraFramePayload } from '../src/core/simLaneCommands.js';
import { tableWorldToScreen } from '../src/render/tabletopPolicy.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { wingMorale } from '../src/systems/wingMorale.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { SCANNER_CONTACT_RANGE, isHostileToPlayer } from '../src/systems/scannerReadModel.js';

const view = { width: 1920, height: 1080 };
const seed = 4242;

function startRound(startWave) {
  const sim = createSimulation({
    seed,
    systems: [
      input, autoTargetAssist, spawnBudget, runSession, combat, combatOutcome,
      wingMorale, swarmArena, survivalWave, survivalRun,
    ],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn(makeShipEntitySpec('ship_hornet', {
    isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, factionId: 'faction_free',
  }));
  state.playerId = player.id;
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core', startWave });
  bus.emit('run:loadoutReady', { source: 'crucible:launch', arenaId: 'helios_core' });
  for (let i = 0; i < 120 && state.run.phase !== 'active'; ++i) {
    if (state.run.phase === 'arena_intro') bus.emit('run:arenaIntroComplete', {});
    if (state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', { wave: state.run.wave });
    sim.step();
  }
  assert.equal(state.run.phase, 'active');
  assert.equal(state.run.wave, startWave);
  // Frame the gate ring too. Without flight physics the arrivals stay at their spawn points.
  applyLaneCameraFrame(state, laneCameraFramePayload({
    frameOriginX: 0, frameOriginZ: 0, eyeX: 0, eyeY: 400, eyeZ: 0,
    quatX: -Math.SQRT1_2, quatY: 0, quatZ: 0, quatW: Math.SQRT1_2,
    displayFov: 90, displayNear: 1, displayFar: 2000,
  }, view.width / view.height));
  return { sim, state, player };
}

// Use the radar's hostility decision, independent of the selector under test.
function contacts(state, player) {
  return [...state.entities.values()].filter(e => e.alive && e.data?.runCohort === 'survival'
    && isHostileToPlayer(e, player.team, state)
    && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) <= SCANNER_CONTACT_RANGE);
}

for (let wave = 1; wave <= 5; wave++) {
  test(`Swarm round ${wave}: Tab locks a hostile on every press with a live contact`, (t) => {
    const { sim, state, player } = startRound(wave);
    const keyboard = sim.registry.get('input');
    t.after(() => {
      keyboard.destroy();
      sim.registry.get('autoTargetAssist').destroy();
      sim.dispose();
    });
    const project = (pos, out) => tableWorldToScreen(state, view, pos, out);
    keyboard.ingestLaneDomEvent({ type: 'viewport', ...view });
    let presses = 0, locks = 0, misses = 0;
    let seenScatter = false;
    sim.bus.on('target:noneInReach', () => misses++);
    for (let tick = 0; tick < 180; tick += 12) {
      if (tick) sim.runTicks(11);
      // Hit the opening wing and its reinforcements. Equal-mass Wasps fly behind
      // the lowest id. The real kill receipt makes wingMorale scatter the survivors.
      if (tick === 24 || tick === 108) {
        const wasps = contacts(state, player).filter(e => e.data.defId === 'ship_wasp');
        if (wasps.length > 1) sim.registry.get('combat').kill(wasps.sort((a, b) => a.id - b.id)[0], player.id);
      }
      const enemies = contacts(state, player);
      if (!enemies.length) { sim.step(); continue; }
      const stamped = presses % 2 === 1;
      sim.helpers.worldToScreen = stamped ? project : undefined;
      const before = misses;
      keyboard.ingestLaneDomEvent(flightKeyDownDescriptor(state, {
        code: 'Tab', key: 'Tab', timeStamp: 1000 + tick * 1000 / 60,
      }));
      sim.step();
      keyboard.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'Tab' }));
      const edge = state.input.selectEdges[0];
      assert.equal(edge?.kind, 'tab');
      assert.equal(Array.isArray(edge.seen), stamped);
      if (edge.seen?.length && enemies.every(e => e.data.morale === 'scattered')) seenScatter = true;
      presses++;
      if (before === misses && state.player.targetKind === 'hostile' && enemies.some(e => e.id === state.player.targetId)
        && (!edge.seen?.length || edge.seen.includes(state.player.targetId))) locks++;
    }
    t.diagnostic(`${locks}/${presses} locks, ${misses} noneInReach`);
    assert.ok(presses >= 2, 'pressed with and without a projector');
    assert.equal(misses, 0);
    assert.equal(locks, presses);
    if (wave === 3) assert.ok(seenScatter, 'Hot Potato put a scattered pack alone on screen');
  });
}
