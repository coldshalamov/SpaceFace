import assert from 'node:assert/strict';
import test from 'node:test';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { audio, AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import { combatVerbRecipe, verbCueCoverage } from '../src/audio/combatVerbCues.js';
import { playRecipe } from '../src/audio/synth.js';
import { createBus } from '../src/core/eventBus.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { surfaceContactFromBodies, withBankStone } from '../src/core/surfaceContact.js';
import { PILOT_LIVE_NODE_IDS, withPilotLiveNodesForTest } from '../src/data/pilotLive.js';
import {
  GOD_RANK_TOTAL, SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID,
  SWARM_RANK_PIERCE_ID, SWARM_RANK_PLATING_ID, SWARM_RANK_SHOT_ID,
} from '../src/data/swarmRanks.js';
import { WEAPONS } from '../src/data/weapons.js';
import { runSession } from '../src/systems/runSession.js';
import { weapons } from '../src/systems/weapons.js';

const gun = WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');

function startSwarm(t) {
  const sim = createSimulation({ seed: 5, systems: [runSession, weapons] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5 });
  for (const [expectedPhase, nextPhase] of [
    ['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active'],
  ]) {
    bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
  }
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  const main = createBus();
  const ear = Object.create(audio);
  ear.now = 1000;
  ear._wallClockMs = () => ear.now;
  ear.init({ state, bus: main, helpers: {} });
  t.after(() => ear.destroy());
  const calls = [];
  ear.play = (recipe, opts) => {
    const voice = { recipe, opts };
    calls.push(voice);
    return voice;
  };
  for (const name of [
    'pilot:nodeTaken', 'run:primitiveRanked', 'combat:fire', 'projectile:bounced', 'projectile:pierced',
  ]) {
    bus.on(name, (payload) => {
      const packet = projectBridgeEvent(name, payload);
      if (name === 'combat:fire') main.emitCommittedPresentation(name, packet.flat);
      else main.emit(name, packet.flat);
    });
  }
  // The owner's own choose: the screen's intent is only taken in the draft phase, and the gun must stay live.
  const pick = (index) => registry.get('runSession').choosePilotCard(state, index);
  return {
    sim, ear, calls, pick,
    picks: registry.get('runSession'),
    fire() {
      const before = state.entityIndex.projectiles.length;
      registry.get('weapons')._serviceProjectileWeapon(
        pilot, { ...gun, defId: gun.id }, gun, true, 100, 1 / 60, state, 0, null,
      );
      return state.entityIndex.projectiles.slice(before);
    },
    take(id) {
      state.run.pilot = { ...state.run.pilot, banked: 1, offer: { cards: [id], rerolls: 0 } };
      pick(0);
      assert.equal(state.run.pilot.offer, null, `accepted ${id}`);
    },
  };
}

test('the first pick is stamped, every rank stamps heavier, and the threshold stings once', (t) => {
  for (const row of verbCueCoverage()) {
    if (row.recipe === 'SILENT') assert.ok(row.owner, row.id);
    else assert.ok(AUDIO_RECIPE_BY_ID[row.recipe], row.id);
  }
  withPilotLiveNodesForTest([...PILOT_LIVE_NODE_IDS], () => {
    const { sim, ear, calls, picks, pick: choose, take } = startSwarm(t);
    const { state, bus } = sim;
    state.run.pilot.banked = 1;
    assert.ok(picks._dealPilotHand());
    const index = state.run.pilot.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
    assert.ok(index >= 0);
    choose(index);
    const pick = combatVerbRecipe('pick:rank');
    const god = combatVerbRecipe('god:stinger');
    assert.deepEqual(calls.map((v) => v.recipe), [pick]);
    assert.ok(ear.rt._priorityBus.gainFor('weaponLoop', ear.now) < 1);
    take(SWARM_RANK_SHOT_ID);
    assert.ok(calls[1].opts.rate < calls[0].opts.rate);

    const ranks = [SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID];
    const build = ranks.flatMap((id) => [id, id, id]);
    assert.equal(build.length + state.run.pilot.nodes.length, GOD_RANK_TOTAL - 1);
    state.run.pilot.nodes.push(...build);
    take(SWARM_RANK_PLATING_ID);
    assert.deepEqual(calls.map((v) => v.recipe), [pick, pick, pick, god]);
    assert.equal(ear.rt._priorityBus.activeEnvelope(ear.now).cueId, 'god:stinger');
    take(SWARM_RANK_PLATING_ID);
    take('bruiser_stagger');
    assert.deepEqual(calls.map((v) => v.recipe), [pick, pick, pick, god, pick, pick]);
    assert.ok(calls[4].opts.rate < calls[2].opts.rate);
    assert.equal(calls[5].opts.rate, calls[4].opts.rate);
  });
});

test('the gun adds a synth layer for each live +1 Shot pick', (t) => {
  const { calls, fire, take } = startSwarm(t);
  const body = combatVerbRecipe('volley:layer');
  const node = () => ({ connect() {}, start() {}, stop() {} });
  const param = () => ({
    cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  });
  const ctx = {
    currentTime: 0,
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: () => ({ ...node(), frequency: param() }),
  };
  assert.equal(fire().length, 1);
  assert.equal(calls.filter((v) => v.recipe === body).length, 0);
  for (const rank of [1, 2]) {
    take(SWARM_RANK_SHOT_ID);
    assert.equal(fire().length, rank + 1);
    const heard = calls.filter((v) => v.recipe === body);
    assert.equal(heard.length, rank, 'one composite voice per ranked shot');
    const voice = playRecipe(ctx, AUDIO_RECIPE_BY_ID[body], node(), heard.at(-1).opts);
    assert.equal(voice.subVoices.length, rank);
  }
});

test('weapon contacts admit distinct bounce and pierce ticks per target per 40 ms', (t) => {
  const { sim, ear, calls, fire, take } = startSwarm(t);
  take(SWARM_RANK_BOUNCE_ID);
  take(SWARM_RANK_PIERCE_ID);
  const rock = sim.spawn({
    type: 'asteroid', radius: 12, pos: { x: 48, z: 0 }, data: withBankStone({}),
  });
  const hull = sim.spawn({ type: 'ship', team: 1, radius: 8, pos: { x: 76, z: 0 } });
  function hit(projectile, target) {
    const point = { x: target.pos.x - target.radius, z: target.pos.z };
    const receipt = surfaceContactFromBodies(projectile, target, {
      point, normal: { x: -1, z: 0 }, velocity: projectile.vel,
    }, sim.state.tick);
    sim.bus.emit('projectile:hit', projectileHitPayload(projectile, target, point, receipt));
    return point;
  }
  const bounce = combatVerbRecipe('bolt:bounce');
  const pierce = combatVerbRecipe('bolt:pierce');
  const contactVoices = () => calls.filter((v) => v.recipe === bounce || v.recipe === pierce);
  const rockPoint = hit(fire()[0], rock);
  const hullPoint = hit(fire()[0], hull);
  ear.now += 39;
  hit(fire()[0], rock);
  hit(fire()[0], hull);
  ear.now += 1;
  hit(fire()[0], rock);
  hit(fire()[0], hull);
  assert.deepEqual(contactVoices().map((v) => [v.recipe, v.opts.position]), [
    [bounce, rockPoint], [pierce, hullPoint], [bounce, rockPoint], [pierce, hullPoint],
  ]);
});
