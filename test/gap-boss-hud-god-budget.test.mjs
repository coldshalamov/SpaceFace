import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createFloorMarksSystem } from '../src/render/floorMarks.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE as STRIDE } from '../src/render/vfx/gpuParticlePool.js';
import { combat } from '../src/systems/combat.js';
import { createCapitalBossEncounters } from '../src/systems/capitalBossEncounters.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  SWARM_RANK_BOUNCE_ID,
  SWARM_RANK_FLAME_ID,
  SWARM_RANK_PIERCE_ID,
  SWARM_RANK_SHOT_ID,
  SWARM_RANK_SHIELD_ID,
} from '../src/data/swarmRanks.js';

test('hostile fire stays at 400 without sacrificing friendly shots', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const enemy = sim.spawn({ type: 'ship', team: 1, pos: { x: 40, z: 0 } });
  const gun = registry.get('weapons');
  const def = WEAPONS.find((row) => row.id === 'wpn_pulse_laser_s');
  const fire = (shooter) => gun._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
  fire(player);
  const friendly = state.entityIndex.projectiles.at(-1);
  const missile = WEAPONS.find((row) => row.id === 'wpn_missile_rack_m');
  gun._spawnProjectile(enemy, { ...missile, defId: missile.id }, missile, 0, player, true, state, {});
  const aimed = state.entityIndex.projectiles.at(-1);
  for (let i = 0; i < 800; i++) fire(enemy);
  const live = state.entityIndex.projectiles.filter((p) => p.alive !== false);
  assert.equal(live.filter((p) => p.team === enemy.team).length, 400);
  assert.ok(live.includes(friendly));
  assert.ok(live.includes(aimed), 'unguided bolts retire before the aimed missile');
  assert.equal(state.entityIndex.projectiles.filter((p) => p.team === enemy.team)[1].alive, false);
});


test('the last drawn hostile leaves fading light for 150 ms, never a second live shot', async t => {
  const { vfx } = await import('../src/render/vfx.js');
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.render ??= {};
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const enemy = sim.spawn({ type: 'ship', team: 1, pos: { x: 40, z: 0 } });
  const gun = registry.get('weapons');
  const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
  const fire = () => gun._spawnProjectile(enemy, { ...def, defId: def.id }, def, 0, null, false, state, {});
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { streakCapacity: 1 });
  const owner = Object.assign(Object.create(vfx), {
    state, _scene: scene, _leanEffects: pool, _trailStreakColor: new THREE.Color(),
    _weaponPresenterLocalizer: (x,z,out) => Object.assign(out,{ x,z }),
    _toLocalXZ: (x,z) => ({ x,z }),
  });
  owner._initWeaponPresenter();
  const presenter = owner._weaponPresenter;
  t.after(() => { presenter.dispose(); pool.dispose(); sim.dispose(); });
  const draw = () => presenter._syncBolts(state.entityIndex.projectiles, 1, null, 1 / 60);
  for (let i = 0; i < 400; i++) fire();
  const old = state.entityIndex.projectiles[0];
  old.pos.y = 25;
  old.vel.y = 30;
  draw();
  assert.ok(presenter.bolts.byEntity.has(old.id));
  const drawn = presenter.bolts.axis.getY(presenter.bolts.byEntity.get(old.id));
  assert.ok(drawn > 0);
  old.pos.y = 90; // Live pose moved ahead after the last presented frame.
  fire();
  draw();
  assert.equal(old.alive, false);
  assert.ok(!presenter.bolts.byEntity.has(old.id));
  assert.equal(presenter.projectileSample.count, 400);
  assert.equal(pool.liveCount('streak'), 1);
  const { opacity: start, x, y, z, ay } = pool.evaluate('streak', 0);
  assert.equal(y, 25);
  assert.equal(ay, drawn);
  draw();
  assert.equal(pool.liveCount('streak'), 1, 'another draw cannot replay the eviction');
  pool.advance(.075);
  const light = pool.evaluate('streak', 0), mid = light.opacity;
  assert.deepEqual([light.x, light.y, light.z], [x, y, z], 'the light never advances like a projectile');
  assert.ok(start > mid && mid > 0);
  fire();
  draw();
  pool.advance(.08);
  assert.equal(pool.evaluate('streak', 0), null, 'a full pool never backlogs a second retirement');
  state.entityIndex.projectiles[2].alive = false;
  draw();
  assert.equal(pool.liveCount('streak'), 0, 'ordinary removal under pressure is not a cap eviction');
  fire();
  fire();
  draw();
  assert.equal(pool.liveCount('streak'), 1, 'a fresh retirement can use the freed slot');
});

