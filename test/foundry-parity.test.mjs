import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { Masks } from '../src/core/entity.js';
import { createRunState } from '../src/core/runState.js';
import { physics as physicsSystem } from '../src/core/physics.js';
import { resolveArenaFloorLaw } from '../src/systems/foundryHallRuntime.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { input as inputSystem } from '../src/systems/input.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { accumulateBossPlateTear, initBossArmorPlates } from '../src/combat/bossArmorPlates.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ATTACHMENT as A } from '../src/runtime/combatDrawPacket.js';

const rooms = ['helios_core', 'cryo_drift'];
const dt = 1 / 60;

// Feed the same press and release samples the pad and touch deck give input.update.
// Let the device producer place both the selection box and the release point.
function deviceThrow(state, player, device, step) {
  const host = Object.assign(Object.create(inputSystem), { state });
  const controls = { isConnected: () => true, actions: { telekinesis: { pressed: true } } };
  const pad = device === 'pad' ? controls : null;
  const touch = device === 'touch' ? controls : null;
  const input = state.input;
  input.aimWorld = { x: player.pos.x + 90, z: player.pos.z };
  input.telekinesisEdges = [];
  host._deviceTelekinesis(state, pad, touch, player, input, !!pad, !!touch);
  step();
  controls.actions.telekinesis.pressed = false;
  if (touch) {
    touch.mobile = { frame: { fireReleased: true } };
    touch.axes = { rightX: 1, rightY: 0 };
  }
  input.telekinesisEdges = [];
  host._deviceTelekinesis(state, pad, touch, player, input, false, false);
  const [release] = input.telekinesisEdges;
  assert.deepEqual(release, { kind: 'left', pressed: false, x: player.pos.x + 120, z: player.pos.z });
}

