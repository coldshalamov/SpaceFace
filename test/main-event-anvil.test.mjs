// Main-event Anvil (fh2-main-event-anvil): the seam and the anchor.
// During the rivet_sweep recovery the stern quarter is open — a thrown contact
// arriving within the stern half-width pays ANVIL_SEAM_DAMAGE_MULT (2x) on the
// capped momentum damage; the same contact on a flank, at the bow, outside the
// recovery window, or in any other beat's recovery pays the plain 1x. And a
// pilot Rope on the anvil-stamped hull treats it as a fixed endpoint: 120 ticks
// of tangential thrust swing the pilot, never the Anvil.
//
// Run: node --test test/main-event-anvil.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { anvilThrownDamage, swarmBossTrickFor } from '../src/data/swarmBossTricks.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';

const BOSS_POS = { x: 0, z: 0 };
const BOSS_ROT = 0; // heading +x (capital-boss convention); stern bearing is π.

function seamFixture({ clock = 1000, startedAt = 900, durationTicks = 180, beatId = 'rivet_sweep',
  phase = 'recovery', cancelled = false } = {}) {
  const state = createGameState(25);
  state.playerId = 1;
  state.tick = 500;
  state.simTime = 500 / 60;
  const boss = {
    id: 2, alive: true, type: 'ship', pos: { ...BOSS_POS }, vel: { x: 0, z: 0 }, rot: BOSS_ROT,
    mass: 2400, radius: 38, hull: 1200, hullMax: 1200, data: { swarmBossTrick: 'anvil' },
  };
  const rock = {
    id: 3, alive: true, type: 'asteroid', pos: { x: -60, z: 0 }, vel: { x: 300, z: 0 },
    mass: 40, radius: 16, hull: 100, hullMax: 100, data: { physicalRole: 'throw_mass' },
    physicsBody: { mass: 40 },
  };
  state.entities.set(boss.id, boss);
  state.entities.set(rock.id, rock);
  state.entityList = [boss, rock];
  state.capitalBossEncounters = {
    fights: {
      anvil: {
        bossId: boss.id, terminal: null, phase, clock,
        recovery: { beatId, startedAt, durationTicks, cancelled, heading: BOSS_ROT },
      },
    },
  };
  const routed = [];
  const sys = Object.create(swarmBossTricks);
  sys.state = state;
  sys.bus = createBus();
  sys.helpers = {
    routeCombatDamage: (req) => {
      routed.push(req);
      return { ok: true, totalApplied: req.packet.channels.kinetic };
    },
  };
  sys._boss = boss;
  sys._trick = swarmBossTrickFor('the_anvil');
  sys._wave = 25;
  sys._anvilHitKey = null;
  sys._anvilHitTick = -Infinity;
  const contact = (pos, speedWu = 300) => sys._anvilContact({
    aId: boss.id, bId: rock.id, causalActorId: rock.id,
    preSolveClosingSpeed: speedWu, pos,
  });
  return { state, boss, rock, routed, contact, bus: sys.bus };
}

const sternPos = (offset = 0) => ({
  x: BOSS_POS.x + 38 * Math.cos(Math.PI + offset),
  z: BOSS_POS.z + 38 * Math.sin(Math.PI + offset),
});

// Damage packets carry channels, not a scalar damage field.
const routedDamage = (f) => f.routed[0].packet.channels.kinetic;

test('a stern-quarter thrown contact in the recovery pays double the capped momentum damage', () => {
  const f = seamFixture();
  assert.equal(f.contact(sternPos()), true);
  const base = anvilThrownDamage({ massT: 40, speedWu: 300, hullMax: 1200 });
  assert.equal(routedDamage(f), base * 2);
});

test('the Anvil seam counts at clear only when the pilot sent the rock', () => {
  const wave = 25;
  for (const thrown of [false, true]) {
    const { state, bus, rock, contact } = seamFixture();
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 25 });
    Object.assign(state.run, { wave, arenaId: 'helios_core', phase: 'active' });
    let facts;
    bus.on('swarm:roundFacts', e => { facts = e.facts; });
    swarmCourseTwists.init({ state, bus, helpers: {}, registry: { get: () => null } });
    try {
      bus.emit('run:wavePlanned', { wave, plan: {} });
      bus.emit('run:waveStarted', { wave });
      bus.flush();
      if (thrown) recordImpulseProvenance(rock, {
        actorId: state.playerId, tag: 'tether_release', appliedTick: state.tick, at: state.simTime,
      });
      assert.equal(contact(sternPos()), true);
      bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: 1 });
      bus.flush();
      assert.equal(swarmCourseFor(wave, state.run.arenaId).flourish.test(facts), thrown);
    } finally { swarmCourseTwists.destroy(); }
  }
});

