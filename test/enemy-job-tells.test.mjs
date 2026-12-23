import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { ENEMY_JOBS, ENEMY_TELLS, enemyTellJobFor, enemyTellKey } from '../src/data/enemyJobs.js';
import { SWARM_ROSTER, swarmCastDebutWaveFor, swarmEligibleEnemyIds, swarmRosterFor } from '../src/data/swarmMode.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { AUDIO_RECIPE_BY_ID, resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';
import { announcePackPhase, announcePackWindup } from '../src/ai/core/effects.js';
import { PACK_ARCHETYPES, packArchetypeFor } from '../src/data/aiBehaviours.js';
import { createDoctrineTellMethods } from '../src/render/vfx/doctrineTellVfx.js';
import { snapshotDoctrineTell } from '../src/runtime/requiredCombatOutcomes.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

test('the planner, unlocks and warm reserve agree on every first sighting, including the Corsair Wing', () => {
  const first = new Map();
  for (let wave = 1; wave <= 30; wave++) {
    const plan = planWave({ seed: 4242, wave, ruleset: 'swarm', arenaId: 'helios_core' });
    for (const row of [...plan.schedule, ...plan.swarm.roster]) {
      if (!first.has(row.enemyId)) first.set(row.enemyId, wave);
    }
    const legal = new Set(swarmRosterFor(wave).map(row => row.enemyId));
    const warm = swarmEligibleEnemyIds(wave);
    for (const { enemyId } of SWARM_ROSTER) {
      assert.equal(legal.has(enemyId), first.has(enemyId), `${enemyId} at round ${wave}`);
      assert.equal(warm.has(enemyId), first.has(enemyId), `warm ${enemyId} at round ${wave}`);
    }
  }
  assert.equal(first.get('corsair_raider'), 2);
  for (const row of SWARM_ROSTER) {
    assert.equal(row.fromWave, first.get(row.enemyId));
    assert.equal(swarmCastDebutWaveFor(row.enemyId, row.fromWave - 1 || 1), row.fromWave === 1 ? 1 : null);
  }
});

// The telegraph kinds the sim publishes where a ship does not use the plain engine flare.
const KINDS = { mine_layer_jackal: 'wake_mines', tether_control_raider: 'attach_spool', field_anchor_controller: 'field_spool',
  quiet_ghost: 'sensor_ghost', load_tug: 'weapon_charge', lancer_sniper: 'weapon_charge',
  patrol_lawman: 'prow_lamps', customs_cutter: 'dish_glow' };
const cast = [...SWARM_ROSTER.map(row => row.enemyId), 'nest_carrier'];

test('every kind in the Swarm has its own shape and its own voice, through the live telegraph adapters', () => {
  for (const row of Object.values(ENEMY_JOBS)) if (row.job) assert.ok(ENEMY_TELLS[row.job]);
  const bus = createBus();
  const player = { id: 1, alive: true, pos: { x: 260, z: 0 } };
  const state = { tick: 1, simTime: 0, playerId: player.id, mode: 'flight',
    entities: new Map([[1, player]]), run: { kind: 'survival', phase: 'active' } };
  const ctx = { state, bus };
  Object.create(presentationOrchestrator).init(ctx);
  Object.create(presentationAdapters).init(ctx);
  const voices = [], captions = [], lights = [], shapes = new Set(), patterns = new Set();
  bus.on('audio:cue', cue => {
    if (cue.cueId === 'combat.doctrine.setup') voices.push(cue);
  });
  bus.on('presentation:caption', row => { if (row.id === 'combat.doctrine.setup') captions.push(row.text); });
  const fx = Object.assign(Object.create(PowerFx.prototype), {
    time: 0, host: {}, local: {}, reduced: {}, _spark(...args) { lights.push(args); }, _lane() {},
  });
  bus.on('ai:telegraph', p => fx.telegraph(p, state));
  for (const [i, enemyId] of cast.entries()) {
    const hull = { id: i + 2, rot: 0, radius: 12, alive: true, pos: { x: 0, z: 0 },
      data: { runCohort: 'survival', lootTableId: enemyId } };
    const kind = KINDS[enemyId] || 'engine_flare';
    const tell = ENEMY_TELLS[enemyTellKey(kind, hull.data)];
    assert.ok(tell && AUDIO_RECIPE_BY_ID[tell.voice], `${enemyId} has a tell with a real sound`);
    patterns.add(tell.pattern);
    state.entities.set(hull.id, hull);
    state.tick += 120;
    fx.time = state.simTime = state.tick / 60;
    bus.emit('ai:telegraph', { entityId: hull.id, targetId: player.id, tick: state.tick,
      doctrineId: 'any', phase: 'windup', kind, durationTicks: 60 });
    bus.flush();
    assert.equal(voices.length, i + 1, enemyId);
    assert.equal(resolveAudioCueRecipeId(voices[i].id), tell.voice, enemyId);
    assert.ok(captions[i], `${enemyId} is captioned`);
    if (tell.answer) assert.equal(captions[i], tell.answer);
    lights.length = 0;
    fx.time += 0.5;
    fx._sustainTells(state);
    assert.ok(lights.length >= 1 && lights.length <= 2, enemyId);
    shapes.add(JSON.stringify(lights.map(row => [row[0], row[2], row[3], row[5]])));
  }
  assert.equal(patterns.size, cast.length, 'no two kinds share a shape');
  assert.equal(shapes.size, cast.length, 'and no two are drawn in the same place');
  assert.equal(new Set(voices.map(voice => [voice.id, voice.rate].join('/'))).size, cast.length);
});