// One clean firing lane in each arena. Supply normalized input at the device
// boundary and leave selection, the guns, flight, contacts and damage on the live schedule.
async function engage(arenaId, kind, { range = 90, aimRange = range, pierce = false, device } = {}) {
  const runtime = createAuthoritativeRuntime({
    seed: 4242, systems: [autoTargetAssist, telekinesis, collisionConsequences, weapons, physicsSystem, combat, tetherGameplay],
  });
  const { state, bus } = runtime;
  try {
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 4242 });
    Object.assign(state.run, { arenaId, phase: 'active', wave: 1 });
    if (pierce) state.run.pilot = { ...state.run.pilot, nodes: ['gunner_pierce'] };
    const player = runtime.spawn(makeShipEntitySpec('ship_hornet', {
      isPlayer: true, player: state.player, factionId: 'faction_free',
      fittings: [kind.startsWith('beam') ? 'wpn_beam_laser_m' : 'wpn_pulse_laser_s'], legacyWeaponFallback: false,
    }));
    state.playerId = player.id;
    ensureFoundryHall(state);
    const physics = runtime.getSystem('physics');
    assert.ok(await physics.prepareBackend(state, { reset: true }));
    const law = resolveArenaFloorLaw(state);
    assert.equal(!!law, arenaId === rooms[0]);
    const spawnEnemy = (x, z) => runtime.spawn({
      ...makeShipEntitySpec('ship_kestrel', {
        pos: { x, z }, team: 1, ai: { huntPlayer: true }, legacyWeaponFallback: false,
      }),
      vel: { x: 0, z: kind === 'crossing' ? 60 : 0 },
    });
    let enemy = kind === 'plate' ? null : spawnEnemy(90 + range, 0);
    let body;
    if (kind === 'plate') {
      const boss = { id: 'boss', pos: { x: 112, z: 0 }, rot: Math.PI, radius: 34, mass: 400, isCapitalBoss: true };
      initBossArmorPlates(boss);
      body = runtime.spawn(accumulateBossPlateTear(state, boss, dt, { burst: 999 }).spawnSpec);
    } else if (kind === 'crate' || kind === 'low crate') {
      body = runtime.spawn({ type: 'prop', pos: { x: 90, z: 0 }, radius: kind === 'crate' ? 21 : 9, mass: 24,
        collides: true, collisionMask: Masks.PROJECTILE, physicsBody: { dynamic: true }, hull: 500, hullMax: 500 });
    } else if (kind !== 'hover' && kind !== 'crossing') {
      const arena = Object.assign(Object.create(swarmArena), { state, helpers: runtime.getHelpers() });
      const large = ['boulder', 'beam tall', 'box'].includes(kind);
      const id = arena._spawnDebrisRock(90, 0, large ? 20 : 9, state.rng, 0, {});
      body = state.entities.get(id);
      if (law && (kind === 'overhead' || kind === 'flying')) body.pos.y = kind === 'overhead' ? 44 : 4;
    }
    const input = state.input;
    input.actions = {};
    input.aimWorld = { x: body?.type === 'asteroid' ? 90 : 180, z: 0 };
    input.aimAngle = 0;
    input.aimIntentActive = true;
    const step = () => runtime.step(dt);
    if (kind === 'plate') {
      step();
      input.telekinesisEdges = [
        { kind: 'right', pressed: true, x: 40, z: -20 },
        { kind: 'right', pressed: false, x: 85, z: 20 },
        { kind: 'cancel', pressed: true, x: 85, z: 20 },
      ];
      step();
      input.telekinesisEdges = [];
      for (let i = 0; i < 30; i++) step();
      assert.equal(body.data.orbitHeld, true);
      enemy = spawnEnemy(body.pos.x + range, body.pos.z);
    }
    const initialHealth = enemy.hull + enemy.shield + enemy.armorHp;
    const result = { kind, shots: [] };
    bus.on('entity:spawned', ({ entity: e }) => {
      if (e.type === 'projectile' && e.ownerId === player.id) {
        result.shots.push({ id: e.id, vx: e.vel.x, vz: e.vel.z, y: e.pos.y, radius: e.radius });
      }
    });
    bus.on('projectile:hit', hit => {
      const shot = result.shots.find(s => s.id === hit.projectileId);
      if (!shot || shot.fate) return;
      shot.fate = hit.targetId === enemy.id ? 'ship' : hit.targetId === body?.id ? 'loose'
        : hit.impactTarget?.type === 'floor' ? 'floor' : 'scenery';
    });
    bus.on('physics:impact', ({ aId, bId }) => {
      if ((aId === body?.id && bId === enemy.id) || (aId === enemy.id && bId === body?.id)) {
        result.contact = { height: body.pos.y, kick: enemy.vel.x };
      }
    });
    bus.on('telekinesis:cast', ({ thrown }) => { result.thrown = thrown; });
    let latch;
    bus.on('tether:latched', event => { latch = event; });
    if (kind !== 'plate') step();
    result.height = body?.pos.y;
    if (kind === 'rope') {
      input.actions.tetherFire = true;
      step();
      input.actions.tetherFire = false;
      result.latched = latch?.targetId === body.id;
      const line = physics._sg02.getAttachmentTelemetry(runtime.getSystem('tetherGameplay')._active);
      result.anchor = line?.targetWorld.y;
      result.rockY = body.pos.y;
      result.length = line?.restLength;
      if (line) {
        const a = line.sourceWorld, b = line.targetWorld;
        assert.equal(line.distance, Math.hypot(b.x - a.x, b.z - a.z));
        assert.ok(Math.abs(line.restLength - line.distance) < 0.01);
      }
      for (let i = 0; i < 55; i++) step();
      result.carried = body.pos.y;
    } else if (['throw', 'box', 'plate'].includes(kind)) {
      if (device) deviceThrow(state, player, device, step);
      const { x, z } = body.pos;
      if (!device) {
        // Put the rock near the front of the 160-square box so the 60 WU target stays outside.
        const half = kind === 'box' ? 80 : 20;
        input.telekinesisEdges = [{ kind: 'right', pressed: true, x: x + 20 - 2 * half, z: z - half }];
        if (kind !== 'plate') input.telekinesisEdges.push({ kind: 'right', pressed: false, x: x + 20, z: z + half });
        input.telekinesisEdges.push({ kind: 'left', pressed: true, x, z },
          { kind: 'left', pressed: false, x: kind === 'throw' ? 220 : x + aimRange, z });
      }
      step();
      input.telekinesisEdges = [];
      result.launch = { speed: body.vel.x, height: body.pos.y };
      for (let i = 0; i < 150 && !result.contact; i++) {
        step();
        if (law && !result.drop && body.vel.y < -1) {
          result.drop = { tick: i + 2, travel: body.pos.x - x };
        }
      }
      step();
      result.afterY = body.pos.y;
      result.afterVy = body.vel.y;
      result.damage = initialHealth - (enemy.hull + enemy.shield + enemy.armorHp);
    } else {
      if (kind === 'crossing') input.selectEdges = [{ kind: 'tab', x: 180, z: 0 }];
      input.actions.fire = input.fire = true;
      step();
      result.locked = state.player.targetId === enemy.id;
      if (kind.startsWith('beam')) result.end = state.combat.beams[0]?.to.x;
      input.selectEdges = [];
      input.actions.fire = input.fire = false;
      for (let i = 0; i < 1000 && result.shots.some(s => !s.fate); i++) {
        step();
        for (const shot of result.shots) {
          if (!shot.fate && !state.entities.get(shot.id)?.alive) shot.fate = 'expired';
        }
      }
      step();
      result.damage = initialHealth - (enemy.hull + enemy.shield + enemy.armorHp);
      result.kick = enemy.vel.x;
    }
    return result;
  } finally {
    runtime.dispose();
  }
}