test('flank and bow contacts in the same window pay the plain momentum damage', () => {
  const flank = seamFixture();
  assert.equal(flank.contact({ x: BOSS_POS.x, z: BOSS_POS.z + 38 }), true);
  const base = anvilThrownDamage({ massT: 40, speedWu: 300, hullMax: 1200 });
  assert.equal(routedDamage(flank), base, 'the flank sector is not the seam');

  const bow = seamFixture();
  assert.equal(bow.contact({ x: BOSS_POS.x + 38, z: BOSS_POS.z }), true);
  assert.equal(routedDamage(bow), base, 'the bow quarter stays shut — only the stern pays double');
});

test('the seam closes with the window, a cancelled recovery, or another beat', () => {
  const base = anvilThrownDamage({ massT: 40, speedWu: 300, hullMax: 1200 });
  const late = seamFixture({ clock: 900 + 180 });
  assert.equal(late.contact(sternPos()), true);
  assert.equal(routedDamage(late), base, 'at the window end the seam is shut');

  const cancelled = seamFixture({ cancelled: true });
  assert.equal(cancelled.contact(sternPos()), true);
  assert.equal(routedDamage(cancelled), base);

  const otherBeat = seamFixture({ beatId: 'bulwark_ring' });
  assert.equal(otherBeat.contact(sternPos()), true);
  assert.equal(routedDamage(otherBeat), base, 'only rivet_sweep recovery opens the stern');
});

test('the stern half-width is inclusive and the hull cap applies before the multiplier', () => {
  const edge = seamFixture();
  assert.equal(edge.contact(sternPos(0.5)), true);
  const base = anvilThrownDamage({ massT: 40, speedWu: 300, hullMax: 1200 });
  assert.equal(routedDamage(edge), base * 2, 'exactly 0.5 rad off the stern bearing is still the seam');

  const outside = seamFixture();
  assert.equal(outside.contact(sternPos(0.6)), true);
  assert.equal(routedDamage(outside), base);

  // Cap first, then multiply: uncapped momentum would dwarf the hull, the capped
  // 25% pays double — never 2x the uncapped raw value.
  const capped = seamFixture();
  assert.equal(capped.contact(sternPos(), 100000), true);
  assert.equal(routedDamage(capped), 1200 * 0.25 * 2);
});

test('a pilot rope on the Anvil swings the pilot only — the hull never moves', async () => {
  const { bootRealPath } = await import('../scripts/lib/bench/realPath.mjs');
  const { combat } = await import('../src/systems/combat.js');
  const h = await bootRealPath({
    seed: 23, systems: [combat, 'physics'],
    hulls: [{ hullId: 'ship_kestrel', isPlayer: true, pos: { x: 0, z: 0 } }],
  });
  try {
    const state = h.state;
    const player = state.entities.get(state.playerId);
    const boss = h.spawnObstacle({
      pos: { x: 150, z: 0 }, radius: 38, mass: 2400, inertiaY: 90000, hull: 1200,
      dynamic: true, data: { swarmBossTrick: 'the_anvil' },
    });
    h.step(3); // let the physics owner sync the new body before latching
    const before = { ...boss.pos };
    const service = h.runtime.getSystem('combat').kernel.attachments;
    const link = service.create({
      defId: 'tether_standard', ownerId: player.id, targetId: boss.id,
      sourceWorld: { ...player.pos }, targetWorld: { ...boss.pos },
    });
    assert.equal(link?.ok, true, 'the pilot rope latches the Anvil');
    const playerStart = { ...player.pos };
    const playerMass = player.physicsBody?.mass || player.mass || 20;
    for (let i = 0; i < 120; i++) {
      // Tangential thrust: top the pilot's velocity up toward 50 WU/s around the boss.
      const dx = boss.pos.x - player.pos.x, dz = boss.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const tx = -dz / d, tz = dx / d;
      const along = (player.vel?.x || 0) * tx + (player.vel?.z || 0) * tz;
      const dv = Math.max(0, 50 - along);
      if (dv > 0) queuePhysicsImpulse(player, { x: playerMass * dv * tx, y: 0, z: playerMass * dv * tz });
      h.step(1);
    }
    assert.deepEqual({ x: boss.pos.x, z: boss.pos.z }, { x: before.x, z: before.z },
      '120 ticks of tangential thrust leave the Anvil exactly where it sat');
    assert.ok(Math.hypot(player.pos.x - playerStart.x, player.pos.z - playerStart.z) > 20,
      'the pilot really swung round the hull');
    const line = Object.values(state.combat.attachments.byId).find(a => a.ownerId === player.id);
    assert.equal(line?.state, 'active', 'the anchor line holds through the swing');
  } finally { h.dispose(); }
});
