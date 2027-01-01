// Holding an enemy on the Rope does not aim the guns at it. The trick this protects: swing A into B
// while shooting B, or light the fire pot beside it.
//
// Every shot here is a real one. The pointer, trigger, Tab and pad go in as device events, a live
// attachment holds A, and the round is read as it leaves the muzzle. The expected bearings are solved
// at that same instant from the live bodies, so motion between ticks cannot blur the answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { wrapAngle } from '../src/core/rng.js';
import {
  flightKeyDownDescriptor, flightKeyUpDescriptor, flightMouseDownDescriptor, flightMouseUpDescriptor,
  flightPointerDescriptor,
} from '../src/core/inputCapture.js';
import { orbitalConstraintState, solveGunLead, solveTetherLeadSolution } from '../src/combat/tetherFireControl.js';
import { createTargetTruth, projectTargetTruth, TARGET_REASON } from '../src/combat/targetTruth.js';
import { loadModelTruthCensus, modelTruthPlanarRadius } from '../src/data/modelTruth.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { actions } from '../src/systems/actions.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';

const GUN = 'wpn_pulse_laser_s';
const TOLERANCE = 0.012; // the starter gun's own 0.6 degree spread, and nothing more
const AWAY = { x: -160, z: -160 }; // clear of both enemies
const off = (a, b) => Math.abs(wrapAngle(a - b));