test('ambient streak turnover respects birth order after low slot reuse and preserves a thrown hull', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { streakCapacity: 4 });
  const streak = (life, priority) => pool.spawnStreak(0,0,0,0,0,life,1,2,0,1,1,1,.8,priority);
  try {
    const thrown = streak(1, .98);
    const short = streak(.01,.3);
    const oldest = streak(1,.3);
    streak(1,.3);
    pool.advance(.02);
    assert.equal(streak(1,.3), short);
    streak(1,.3);
    const retired = slot => pool.families.streak.data[slot * STRIDE + 28] > -9999;
    assert.equal(retired(oldest), true);
    assert.equal(retired(short), false);
    assert.equal(retired(thrown), false);
    const hero = streak(1,1);
    for (let i = 0; i < 20; i++) streak(1,.5);
    assert.equal(retired(thrown), false);
    assert.equal(retired(hero), false);
  } finally { pool.dispose(); }
});

test('a kill scar survives ambient overflow and a new boss mark lands on that frame', () => {
  const marks = createFloorMarksSystem(new THREE.Scene());
  const bus = createBus();
  const state = { entities: new Map() };
  try {
    marks.bindBus(bus, state);
    marks.update(0, { active: true, state });
    const kill = id => bus.emit('entity:killed', {
      id, type: 'ship', shipClass: 'boss', pos: { x: id, z: 0 }, radius: 15,
    });
    kill(1);
    const ring = marks.ring;
    assert.equal(ring.hero[0], 1);
    for (let i = 0; i < ring.capacity; i++) ring.add('scrape', 500 + i, 0, 15);
    assert.equal(ring.retiring[0], 0);
    assert.equal(ring.retiring[1], 1);
    kill(2);
    assert.equal(ring.worldX[1], 2);
    assert.equal(ring.hero[1], 1);
    ring.step(.5);
    assert.equal(ring.retiring[1], 0);
    assert.equal(ring.worldX[0], 1);
  } finally { marks.dispose(); }
});

test('a combat boss kill starts the build plate for 2.5 seconds', (t) => {
  const sim = createSimulation({ seed: 7, systems: [combat] });
  t.after(() => { survivalHud.destroy(); sim.dispose(); });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 12;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes: [], points: {} } };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 4, z: 0 }, data: { boss: { name: 'Boss' } } });
  survivalHud.init({ state, bus });
  registry.get('combat').kill(boss, player.id);
  assert.equal(survivalHud._bossBuildName, 'Bare Hull');
  assert.equal(survivalHud._bossBuildUntil, 14.5);
});

// The kill plate goes up on a real boss kill, from whatever the run's pilot record holds.
function killBossWithBuild(t, nodes) {
  const sim = createSimulation({ seed: 7, systems: [combat] });
  t.after(() => { survivalHud.destroy(); sim.dispose(); });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 12;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes, points: {} } };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 4, z: 0 }, data: { boss: { name: 'Boss' } } });
  survivalHud.init({ state, bus });
  registry.get('combat').kill(boss, player.id);
  return survivalHud._bossBuildName;
}

test('the kill plate names the two most-stacked perks, not their families', (t) => {
  // Three families' worth of picks; the plate says the cards, highest rank first.
  const line = killBossWithBuild(t, [
    SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID,
    SWARM_RANK_FLAME_ID, SWARM_RANK_FLAME_ID,
    SWARM_RANK_PIERCE_ID,
  ]);
  assert.equal(line, 'Bounce 3 · Flame 2');
});

