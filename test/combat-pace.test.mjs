import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import {
  COMBAT_PACE_TIME_SOURCE,
  createTimeEffects,
  readLocalTimeEffectsSnapshot,
} from '../src/core/timeEffects.js';
import { bulletTime } from '../src/systems/bulletTime.js';
import { createCombatPaceController, sampleCombatPacePressure } from '../src/systems/combatPace.js';
import { feel } from '../src/render/feel.js';

const STEP = 1 / 60;

function hostile(id, x = 0, z = 0) {
  return { id, type: 'ship', team: 1, alive: true, pos: { x, z }, data: { ai: { hostileTeams: [0] } } };
}

function shot(x = 0, z = 0) {
  return { type: 'projectile', alive: true, collides: true, pos: { x, z }, ttl: 1 };
}

function fixture() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const ships = [player, ...Array.from({ length: 8 }, (_, i) => hostile(i + 2))];
  const state = {
    mode: 'flight',
    world: { currentSectorId: 'helios', enterSerial: 1 },
    run: { kind: 'adventure' },
    playerId: player.id,
    entities: new Map(ships.map((ship) => [ship.id, ship])),
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, laneEpoch: 1, shipLike: ships, projectiles: [] },
    settings: { gameplay: { adaptiveCombatPace: true } },
  };
  const bus = createBus();
  const timeEffects = createTimeEffects(state);
  const lease = () => readLocalTimeEffectsSnapshot(state).requests[COMBAT_PACE_TIME_SOURCE]?.scale ?? 1;
  return { player, ships, state, bus, timeEffects, lease };
}

function advance(owner, state, ticks) {
  for (let i = 0; i < ticks; i++) owner.update(STEP, state);
}

test('nearby hostile ship and drone density gates live ordnance pressure', () => {
  const { state, player, ships } = fixture();
  ships.length = 5;
  state.entityIndex.projectiles = Array.from({ length: 80 }, () => shot());
  state.entities.values = () => assert.fail('sampling must use the maintained lanes');
  ships.push(
    hostile(20, 721),
    { ...hostile(21), alive: false },
    { ...hostile(22), type: 'wreck' },
    { ...hostile(23), team: 2 },
    { ...hostile(24), data: { ai: { passive: true, hostileTeams: [0] } } },
    { ...hostile(25), data: { ai: { lawful: true } } },
  );
  assert.equal(sampleCombatPacePressure(state, player), 0);

  const drone = { ...hostile(26), type: 'drone' };
  ships.push(drone);
  const closeWithShots = sampleCombatPacePressure(state, player);
  drone.pos.x = 665;
  const edgeWithShots = sampleCombatPacePressure(state, player);
  assert.ok(closeWithShots > edgeWithShots && edgeWithShots > 0);
  drone.pos.x = 0;
  state.entityIndex.projectiles = [
    shot(740),
    { ...shot(), alive: false },
    { ...shot(), ttl: 0 },
    { ...shot(), collides: false },
  ];
  assert.equal(sampleCombatPacePressure(state, player), 1 / 8);
  assert.ok(closeWithShots > 1 / 8);
});

test('sustained pressure eases deterministically between variable pace and full speed', () => {
  const runTrace = () => {
    const fixtureState = fixture();
    const { state, ships, timeEffects, lease } = fixtureState;
    const owner = createCombatPaceController(timeEffects);
    const trace = [];
    for (let tick = 0; tick < 360; tick++) {
      // A one-sample crowd burst must not trigger even at maximum pressure.
      if (tick === 0 || tick === 66) ships.push(...Array.from({ length: 6 }, (_, i) => hostile(i + 50)));
      if (tick === 1) ships.length = 1;
      if (tick === 12) ships.push(...Array.from({ length: 8 }, (_, i) => hostile(i + 2)));
      if (tick === 210) ships.length = 1;
      owner.update(STEP, state);
      trace.push(lease());
    }
    return trace;
  };
  const trace = runTrace();
  assert.deepEqual(runTrace(), trace);
  assert.ok(trace.slice(0, 18).every((scale) => scale === 1));
  assert.ok(trace[40] < 1 && trace[40] > 0.7);
  assert.ok(trace[60] < trace[40] && trace[60] > 0.7);
  assert.equal(trace[190], 0.7);
  assert.ok(trace[216] > trace[210] && trace[216] < 1);
  assert.equal(trace.at(-1), 1);
  assert.ok(trace.every((scale) => scale >= 0.7 && scale <= 1 && Math.round(scale * 100) / 100 === scale));
});