for (const kind of ['hover', 'crossing', 'crate', 'low crate', 'floor', 'boulder', 'flying', 'overhead',
  'beam low', 'beam tall', 'throw', 'rope']) {
  test('Swarm parity – ' + kind, async t => {
    const results = [];
    for (const room of rooms) {
      const result = await engage(room, kind);
      results.push(result);
      t.diagnostic(room + ' ' + JSON.stringify(result));
    }
    for (const r of results) {
      if (kind.startsWith('beam')) {
        const clears = kind === 'beam low' && r === results[0];
        assert.ok(Number.isFinite(r.end));
        assert.equal(r.end > 120, clears);
        assert.equal(r.damage > 0, clears);
      } else if (kind === 'throw') {
        assert.equal(r.thrown, 1);
        if (r === results[0]) assert.ok(r.launch.height > r.height, 'throws lift clear of the deck');
        assert.ok(r.contact);
        assert.ok(r.damage > 0, 'the throw hurt the ship');
      } else if (kind === 'rope') {
        assert.ok(r.latched);
        assert.ok(Math.abs(r.anchor - r.rockY) < 0.1);
        assert.ok(Math.abs(r.carried) < 1);
      } else {
        assert.ok(r.shots.length);
        const clears = r === results[0] && ['floor', 'overhead', 'low crate'].includes(kind);
        const ship = clears || kind === 'hover' || kind === 'crossing';
        for (const shot of r.shots) {
          assert.equal(shot.y, 0);
          assert.equal(shot.fate, ship ? 'ship' : 'loose');
        }
        assert.equal(r.damage > 0, ship);
        if (kind === 'crossing') assert.ok(r.locked && r.shots[0].vz > 0);
      }
    }
    if (kind === 'hover' || kind === 'crossing') {
      assert.ok(results[0].kick > 0);
      assert.deepEqual(results[0], results[1]);
    } else if (kind === 'throw') {
      assert.equal(results[0].damage, results[1].damage);
      assert.equal(results[0].contact.kick, results[1].contact.kick);
    }
  });
}

for (const kind of ['box', 'plate']) {
  for (const range of [60, 120, 200]) {
    test(`Swarm parity – ${kind} thrown ${range} WU`, async t => {
      const floor = await engage(rooms[0], kind, { range });
      const space = await engage(rooms[1], kind, { range });
      t.diagnostic(JSON.stringify({ floor, space }));
      for (const r of [space, floor]) {
        assert.equal(r.thrown, 1);
        assert.ok(r.contact && r.damage > 0, 'the throw strikes and hurts the hull');
      }
      assert.ok(Math.abs(floor.contact.height) < 1, 'the throw reaches the hull at flight height');
      assert.ok(Math.abs(floor.launch.speed / space.launch.speed - 1) < 0.01);
      assert.ok(Math.abs(floor.contact.kick / space.contact.kick - 1) < 0.01);
      assert.equal(space.damage, 210);
      assert.equal(floor.damage, space.damage);
    });
  }
}

