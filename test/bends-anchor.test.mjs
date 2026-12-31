/**
 * fh2-bends-anchor — Pin a pivot in the middle of a fast sling.
 *
 * Through the REAL massSeed + combat + tetherGameplay (SG-02 physics, production order):
 * without a hostile lock a released Pin takes the ordinary Rope selection (state.player
 * targetId/targetKind) on the tick it anchors — no re-aim, no stop. The rope
 * already thrown keeps its original body until the pilot cuts (no automatic relatch), and
 * the pilot's momentum is untouched by the takeover.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { resolvePlayerGunTarget } from '../src/combat/autoTargetMode.js';
import { massSeed, massSeedLaunchPlan, massSeedStakeTarget } from '../src/systems/massSeed.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { physics } from '../src/core/physics.js';

const EVENT_NAMES = ['massSeed:deployed', 'massSeed:locked', 'massSeed:staked', 'tether:latched', 'tether:latchDenied'];

async function boot(seed = 9301) {
  const sim = createSimulation({ seed, bus: createBus(), systems: [autoTargetAssist, massSeed, physics, combat, tetherGameplay] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  const events = [];
  for (const name of EVENT_NAMES) sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick }));
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true, 'SG-02 backend initializes headless');
  return {
    sim, state, player, events,
    cleanup: () => {
      sim.registry.get('autoTargetAssist').destroy();
      if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority();
      sim.dispose();
    },
  };
}

const named = (t, name) => t.events.filter((e) => e.name === name);
const activeAttachments = (t) => Object.values(t.state.combat.attachments.byId).filter((a) => a && a.state === 'active');

// Authored pose/velocity rebuild — the same seam teleport/deploys use (revision bump, never a Rapier write).
function placePlayer(t, x, z, vx, vz) {
  t.player.pos.x = x; t.player.pos.z = z;
  t.player.prevPos.x = x; t.player.prevPos.z = z;
  t.player.vel.x = vx; t.player.vel.z = vz; t.player.angVel = 0;
  t.player.physicsBody = { ...t.player.physicsBody, revision: (t.player.physicsBody.revision || 0) + 1 };
  t.sim.step();
}

function pressLatch(t) {
  t.state.input.actions.tetherFire = true;
  t.sim.step();
  t.state.input.actions.tetherFire = false;
}

function raider(t, x, z) {
  return t.sim.spawn({
    type: 'ship', team: 1, pos: { x, z }, radius: 12, mass: 28, collides: true,
    hull: 100, hullMax: 100, data: { ai: { archetype: 'pirate' }, combatProfileId: 'combat_profile_standard_ship' },
  });
}

function tabThenPin(t, enemy, event) {
  const { state, sim } = t;
  state.input.aimWorld = { x: enemy.pos.x, z: enemy.pos.z };
  state.input.selectEdges = [{ kind: 'tab', ...state.input.aimWorld }];
  sim.step();
  state.input.selectEdges.length = 0;
  assert.equal(state.player.targetId, enemy.id);
  assert.equal(state.player.targetKind, 'hostile');
  state.input.actions.deployMassSeed = true;
  for (let i = 0; i < 120 && !named(t, event).length; i++) sim.step();
  const hit = named(t, event).at(-1);
  assert.ok(hit, `Pin reached ${event}`);
  return hit.p;
}

test('the gun tracks one ship while Pin stakes a second or plants in empty space', async () => {
  const t = await boot();
  try {
    const a = raider(t, 160, 0), b = raider(t, 0, 145);
    const { state, player } = t;
    state.player.targetId = a.id;
    state.player.targetKind = 'hostile';
    state.input.aimIntentActive = true;
    state.input.aimWorld = { x: 0, z: 145 };
    assert.equal(massSeedStakeTarget(player, state)?.id, b.id);
    state.input.aimWorld = { x: -140, z: 0 };
    assert.equal(massSeedStakeTarget(player, state), null);
    assert.ok(Math.abs(massSeedLaunchPlan(player, state).lockPos.x + 140) < 0.01);
    state.input.aimWorld = { x: 160, z: 0 };
    assert.equal(massSeedStakeTarget(player, state)?.id, a.id);
    Object.assign(state.input.actions, { deployMassSeed: true, pinAimX: 0, pinAimZ: 145 });
    for (let i = 0; i < 120 && !named(t, 'massSeed:staked').length; i++) t.sim.step();
    assert.equal(named(t, 'massSeed:staked').at(-1)?.p.targetId, b.id);
    assert.equal(state.player.targetId, a.id);
  } finally {
    t.cleanup();
  }
});

test('staking a Tab-locked enemy keeps gun lead and hands off the lock on death', async () => {
  const t = await boot();
  try {
    const enemy = raider(t, 160, 0);
    const next = raider(t, 190, 90);
    assert.equal(tabThenPin(t, enemy, 'massSeed:staked').targetId, enemy.id);
    assert.equal(t.state.player.targetKind, 'hostile');
    t.sim.step(); // The next selection tick republishes the lock and its lead.
    assert.equal(resolvePlayerGunTarget(t.state)?.id, enemy.id);
    assert.equal(t.state.player.aimLead.targetId, enemy.id);
    assert.equal(t.state.player.aimLead.valid, true);
    t.sim.registry.get('combat').kill(enemy, t.player.id);
    t.sim.step();
    assert.equal(resolvePlayerGunTarget(t.state)?.id, next.id);
  } finally {
    t.cleanup();
  }
});

test('a Pin post anchored short of a distant Tab lock leaves the enemy selected', async () => {
  const t = await boot();
  try {
    const enemy = raider(t, 700, 0);
    const post = tabThenPin(t, enemy, 'massSeed:locked');
    assert.ok(post.pos.x < enemy.pos.x, 'post stopped at the limit of Pin reach');
    assert.equal(t.state.player.targetId, enemy.id);
    assert.equal(t.state.player.targetKind, 'hostile');
    assert.equal(resolvePlayerGunTarget(t.state)?.id, enemy.id);
  } finally {
    t.cleanup();
  }
});

test('anchor: pin takes the ordinary Rope selection same-tick; taut rope keeps its body until cut; momentum preserved; no automatic relatch', async () => {
  const t = await boot();
  try {
    const rock = t.sim.spawn({
      type: 'asteroid', pos: { x: 150, z: 0 }, radius: 30, mass: 5000, collides: true, data: {},
    });

    // Ordinary Rope on a heavy body first (the sling the pilot is swinging on).
    for (let i = 0; i < 5; i++) t.sim.step();
    pressLatch(t);
    assert.equal(named(t, 'tether:latched').at(-1)?.p.targetId, rock.id, 'control: ordinary press ropes the heavy rock');
    assert.equal(activeAttachments(t)[0]?.targetId, rock.id);

    // Slack the line (close to the rock, well inside the latch distance) and give the pilot
    // real momentum drifting away from it: no rope force, no contact — velocity is constant
    // unless something stops the pilot.
    placePlayer(t, 90, 0, -40, -15);
    assert(Math.abs(t.player.vel.x + 40) < 1e-6 && Math.abs(t.player.vel.z + 15) < 1e-6, 'authored momentum live in the body');

    // Release a Pin into open space (aim at empty sky: a post, not a stake) without cutting.
    t.state.input.aimWorld = { x: 0, z: 300 };
    t.state.input.actions.deployMassSeed = true;
    t.sim.step();
    assert.equal(t.state.input.actions.deployMassSeed, false, 'deploy edge consumed');
    const seedId = t.state.massSeed.seedId;
    assert(seedId != null, 'pin deployed');
    assert.equal(activeAttachments(t)[0]?.targetId, rock.id, 'deploy alone never touches the thrown rope');

    // Step to the anchor tick, sampling velocity immediately before it.
    let velBefore = null;
    let anchorTick = null;
    for (let i = 0; i < 300 && anchorTick == null; i++) {
      velBefore = { x: t.player.vel.x, z: t.player.vel.z };
      t.sim.step();
      if (t.state.massSeed.phase === 'active') anchorTick = t.state.tick;
    }
    assert(anchorTick != null, 'pin anchors (frame-locks active)');
    assert.equal(named(t, 'massSeed:locked').at(-1).tick, anchorTick, 'assertions below read the anchor tick itself');

    // Momentum preserved across the takeover tick; selection taken the same tick.
    assert(Math.hypot(velBefore.x, velBefore.z) > 40, `pilot still moving (${Math.hypot(velBefore.x, velBefore.z).toFixed(1)} wu/s)`);
    assert(Math.abs(t.player.vel.x - velBefore.x) < 1e-6 && Math.abs(t.player.vel.z - velBefore.z) < 1e-6,
      `anchor tick preserves momentum exactly (before ${velBefore.x},${velBefore.z} after ${t.player.vel.x},${t.player.vel.z})`);
    assert.equal(t.state.player.targetId, seedId, 'released pin takes the ordinary Rope selection on anchoring');
    assert.equal(t.state.player.targetKind, 'object', 'selection kind is the Rope object kind');

    // No automatic relatch: the taut rope still belongs to the rock, and nothing latched the seed.
    assert.equal(activeAttachments(t).length, 1, 'exactly one rope after anchoring');
    assert.equal(activeAttachments(t)[0].targetId, rock.id, 'taut rope still belongs to its original body');
    assert.equal(named(t, 'tether:latched').filter((e) => e.p.targetId === seedId).length, 0, 'no automatic relatch to the pivot');

    // Pilot cuts through the ordinary command grammar, waits out the relatch guard, then
    // presses Rope with the aim parked on empty sky — the selection, not the cursor, decides.
    t.state.input.actions.massline = { cut: true };
    t.sim.step();
    t.state.input.actions.massline = { cut: false };
    assert.equal(activeAttachments(t).length, 0, 'pilot cut releases the rock');
    for (let i = 0; i < 20; i++) t.sim.step();
    assert.equal(t.state.player.targetId, seedId, 'selection still names the pivot after the cut');

    t.state.input.aimWorld = { x: -500, z: -500 };
    t.state.input.aimIntentActive = false;
    pressLatch(t);
    assert.equal(named(t, 'tether:latched').at(-1)?.p.targetId, seedId, 'ordinary Rope press catches the pin by selection alone');
    assert.equal(activeAttachments(t)[0]?.targetId, seedId, 'line now runs to the pin pivot');
  } finally {
    t.cleanup();
  }
});
