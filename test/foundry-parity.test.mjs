import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { Masks } from '../src/core/entity.js';
import { createRunState } from '../src/core/runState.js';
import { physics as physicsSystem, resolveArenaFloorLaw } from '../src/core/physics.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const rooms = ['helios_core', 'cryo_drift'];
const dt = 1 / 60;

// One clean firing lane in each arena. Supply normalized input at the keyboard/mouse
// boundary and leave selection, the guns, flight, contacts and damage on the live schedule.
async function engage(arenaId, kind) {
  const runtime = createAuthoritativeRuntime({
    seed: 4242, systems: [autoTargetAssist, telekinesis, collisionConsequences, weapons, physicsSystem, combat, tetherGameplay],
  });
  const { state, bus } = runtime;
  try {
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 4242 });
    Object.assign(state.run, { arenaId, phase: 'active', wave: 1 });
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
    const enemy = runtime.spawn({
      ...makeShipEntitySpec('ship_kestrel', {
        pos: { x: 180, z: 0 }, team: 1, ai: { huntPlayer: true }, legacyWeaponFallback: false,
      }),
      vel: { x: 0, z: kind === 'crossing' ? 60 : 0 },
    });
    const initialHealth = enemy.hull + enemy.shield + enemy.armorHp;
    let body;
    if (kind === 'crate' || kind === 'low crate') {
      body = runtime.spawn({ type: 'prop', pos: { x: 90, z: 0 }, radius: kind === 'crate' ? 21 : 9, mass: 24,
        collides: true, collisionMask: Masks.PROJECTILE, physicsBody: { dynamic: true }, hull: 500, hullMax: 500 });
    } else if (kind !== 'hover' && kind !== 'crossing') {
      const arena = Object.assign(Object.create(swarmArena), { state, helpers: runtime.getHelpers() });
      const id = arena._spawnDebrisRock(90, 0, kind === 'boulder' || kind === 'beam tall' ? 20 : 9, state.rng, 0, {});
      body = state.entities.get(id);
      if (law && (kind === 'overhead' || kind === 'flying')) body.pos.y = kind === 'overhead' ? 44 : 4;
    }
    const input = state.input;
    input.actions = {};
    input.aimWorld = { x: body?.type === 'asteroid' ? 90 : 180, z: 0 };
    input.aimAngle = 0;
    input.aimIntentActive = true;
    const step = () => runtime.step(dt);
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
    step();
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
        assert.equal(line.distance, Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y));
        assert.ok(Math.abs(line.restLength - line.distance) < 0.01);
      }
      for (let i = 0; i < 55; i++) step();
      result.carried = body.pos.y;
    } else if (kind === 'throw') {
      input.telekinesisEdges = [
        { kind: 'right', pressed: true, x: 70, z: -20 },
        { kind: 'right', pressed: false, x: 110, z: 20 },
        { kind: 'left', pressed: true, x: 90, z: 0 },
        { kind: 'left', pressed: false, x: 220, z: 0 },
      ];
      step();
      input.telekinesisEdges = [];
      result.launch = [body.vel.x, body.vel.y];
      for (let i = 0; i < 55 && !result.contact; i++) step();
      step();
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
        if (r === results[0]) assert.ok(r.launch[1] > 0, 'throws lift clear of the deck');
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