for (const device of ['pad', 'touch']) {
  for (const kind of ['throw', 'plate']) {
    for (const range of [200, 300]) {
      test(`Swarm parity – ${device} ${kind === 'throw' ? 'r9 rock' : kind} at ${range} WU`, async () => {
        const floor = await engage(rooms[0], kind, { range, device });
        const space = await engage(rooms[1], kind, { range, device });
        assert.equal(space.damage, 210);
        assert.equal(floor.damage, space.damage);
        assert.ok(Math.abs(floor.contact.height) < 1);
      });
    }
  }
}

test('Foundry – a miss carries at least 300 WU, honours longer aim and falls after two seconds', async () => {
  for (const aimRange of [120, 360]) {
    const miss = await engage(rooms[0], 'box', { range: 900, aimRange });
    const carry = Math.max(300, aimRange);
    assert.ok(miss.drop.travel >= carry && miss.drop.travel < carry + 2 * miss.launch.speed * dt);
    assert.ok(miss.afterY < -4, 'the rock returns to the deck');
  }
  const far = await engage(rooms[0], 'box', { range: 900 });
  assert.equal(far.drop.tick, 121);
  assert.ok(far.afterY < -4);
});

test('Foundry – piercing a hull ends level flight before the aimed range', async () => {
  const hit = await engage(rooms[0], 'box', { range: 120, aimRange: 500, pierce: true });
  assert.ok(hit.contact && hit.damage > 0);
  assert.equal(hit.contact.kick, 0, 'the rock pierced without a solver shove');
  assert.ok(hit.afterVy < -1, 'gravity resumes on the tick after the hit');
});

test('Foundry crane – the line stays taut as the jaws open and the billet drops', async t => {
  const runtime = createAuthoritativeRuntime({ seed: 4242, systems: [survivalArena, physicsSystem, combat, tetherGameplay] });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 4242 }),
    { arenaId: rooms[0], phase: 'active', wave: 1 });
  const pilot = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, factionId: 'faction_free',
  }));
  state.playerId = pilot.id;
  let billet, opened;
  bus.on('foundry:craneLoad', e => { billet = state.entities.get(e.entityId); });
  bus.on('foundry:craneRelease', e => { if (e.stolen) opened = state.tick; });
  bus.emit('run:wavePlanned', { wave: 1, plan: planOrdinarySwarmRound(state.run, 1) });
  const arena = runtime.getSystem('survivalArena');
  arena.update(dt, state);
  state.simTime += FOUNDRY_CRANE.firstS;
  arena.update(dt, state);
  state.simTime += FOUNDRY_CRANE.travelS;
  arena.update(dt, state);
  assert.ok(billet?.data.craneHeld);
  pilot.pos.x = billet.pos.x - 150;
  pilot.pos.z = billet.pos.z;
  const physics = runtime.getSystem('physics');
  assert.ok(await physics.prepareBackend(state, { reset: true }));
  const step = () => runtime.step(dt);
  state.input.aimWorld = { x: billet.pos.x, z: billet.pos.z };
  state.input.aimIntentActive = true;
  state.input.actions = {};
  step();
  const high = billet.pos.y;
  state.input.actions.tetherFire = true;
  step();
  state.input.actions.tetherFire = false;
  if (opened == null) step();
  assert.equal(opened, state.tick);
  const columns = { attachments: new Float64Array(A.STRIDE), attachmentCapacity: 1 };
  for (let i = 1; i <= 30; i++) {
    step();
    const line = physics._sg02.getAttachmentTelemetry(runtime.getSystem('tetherGameplay')._active);
    const a = line.sourceWorld, b = line.targetWorld;
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    assert.equal(line.distance, span);
    assert.ok(line.restLength - span < 0.1, `tick +${i}: ${line.restLength - span} WU slack`);
    assert.ok(Math.abs(b.y - billet.pos.y) < 0.1);
    assert.equal(fillCommittedLine(state, columns, 0), 1);
    assert.ok(Math.abs(columns.attachments[A.BY] - billet.pos.y) < 0.1, 'the drawn endpoint follows the falling billet');
    assert.ok(columns.attachments[A.REST_LENGTH] - span < 0.1);
  }
  assert.ok(high - billet.pos.y > 45);
});