test('a wind-up lasts at least 0.6 s, except the Wasp chip flare', () => {
  for (const { enemyId } of SWARM_ROSTER) {
    const arch = packArchetypeFor(enemyId, true);
    if (arch?.windupTicks && enemyId !== 'wasp_swarmer') assert.ok(arch.windupTicks >= 36, `${enemyId} ${arch.windupTicks}`);
  }
});

/** The pack brain's own announcements, read by the live tell owner. `worker` adds the lane snapshot. */
function packStage({ worker = false } = {}) {
  const arch = PACK_ARCHETYPES.detonator_dart;
  const dart = { id: 2, occupantGeneration: 5, rot: 0, radius: 6, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { lootTableId: 'detonator_dart', ai: {} } };
  const player = { id: 1, occupantGeneration: 1, rot: 0, radius: 8, alive: true, pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const state = { tick: 10, simTime: 10 / 60, playerId: 1, mode: 'flight', settings: {}, render: {},
    entities: new Map([[1, player], [2, dart]]) };
  const draws = [];
  const lights = [];
  const kit = Object.assign(Object.create(PowerFx.prototype), {
    time: 0, host: {}, local: {}, reduced: {}, _spark() {}, _lane() {},
  });
  const tells = Object.assign(createDoctrineTellMethods({
    DOCTRINE_TELL_KIND: { DETONATOR: 'detonator', FLYBY: 'flyby', GENERIC: 'generic' },
    DOCTRINE_TELL_MIN_LIFE: 0.5, DOCTRINE_TELL_POOL: 4, DOCTRINE_TELL_PULSE: 0.11, SPR_FLASH: 1, SPR_PUFF: 3,
  }), {
    _scene: {}, state, _powerFx: kit, _burst: 1, _c0: { set() {} }, _c1: { set() {} },
    _doctrineTells: Array.from({ length: 4 }, () => ({ alive: false })), _doctrineTellActive: 0,
    _ent: id => state.entities.get(id), _playerPos: () => player.pos, _isReduced: () => false,
    _emitJuiceCue() {}, _eventLight(...args) { lights.push(args); }, _spawnSprite() {},
    _doctrineTellOnScreen: () => true, _spawnParticle(x, z) { draws.push([x, z]); },
  });
  const bus = { emit(name, p) {
    const receipt = worker ? snapshotDoctrineTell(state, p) : p;
    if (name === 'ai:telegraph') { kit.telegraph(receipt, state); tells._onAiTelegraph(receipt); }
    else tells._onDoctrineTellPhase(receipt);
  } };
  const rec = { id: dart.id, generation: dart.occupantGeneration, arch, entity: dart };
  return { arch, state, dart, player, kit, tells, draws, lights,
    live: () => tells._doctrineTells.filter(slot => slot.alive),
    windup: () => announcePackWindup(bus, rec, state.tick, player),
    phase: (name, strike) => announcePackPhase(bus, rec, state.tick, player, arch.doctrineId, name, strike) };
}

for (const worker of [false, true]) {
  test(`a dart's fuse follows its own nose, commits without firing, and breaks off once (${worker ? 'worker' : 'in process'})`, () => {
    const stage = packStage({ worker });
    stage.windup();
    const [slot] = stage.live();
    assert.equal(slot.path.follow, 'fuse');
    assert.equal(slot.path.halfWidth, stage.dart.radius, 'the hull is the weapon, so the lane is hull-wide');
    assert.equal(slot.path.range, 150);
    assert.equal(stage.lights.length, 1);

    stage.state.tick += stage.arch.windupTicks;
    stage.phase(stage.arch.strikePhase, true);
    assert.equal(stage.live().length, 1, 'the fuse warns until contact');
    assert.equal(slot.launched, true);
    stage.player.pos = { x: 0, z: 150 };
    stage.tells._updateDoctrineTells(0.2);
    assert.equal(slot.path.heading, 0, 'the committed dive does not bend toward the pilot');
    assert.equal(slot.path.range, 150);
    assert.equal(stage.lights.length, 1, 'commitment is not a second attack');

    stage.draws.length = 0;
    stage.state.tick += 5;
    stage.phase('breakaway', false);
    assert.equal(stage.live().length, 0);
    assert.equal(stage.kit.tells.size, 0, 'the fuse lights go out with the lane');
    assert.equal(stage.draws.length, 4, 'two jaws open and two path edges withdraw');
    stage.phase('breakaway', false);
    stage.tells._updateDoctrineTells(0.2);
    assert.equal(stage.draws.length, 4, 'the same receipt twice relaxes once');
  });
}

test('a deadlier newcomer takes the least dangerous slot and a nuisance never takes a fuse', () => {
  const stage = packStage();
  const at = (id, kind) => {
    stage.state.entities.set(id, { id, occupantGeneration: 1, rot: 0, radius: 6, alive: true,
      pos: { x: id, z: 0 }, vel: { x: 0, z: 0 }, data: {} });
    stage.tells._onAiTelegraph({ entityId: id, targetId: 1, kind, durationTicks: 60, tick: stage.state.tick });
  };
  for (const id of [11, 12, 13]) at(id, 'detonator_fuse');
  at(14, 'scan_sweep');
  at(15, 'detonator_fuse');
  assert.deepEqual(stage.live().map(slot => slot.entityId).sort(), [11, 12, 13, 15]);
  at(16, 'scan_sweep');
  assert.deepEqual(stage.live().map(slot => slot.entityId).sort(), [11, 12, 13, 15]);
});

/** A real spawn, the pack brain's own announcements, and every live reader of them. */
function hullStage(enemyId, { worker = false } = {}) {
  const arch = PACK_ARCHETYPES[enemyId];
  const data = makeEnemySpawnSpec(enemyId, 5, { x: 0, z: 0 }).data;
  data.runCohort = 'survival'; // waveMaterialization stamps this on every wave hull
  const hull = { id: 2, occupantGeneration: 4, rot: 0, radius: 16, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data };
  const player = { id: 1, occupantGeneration: 1, rot: 0, radius: 8, alive: true,
    pos: { x: 220, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const state = { tick: 120, simTime: 2, playerId: 1, mode: 'flight', settings: {}, render: {},
    run: { kind: 'survival', phase: 'active' }, entities: new Map([[1, player], [2, hull]]) };
  const sparks = [], lanes = [], jaws = [], voices = [], captions = [];
  const kit = Object.assign(Object.create(PowerFx.prototype), { time: 2, host: {}, local: {}, reduced: {},
    _spark(...args) { sparks.push(args); }, _lane(...args) { lanes.push(args); } });
  const tells = Object.assign(createDoctrineTellMethods({
    DOCTRINE_TELL_KIND: { DETONATOR: 'detonator', FLYBY: 'flyby', GENERIC: 'generic' },
    DOCTRINE_TELL_MIN_LIFE: 0.5, DOCTRINE_TELL_POOL: 4, DOCTRINE_TELL_PULSE: 0.11, SPR_FLASH: 1, SPR_PUFF: 3,
  }), {
    _scene: {}, state, _powerFx: kit, _burst: 1, _c0: { set() {} }, _c1: { set() {} },
    _doctrineTells: Array.from({ length: 4 }, () => ({ alive: false })), _doctrineTellActive: 0,
    _ent: id => state.entities.get(id), _playerPos: () => player.pos, _isReduced: () => false,
    _emitJuiceCue() {}, _eventLight() {}, _spawnSprite() {},
    _doctrineTellOnScreen: () => true, _spawnParticle(x, z) { jaws.push([x, z]); },
  });
  const bus = createBus();
  const ctx = { state, bus };
  Object.create(presentationOrchestrator).init(ctx);
  Object.create(presentationAdapters).init(ctx);
  bus.on('audio:cue', cue => { if (cue.cueId === 'combat.doctrine.setup') voices.push(cue); });
  bus.on('presentation:caption', row => { if (row.id === 'combat.doctrine.setup') captions.push(row.text); });
  const receive = p => (worker ? snapshotDoctrineTell(state, p) : p);
  bus.on('ai:telegraph', p => { const r = receive(p); kit.telegraph(r, state); tells._onAiTelegraph(r); });
  bus.on('ai:doctrinePhase', p => tells._onDoctrineTellPhase(receive(p)));
  const rec = { id: hull.id, generation: hull.occupantGeneration, arch, entity: hull };
  /** Draw one frame `seconds` into the wind-up. */
  const frame = seconds => {
    sparks.length = lanes.length = 0;
    kit.time = 2 + seconds;
    kit._sustainTells(state);
    return { sparks: sparks.slice(), lanes: lanes.slice() };
  };
  return { arch, hull, data, kit, tells, jaws, voices, captions, frame,
    windup() { announcePackWindup(bus, rec, state.tick, player); bus.flush(); },
    phase(name, strike) {
      state.tick += 20;
      announcePackPhase(bus, rec, state.tick, player, arch.doctrineId, name, strike);
      bus.flush();
    } };
}

for (const worker of [false, true]) {
  const lane = worker ? 'worker' : 'in process';
  test(`the Lawman's wind-up is two white prow lamps, lanes down the run and a siren (${lane})`, () => {
    const stage = hullStage('patrol_lawman', { worker });
    stage.windup();
    assert.equal(stage.voices.length, 1);
    assert.equal(resolveAudioCueRecipeId(stage.voices[0].id), ENEMY_TELLS.prow_lamps.voice);
    assert.ok(AUDIO_RECIPE_BY_ID[ENEMY_TELLS.prow_lamps.voice], 'the siren is a real recipe');
    assert.deepEqual(stage.captions, ['Get behind it.']);
    const { sparks, lanes } = stage.frame(0.4);
    assert.equal(sparks.length, 2);
    for (const row of sparks) assert.ok(row[14] >= row[12] && row[0] > 0, 'white, on the prow');
    assert.ok(sparks[0][2] * sparks[1][2] < 0, 'one lamp each side');
    assert.equal(lanes.length, 2);
    for (const [ax, az, bx, bz] of lanes) assert.ok(bx > ax + 70 && bz === az, 'both lanes run down the nose');
    assert.equal(stage.jaws.length, 0, 'no borrowed red jaws over the lamps');
    stage.phase('extend', false);
    assert.equal(stage.kit.tells.size, 0, 'a broken-off wind-up puts the lamps out');
  });

  test(`the Cutter's dish fills and draws the arc its own guns can fire into (${lane})`, () => {
    const stage = hullStage('customs_cutter', { worker });
    stage.windup();
    assert.equal(resolveAudioCueRecipeId(stage.voices[0].id), ENEMY_TELLS.dish_glow.voice);
    assert.ok(AUDIO_RECIPE_BY_ID[ENEMY_TELLS.dish_glow.voice], 'the whine is a real recipe');
    assert.deepEqual(stage.captions, ['Leave the cone.']);
    const early = stage.frame(0.1);
    const { sparks, lanes } = stage.frame(0.9);
    assert.ok(sparks[0][8] > early.sparks[0][8] && sparks[0][0] > 0, 'the dish on the nose grows');
    const gun = stage.data.weapons.find(weapon => weapon.tracking === 'fixed');
    assert.equal(lanes.length, 2);
    const angles = lanes.map(([ax, az, bx, bz]) => {
      assert.ok(Math.abs(Math.hypot(bx - ax, bz - az) - gun.range) < 1e-6, 'as long as the guns reach');
      return Math.atan2(bz - az, bx - ax);
    }).sort((a, b) => a - b);
    assert.ok(Math.abs(angles[0] + gun.gimbalArc) < 1e-6 && Math.abs(angles[1] - gun.gimbalArc) < 1e-6);
    stage.phase('strike', true);
    assert.equal(stage.kit.tells.size, 0, 'the shots take over from the warning');
  });
}