/** A is on the Rope and swinging; B sits off to the side. */
async function towFixture(t, { bPos = { x: 180, z: -40 }, assist } = {}) {
  await loadModelTruthCensus();
  const sim = createSimulation({ seed: 47, helpers: {},
    systems: [input, autoTargetAssist, actions, weapons, physics, combat, tetherGameplay, masslineThrow] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  if (assist) state.settings.gameplay.targetAssistStrength = assist;
  const p = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
  }));
  state.playerId = p.id;
  const enemy = (pos) => {
    const e = sim.spawn(makeShipEntitySpec('ship_kestrel', { team: 1, factionId: 'faction_pirates', pos }));
    e.data.ai = { hostileTeams: [0] };
    return e;
  };
  const a = enemy({ x: 0, z: 110 });
  a.vel.x = -120;
  const b = enemy(bPos);
  const gun = p.data.weapons.find((w) => w.defId === GUN);
  p.data.weapons = [gun];

  const physicsSystem = registry.get('physics');
  t.after(() => { physicsSystem._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);

  const shots = [];
  const hits = [];
  bus.on('projectile:hit', (hit) => { if (hit.ownerId === p.id) hits.push(hit.targetId); });
  bus.on('combat:fire', (shot) => {
    if (shot.ownerId !== p.id) return;
    // The round is already in the world when the shot is announced, at the end of the lane.
    const bolt = state.entityIndex.projectiles.findLast((e) => e.alive && e.ownerId === p.id);
    assert.ok(bolt, 'the shot put a round in the world');
    // The same inputs a mount solves with: its muzzle and the ship's velocity, no ship mass. This
    // says which solve took the shot. target-truth-projection checks arc against straight line.
    const mount = { pos: { ...shot.origin }, vel: p.vel };
    const { aimWorld } = state.input;
    shots.push({
      dir: Math.atan2(bolt.vel.z, bolt.vel.x),
      onRopeArc: solveTetherLeadSolution(mount, a, gun.projSpeed,
        { taut: orbitalConstraintState(p, a).constrained, stabilized: true }).angle,
      leadB: solveGunLead(mount, b, gun.projSpeed, false),
      toPointer: Math.atan2(aimWorld.z - shot.origin.z, aimWorld.x - shot.origin.x),
      aimAngle: state.input.aimAngle,
      gunTargetId: state.player.gunTargetId,
      selectedId: state.player.targetId,
      intent: state.input.aimIntentActive === true,
      idleStick: state.input.aimFromIdleStick === true,
      stick: state.input.aimFromStick === true,
    });
  });

  const host = registry.get('input');
  const send = (event) => host.ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const glass = { closest: () => null };
  let point = null;
  let px = 700;
  function pointAt(pos) {
    point = { x: pos.x, z: pos.z, active: true };
    px = px === 700 ? 740 : 700; // a real move: smaller than 3 px is not one
    send({ type: 'pointermove', clientX: px, clientY: 320 });
    send({ type: 'cursorProjection', x: point.x, z: point.z, tetherPointer: point });
  }
  const pad = { connected: true, id: 'Roped guns pad', index: 0, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const samplePad = () => send({ type: 'gamepadFrame', promptDevice: 'gamepad', tetherAttachment: null,
    frame: { pads: [structuredClone(pad)], captureMode: false } });

  const h = { state, p, a, b, gun, pad, shots, hits, step, send, pointAt, samplePad };
  h.tap = (code) => {
    send(flightKeyDownDescriptor(state, { code, shiftKey: false }, () => point || { active: false }));
    step();
    send(flightKeyUpDescriptor({ code }));
    step();
  };
  /** Tab until the wanted enemy is the pilot's lock. */
  h.tabTo = (body) => {
    for (let i = 0; i < 4; i++) {
      h.tap('Tab');
      if (state.player.targetId === body.id) return;
    }
    assert.fail(`Tab never reached ${body.id}`);
  };
  /** One left-button shot. `aim()` puts the pointer where the pilot is holding it that tick. */
  h.click = (aim) => {
    const pos = aim();
    pointAt(pos);
    step();
    pointAt(aim());
    const event = { type: 'mousedown', button: 0, target: glass, clientX: px, clientY: 320, timeStamp: 1 };
    const world = () => point;
    gun._cooldown = 0;
    const before = shots.length;
    send(flightMouseDownDescriptor(event, canvas, flightPointerDescriptor(event, canvas, state, world), state, world));
    step();
    assert.equal(shots.length, before + 1, 'LMB fired one shot');
    send(flightMouseUpDescriptor({ ...event, type: 'mouseup' }, world));
    step();
    const shot = shots[before];
    assert.equal(shot.intent, true, 'the shot was aimed by a live pointer');
    return shot;
  };
  /** One pad-trigger shot. */
  h.trigger = () => {
    samplePad();
    step();
    gun._cooldown = 0;
    pad.buttons[7] = { pressed: true, value: 1 };
    const before = shots.length;
    samplePad();
    step();
    pad.buttons[7] = { pressed: false, value: 0 };
    samplePad();
    assert.ok(shots.length > before, 'the trigger fired');
    return shots[before];
  };
  h.missileTarget = () => registry.get('weapons')._resolveTarget(p)?.id ?? null;
  h.truth = () => projectTargetTruth(state, createTargetTruth());

  const attached = registry.get('actions').kernel.attachments.create({
    defId: 'tether_standard', ownerId: p.id, targetId: a.id,
    sourceWorld: { ...p.pos, y: 0 }, targetWorld: { ...a.pos, y: 0 },
  });
  assert.equal(attached.ok, true, JSON.stringify(attached));
  step();
  step();
  assert.equal(state.player.tether.targetId, a.id, 'A is on the Rope');
  assert.equal(state.player.targetId, null, 'roping an enemy is not selecting it');
  return h;
}

const onRope = (h) => h.state.player.tether.active === true && h.state.player.tether.targetId === h.a.id;

test('the cursor on B: a round leaves for B and hits it while A swings on the Rope', async (t) => {
  const h = await towFixture(t);
  const shot = h.click(() => h.b.pos);
  assert.ok(off(shot.dir, shot.toPointer) < TOLERANCE, `fired ${shot.dir}, pointer ${shot.toPointer}`);
  assert.ok(off(shot.dir, shot.onRopeArc) > 0.5, 'nowhere near the body on the Rope');
  assert.equal(shot.gunTargetId, null, 'no body has the guns');
  assert.equal(h.missileTarget(), null, 'a missile does not take the roped enemy either');
  assert.equal(h.truth().reason, TARGET_REASON.FREE_AIM);
  assert.equal(h.truth().manualAimAuthoritative, true);
  for (let i = 0; i < 60 && !h.hits.length; i++) h.step();
  assert.deepEqual(h.hits, [h.b.id]);
  assert.ok(onRope(h), 'A never left the Rope');
  assert.equal(h.state.player.targetId, null, 'and nothing was selected to make it work');
});

test('empty space and the fire pot beside A stay the pointer\'s', async (t) => {
  const h = await towFixture(t);
  const empty = h.click(() => AWAY);
  assert.ok(off(empty.dir, empty.toPointer) < TOLERANCE);
  assert.equal(empty.gunTargetId, null);
  // Just clear of A's hull, on the side it is leaving. There is no cone around the enemy.
  const beside = h.click(() => {
    const speed = Math.hypot(h.a.vel.x, h.a.vel.z) || 1;
    const reach = Math.max(h.a.radius, modelTruthPlanarRadius(h.a)) + 4;
    return { x: h.a.pos.x - h.a.vel.x / speed * reach, z: h.a.pos.z - h.a.vel.z / speed * reach };
  });
  assert.ok(off(beside.dir, beside.toPointer) < TOLERANCE, `fired ${beside.dir}, pointer ${beside.toPointer}`);
  assert.ok(off(beside.dir, beside.onRopeArc) > 0.05, 'the round was not led onto A');
  assert.equal(beside.gunTargetId, null);
  assert.ok(onRope(h));
});

test('the pointer on A\'s hull asks for A: the shot takes the roped-target solve, not the cursor', async (t) => {
  const h = await towFixture(t);
  const shot = h.click(() => h.a.pos);
  assert.ok(off(shot.onRopeArc, shot.toPointer) > 0.05, 'the lead is visibly not the cursor');
  assert.ok(off(shot.dir, shot.onRopeArc) < TOLERANCE, `fired ${shot.dir}, solved ${shot.onRopeArc}`);
  assert.equal(shot.gunTargetId, h.a.id);
  assert.equal(h.state.player.targetId, null, 'aiming at it still selects nothing');
  h.pointAt(h.a.pos);
  h.step();
  assert.equal(h.missileTarget(), h.a.id);
  assert.equal(h.truth().reason, TARGET_REASON.LINE_TARGET);
});

test('Tab on B keeps the guns on B while A is roped, wherever the pointer is', async (t) => {
  const h = await towFixture(t);
  h.pointAt(h.b.pos);
  h.tabTo(h.b);
  for (const [name, aim] of [['away', () => AWAY], ['over A', () => h.a.pos]]) {
    const shot = h.click(aim);
    assert.ok(off(shot.dir, shot.leadB) < TOLERANCE, `${name}: fired ${shot.dir}, B's lead ${shot.leadB}`);
    assert.equal(shot.gunTargetId, h.b.id, name);
    assert.equal(shot.selectedId, h.b.id, name);
  }
  assert.equal(h.missileTarget(), h.b.id);
  assert.equal(h.truth().reason, TARGET_REASON.ASSIST);
  assert.ok(onRope(h));
});

test('Tab on A itself keeps its Rope lead with the pointer somewhere else', async (t) => {
  const h = await towFixture(t);
  h.pointAt(h.a.pos);
  h.tabTo(h.a);
  const shot = h.click(() => AWAY);
  assert.ok(off(shot.dir, shot.onRopeArc) < TOLERANCE, `fired ${shot.dir}, solved ${shot.onRopeArc}`);
  assert.equal(shot.gunTargetId, h.a.id);
  assert.equal(h.truth().reason, TARGET_REASON.LINE_TARGET);
});

test('assist off: even a pointer on A fires at the pointer', async (t) => {
  const h = await towFixture(t, { assist: 'off' });
  const shot = h.click(() => h.a.pos);
  assert.ok(off(shot.dir, shot.toPointer) < TOLERANCE, `fired ${shot.dir}, pointer ${shot.toPointer}`);
  assert.ok(off(shot.dir, shot.onRopeArc) > 0.05);
  assert.equal(shot.gunTargetId, null);
});

test('a pushed aim stick is manual aim; an idle one falls back to the roped enemy', async (t) => {
  // B is the nearer enemy, so the idle stick picks B as its selection by itself.
  const h = await towFixture(t, { bPos: { x: 70, z: -20 } });
  h.state.settings.controls.gamepad.curve = 'linear';
  const idle = h.trigger();
  assert.equal(idle.idleStick, true, 'nobody is aiming');
  assert.equal(idle.selectedId, h.b.id, 'the automatic pick is B');
  assert.equal(idle.gunTargetId, h.a.id, 'and it does not take the guns off the catch');
  assert.ok(off(idle.dir, idle.onRopeArc) < TOLERANCE, `fired ${idle.dir}, solved ${idle.onRopeArc}`);

  const wanted = -3 * Math.PI / 4;
  h.pad.axes[2] = Math.cos(wanted);
  h.pad.axes[3] = -Math.sin(wanted);
  const pushed = h.trigger();
  assert.equal(pushed.stick, true);
  assert.ok(off(pushed.dir, pushed.aimAngle) < TOLERANCE, `fired ${pushed.dir}, stick ${pushed.aimAngle}`);
  assert.ok(off(pushed.dir, wanted) < 0.1, `fired ${pushed.dir}, pushed ${wanted}`);
  assert.ok(off(pushed.dir, pushed.onRopeArc) > 0.5);

  h.pad.axes[2] = 0;
  h.pad.axes[3] = 0;
  h.samplePad();
  h.step();
  h.tabTo(h.b);
  const locked = h.trigger();
  assert.equal(locked.idleStick, true);
  assert.equal(locked.gunTargetId, h.b.id, 'a lock the pilot pressed for wins with the stick idle too');
  assert.ok(off(locked.dir, locked.leadB) < TOLERANCE, `fired ${locked.dir}, B's lead ${locked.leadB}`);
  assert.ok(onRope(h));
});