test('adaptive pacing composes with existing leases and clears at lifecycle boundaries without ticks', () => {
  const { state, bus, timeEffects, lease } = fixture();
  const system = Object.create(bulletTime);
  system.init({ state, bus, timeEffects });
  const deck = 'ui:pausing-screen';
  const manual = 'player:bullet-time';
  timeEffects.set(manual, { scale: 0.35 });
  advance(system, state, 200);
  assert.equal(lease(), 0.85);
  assert.equal(timeEffects.getEffectiveScale(), 0.35);

  const settledRevision = readLocalTimeEffectsSnapshot(state).revision;
  advance(system, state, 60);
  assert.equal(readLocalTimeEffectsSnapshot(state).revision, settledRevision);

  timeEffects.set(deck, { scale: 0 });
  state.settings.gameplay.adaptiveCombatPace = false;
  bus.emit('settings:changed', { section: 'gameplay', key: 'adaptiveCombatPace', value: false });
  assert.equal(lease(), 1);
  assert.equal(timeEffects.getEffectiveScale(), 0);
  timeEffects.clear(deck);
  assert.equal(timeEffects.getEffectiveScale(), 0.35);
  timeEffects.clear(manual);

  state.settings.gameplay.adaptiveCombatPace = true;
  for (const event of ['sector:exit', 'jump:chargeStart', 'run:transitioned', 'game:exitToMenu',
    'dock:docked', 'player:death', 'save:restoring', 'save:loaded', 'run:started', 'game:newGame']) {
    advance(system, state, 48);
    assert.ok(lease() < 1, event);
    bus.emit(event);
    assert.equal(lease(), 1, event);
  }
  advance(system, state, 48);
  assert.ok(lease() < 1);
  bus.emit('mode:changed', { mode: 'menu' });
  assert.equal(lease(), 1);
  system.destroy();
});

test('only live Adventure and active Swarm flight build an envelope across world and run lifetimes', () => {
  const { state, timeEffects, lease, player } = fixture();
  const owner = createCombatPaceController(timeEffects);
  const expectNoPace = () => {
    advance(owner, state, 48);
    assert.equal(lease(), 1);
  };
  const expectPace = () => {
    advance(owner, state, 48);
    assert.ok(lease() < 1);
  };
  expectPace();
  state.world.enterSerial++;
  owner.update(STEP, state);
  assert.equal(lease(), 1);
  expectPace();
  state.entityIndex.laneEpoch++;
  owner.update(STEP, state);
  assert.equal(lease(), 1);
  state.ui = { dockedStationId: 9 };
  expectNoPace();
  state.ui.dockedStationId = null;
  state.jump = { state: 'JUMPING' };
  expectNoPace();
  state.jump.state = 'IDLE';
  player.alive = false;
  expectNoPace();
  player.alive = true;
  state.run = { kind: 'lab', phase: 'active' };
  expectNoPace();
  state.run = { kind: 'survival', ruleset: 'boss_circuit', phase: 'active' };
  expectNoPace();
  state.run.ruleset = 'swarm';
  state.run.phase = 'wave_intro';
  expectNoPace();
  state.run.phase = 'active';
  expectPace();
  state.run = { ...state.run };
  owner.update(STEP, state);
  assert.equal(lease(), 1);
});

test('the cue follows the additional slowdown and honors Reduced Motion', () => {
  const { state, timeEffects } = fixture();
  const shake = [];
  state.render = { cameraCtrl: { addTrauma: (amount, cause) => shake.push({ amount, cause }) } };
  state.settings.video = {};
  const presentation = Object.assign(Object.create(feel), { state });
  const frame = () => presentation._updateCombatPaceCue(0.25, { active: false });
  frame();
  timeEffects.set(COMBAT_PACE_TIME_SOURCE, { scale: 0.85 });
  frame();
  const firstCue = state.render.combatPaceVignette;
  assert.ok(firstCue > 0);
  assert.deepEqual(shake, [{ amount: 0.18, cause: 'combatPace' }]);
  timeEffects.set(COMBAT_PACE_TIME_SOURCE, { scale: 0.8 });
  frame();
  assert.ok(state.render.combatPaceVignette > firstCue);
  assert.equal(shake.length, 1);
  timeEffects.set('feel:manual', { scale: 0.35 });
  frame();
  assert.ok(state.render.combatPaceVignette < firstCue);
  timeEffects.clear('feel:manual');
  timeEffects.clear(COMBAT_PACE_TIME_SOURCE);
  frame();

  state.settings.video.motionReduce = true;
  timeEffects.set(COMBAT_PACE_TIME_SOURCE, { scale: 0.85 });
  frame();
  assert.ok(state.render.combatPaceVignette > 0 && state.render.combatPaceVignette < firstCue);
  assert.equal(shake.length, 1);
  presentation._updateCombatPaceCue(0.25, { active: true });
  assert.equal(state.render.combatPaceVignette, 0);
});