test('equal ranks on the kill plate keep the held-ranks order, and one perk names itself alone', (t) => {
  // Shot and Shield tie at 2: gun before body, the order the break strip lists them in.
  assert.equal(killBossWithBuild(t, [
    SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_PIERCE_ID,
    SWARM_RANK_SHIELD_ID, SWARM_RANK_SHIELD_ID,
  ]), 'Shot 2 · Shield 2');
  assert.equal(killBossWithBuild(t, [SWARM_RANK_FLAME_ID]), 'Flame 1');
});

// The HUD needs a document to build its view; this is the least one that lets `update` run.
function withDocument(run) {
  const previous = globalThis.document;
  const node = () => ({
    children: [], parentNode: null, isConnected: true, style: {}, dataset: {},
    className: '', id: '', hidden: false, textContent: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild() {}, setAttribute() {}, getAttribute() { return null; },
  });
  globalThis.document = {
    body: node(), head: node(),
    querySelector() { return null; },
    getElementById() { return null; },
    createElement() { return node(); },
  };
  try {
    return run();
  } finally {
    globalThis.document = previous;
  }
}

/** A live Swarm round with one boss body on the field flying `doctrineId`. */
function bossRound(t, doctrineId) {
  const sim = createSimulation({ seed: 11, systems: [combat] });
  t.after(() => { survivalHud.destroy(); sim.dispose(); });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 5;
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 10, arenaId: 'helios_core',
    score: 0, credits: 0, level: 1, xp: 0, pilot: { nodes: [], points: {} },
  };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  // The mark and the doctrine are what the spawn path stamps on a champion body.
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 40, z: 0 }, data: {
    boss: { kind: 'swarm', name: 'Tollman', wave: 10, fightId: null, scoreId: null, mode: 'swarm' },
    ai: { combatDoctrineId: doctrineId },
  } });
  survivalHud.init({ state, bus });
  // FX-20: uiRoot owns the one Swarm run plate and frames it from survivalHud.swarmRunView each
  // presented frame; that composed view is what the plate paints.
  const view = () => {
    survivalHud.update(1 / 60, state);
    return survivalHud.swarmRunView(state);
  };
  return { state, registry, bus, player, boss, view };
}

test('a boss with no authored score takes its phase marks from its doctrine phase table', (t) => {
  const round = bossRound(t, 'capital_broadside_tollman');
  withDocument(() => {
    assert.equal(round.view().bossVisible, true);
    assert.equal(round.view().bossTicks, '0.66,0.33',
      'CAPITAL_BOSS_CHOREOGRAPHY stages the Tollman line at two thirds and one third hull');
  });
});

test('a boss whose acts change on torn mounts carries no hull mark: the bar never drives that fight', (t) => {
  const round = bossRound(t, 'capital_broadside');
  withDocument(() => {
    assert.equal(round.view().bossVisible, true);
    assert.equal(round.view().bossTicks, '');
  });
});

test('an authored score still wins the phase marks over the doctrine table', (t) => {
  const round = bossRound(t, 'capital_broadside_tollman');
  // The live fight record: the encounters system is the only writer of state.capitalBossEncounters.
  const encounters = createCapitalBossEncounters({
    observe: () => ({ boss: null, target: null, active: false }), spawnWing: () => [],
  });
  encounters.init({ state: round.state, bus: round.bus, helpers: { routeCombatDamage() {} } });
  t.after(() => encounters.dispose?.());
  encounters.start({
    encounterId: 'capital_boss_tollman', fightId: 'swarm:w10', bossId: round.boss.id,
    targetId: round.player.id, mode: 'swarm', wave: 10,
  });
  withDocument(() => {
    assert.equal(round.view().bossTicks, '0.67,0.29',
      'the authored Tollman score enters its acts at 0.67 and 0.29 hull, not the table fractions');
  });
});
