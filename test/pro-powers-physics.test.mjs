/**
 * POWERS-PHYSICS-1 item 2 — Pull pulls and Shove shoves. V2 is the only powers physics, W-1 2026-12-06.
 *
 * Deterministic seeded scenarios on the real Rapier path:
 *
 *   Pull  — ten Wasps on a 150 WU ring around a cursor well. Target: at least 8 come within 40 WU
 *           of the centre inside the 1.2 s yank, with real body contacts.
 *   Shove — 11 t hulls at 30/70/150/169 WU inside the 170 WU punch. Target: the light bodies near
 *           the rim leave at 90+ WU/s and earn the existing hitstun law.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Group } from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';
import { createRunState } from '../src/core/runState.js';
import { powerPreviewPlan } from '../src/data/powerPreview.js';
import { addCargo } from '../src/systems/cargo.js';
import { massSeed } from '../src/systems/massSeed.js';
import { bombs } from '../src/systems/bombs.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { fields } from '../src/systems/fields.js';
import { physics } from '../src/core/physics.js';
import { HITSTUN_IMPULSE_EVENT, resolveHitstunLaw } from '../src/combat/impulseKernel.js';

const WASP_MASS = 11;        // ship_wasp authored mass (src/data/ships.js)
const WASP_RADIUS = 14;      // ship_wasp collisionRadius
const WASP_COMBAT_SPEED = 210; // drive_reaction_s combatSpeed (src/core/flight/propulsionCatalog.js)

async function boot({ seed = 4242 } = {}) {
  const sim = createSimulation({ seed, bus: createBus(), systems: [input, bombs, impulseCharges, massSeed, fields, physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.powerFire = 'press';
  state.settings.gameplay.controlScheme = 'pilot';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: -320 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {}, cap: 70, capMax: 70,
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true, 'rapier-dynamic should initialize headless');
  const hitstun = [];
  sim.bus.on(HITSTUN_IMPULSE_EVENT, (p) => hitstun.push(p));
  const outcomes = [];
  sim.bus.on('presentation:powerOutcome', p => outcomes.push(p));
  return {
    sim, state, player, hitstun, outcomes,
    cleanup: () => {
      physicsSys._disableSg02DynamicAuthority?.();
    },
  };
}

function wasp(sim, x, z) {
  return sim.spawn({
    type: 'ship', team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: WASP_RADIUS, collides: true, hull: 30, hullMax: 30, combatSpeed: WASP_COMBAT_SPEED,
    flightModel: { inertia: 40 },
    physicsBody: { schemaVersion: 1, radius: WASP_RADIUS, mass: WASP_MASS, inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { ai: { doctrine: 'balanced', passive: true }, combatProfileId: 'combat_profile_standard_ship' },
  });
}

function key(t, code, down, aim = null) {
  const host = t.sim.registry.get('input');
  if (aim && down) {
    host.ingestLaneDomEvent({ type: 'cursorProjection', ...aim });
    host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code }, () => ({ ...aim, active: true })));
  } else applyFlightKeyEvent(host, { code, pressed: down });
}

function press(t, action, aim) {
  const code = action === 'deployWell' ? 'Digit1' : 'Digit2';
  key(t, code, true, aim);
  key(t, code, false);
  t.sim.step();
  assert.equal(t.state.input.actions[action], false, 'the deploy edge is consumed');
}

async function pullRun() {
  const t = await boot();
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ring.push(wasp(t.sim, Math.cos(a) * 150, Math.sin(a) * 150));
  }
  press(t, 'deployWell', { x: 0, z: 0 });
  assert.equal(t.outcomes.length, 1);
  assert.equal(t.outcomes[0].count, 10);
  const minR = ring.map((b) => Math.hypot(b.pos.x, b.pos.z));
  let contactPairs = 0;
  const ticks = Math.round(1.2 / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    t.sim.step();
    ring.forEach((b, n) => { minR[n] = Math.min(minR[n], Math.hypot(b.pos.x, b.pos.z)); });
    for (let a = 0; a < ring.length; a++) {
      for (let b = a + 1; b < ring.length; b++) {
        const d = Math.hypot(ring[a].pos.x - ring[b].pos.x, ring[a].pos.z - ring[b].pos.z);
        if (d <= ring[a].radius + ring[b].radius) contactPairs++;
      }
    }
  }
  const inside = minR.filter((r) => r <= 40).length;
  const result = { inside, minR: minR.map((r) => +r.toFixed(1)), contactPairs };
  t.cleanup();
  return result;
}

async function shoveRun() {
  const t = await boot();
  t.player.pos.x = 0; t.player.pos.z = 0;
  const radii = [30, 70, 150, 169];
  const bodies = radii.map((r) => wasp(t.sim, r, r % 2 ? 4 : -4));
  press(t, 'deployRepulsor');
  assert.equal(t.outcomes.length, 1);
  assert.equal(t.outcomes[0].count, 4);
  const punchTicks = Math.round(0.35 / SIM_DT);
  for (let i = 0; i < punchTicks; i++) t.sim.step();
  const punchEnd = bodies.map((b) => Math.hypot(b.vel.x, b.vel.z));
  for (let i = 0; i < Math.round(1.5 / SIM_DT); i++) t.sim.step();
  const out = bodies.map((b) => Math.hypot(b.pos.x, b.pos.z) > 170);
  // Every receipt this shove published for the tested bodies, with the law that turns it into
  // control loss. A rim receipt is one delivered at 150 or 169 WU.
  const receipts = t.hitstun
    .filter((p) => bodies.some((b) => b.id === p.victimId) && p.provenance && p.provenance.tag === 'field_repulsor')
    .map((p) => ({ victimId: p.victimId, deltaV: p.deltaV, law: resolveHitstunLaw({
      deltaV: p.deltaV, victimCruise: WASP_COMBAT_SPEED,
      attackerMass: 28, victimMass: WASP_MASS,
    }).durationS }));
  const rimIds = new Set([bodies[2].id, bodies[3].id]);
  const rimReceipts = receipts.filter((r) => rimIds.has(r.victimId));
  const result = {
    punchEnd: punchEnd.map((s) => +s.toFixed(1)),
    out,
    receipts,
    rimReceipts,
    rimTumble: rimReceipts.some((r) => r.deltaV >= 60 && r.law > 0),
  };
  t.cleanup();
  return result;
}

test('Pull brings 8+ of 10 Wasps inside 40 WU in the 1.2 s yank, with contacts', async () => {
  const pull = await pullRun();
  console.log(`POWERS-PHYSICS pull: ${pull.inside}/10 inside 40 WU, min radii ${pull.minR.join(', ')}, contact pairs ${pull.contactPairs}`);
  assert.ok(pull.inside >= 8, `Pull must stack the pack: ${pull.inside}/10 inside 40 WU in 1.2 s`);
  assert.ok(pull.contactPairs > 0, 'the converging hulls really meet (geometric contact pairs)');
});

test('Shove clears the rim at 90+ WU/s through the existing hitstun law', async () => {
  const shove = await shoveRun();
  console.log(`POWERS-PHYSICS shove punch-end speed: ${shove.punchEnd.join(' / ')} WU/s; out ${shove.out.join(',')}`);
  console.log(`POWERS-PHYSICS shove receipts: ${shove.receipts.map((r) => `${r.deltaV.toFixed(0)}->${r.law.toFixed(2)}s`).join(', ')}`);
  assert.ok(shove.punchEnd[2] >= 90, `an 11 t hull at 150 WU leaves at 90+ WU/s (got ${shove.punchEnd[2]})`);
  assert.ok(shove.punchEnd[3] >= 90, `an 11 t hull at 169 WU leaves at 90+ WU/s (got ${shove.punchEnd[3]})`);
  assert.ok(shove.rimTumble, 'the rim receipt resolves to a real hitstun duration (status_tumbling follows)');
  assert.deepEqual(shove.out, [true, true, true, true], 'every shoved body clears the 170 WU radius');
});

function movingBody(t, type, x, vz = 4) {
  return t.sim.spawn({ type, team: 1, pos: { x, z: 0 }, vel: { x: 0, z: vz },
    radius: 8, mass: 35, hull: 200, hullMax: 200, collides: true, data: {} });
}

function checkResult(t, result, body = null) {
  assert.deepEqual(t.outcomes.map(p => p.result), [result]);
  const p = t.outcomes.shift();
  if (body) {
    assert.equal(p.targetId, body.id);
    assert.equal(p.targetGeneration, body.occupantGeneration);
    assert.ok(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z));
  }
  return p;
}

for (const mode of ['adventure', 'swarm']) {
  async function flight() {
    const t = await boot();
    if (mode === 'swarm') t.state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
      { phase: 'active', wave: 1 });
    t.player.pos.z = 0;
    t.state.settings.gameplay.powerFire = 'aim';
    return t;
  }

  test(mode + ' Deep Cast grip reaches the worker preview and the released Pull', async () => {
    const t = await flight();
    try {
      const { sim, state } = t;
      (mode === 'swarm' ? state.run : state.player).pilot = { nodes: ['conjurer_deep_cast'] };
      const wreck = movingBody(t, 'wreck', 110, 0);
      const cursor = { x: 55, z: 0 };
      sim.registry.get('input').ingestLaneDomEvent({ type: 'cursorProjection', ...cursor });
      key(t, 'Digit1', true, cursor);
      sim.step();
      const tap = powerPreviewPlan(state).moves[0];
      sim.runTicks(71);
      const domains = new Map();
      for (const update of createDomainDiffer().diff(state, state.tick).updates) {
        if (update.segs[0] === 'fields') applyDomainPathUpdate(domains, update);
      }
      const deep = powerPreviewPlan({ ...state, fields: domains.get('fields') }).moves[0];
      assert.equal(deep.id, wreck.id);
      assert.ok(deep.path[2] < tap.path[2], 'full grip previews a stronger inward pull');
      assert.deepEqual(deep.path, powerPreviewPlan(state).moves[0].path);
      key(t, 'Digit1', false);
      sim.step();
      assert.equal(state.input.actions.deployWellHoldTicks, 72);
      assert.ok(checkResult(t, 'hit', wreck).contacts[0].dx < 0);
    } finally { t.cleanup(); }
  });

  test(mode + ' real rack drop, denied repeat and command respect the warning beat', async () => {
    const t = await flight();
    try {
      const rack = t.state.bombs.rack.cells[0];
      const stock = rack.count;
      const rock = movingBody(t, 'wreck', -75);
      const ghost = t.sim.spawn({ type: 'wreck', pos: { x: -74, z: 12 }, vel: { x: 0, z: 10 },
        mass: 40, radius: 9, hull: 100, hullMax: 100, collides: true, physicsBody: false, data: {} });
      const tap = () => { key(t, 'Digit4', true); key(t, 'Digit4', false); t.sim.step(); };
      tap(); tap();
      assert.deepEqual(t.outcomes.map(p => p.result), ['dropped', 'cooldown']);
      assert.equal(rack.count, stock - 1);
      t.sim.runTicks(32);
      const plan = powerPreviewPlan(t.state, 'bomb');
      assert.ok(plan.moves.some(m => m.id === rock.id));
      assert.ok(!plan.moves.some(m => m.id === ghost.id));
      tap();
      assert.equal(t.outcomes.length, 2);
      t.sim.runTicks(40);
      assert.deepEqual(t.outcomes.map(p => p.result), ['dropped', 'cooldown', 'hit']);
      assert.ok(t.outcomes[2].contacts.some(c => c.targetId === rock.id && c.dx !== 0));
      assert.notEqual(rock.vel.x, 0);
      assert.ok(!t.outcomes[2].contacts.some(c => c.targetId === ghost.id));
      assert.equal(rack.count, stock - 1);
    } finally { t.cleanup(); }
  });

  for (const [i, verb] of ['pull', 'shove', 'pin', 'bomb', 'rig'].entries()) {
    test(mode + ' ' + verb + ' moves the previewed life through real input and Rapier', async () => {
      const t = await flight();
      try {
        const { state, player, sim } = t;
        const code = 'Digit' + (i + 1);
        if (verb === 'bomb') assert.equal(addCargo(state, 'cmdty_impulse_charge', 2), 2);
        const body = verb === 'shove' ? wasp(sim, 100, 0)
          : movingBody(t, verb === 'pull' || verb === 'rig' ? 'wreck' : 'asteroid', 108);
        if (verb === 'shove') body.vel.z = 5;
        if (verb === 'bomb') sim.spawn({ type: 'ship', team: 1, pos: { x: 60, z: 0 },
          vel: { x: 0, z: 4 }, radius: 8, collides: true, physicsBody: false, data: {} });
        const energy = player.cap;
        const aimed = !['shove', 'rig'].includes(verb);
        if (aimed) {
          t.sim.registry.get('input').ingestLaneDomEvent({ type: 'cursorProjection', x: verb === 'pull' ? 62 : 108, z: 0 });
          key(t, code, true, { x: verb === 'pull' ? 62 : 108, z: 0 });
          sim.runTicks(3);
          assert.equal(t.outcomes.length, 0);
        }
        const plan = powerPreviewPlan(state, aimed ? null : verb);
        assert.equal(plan.power, verb);
        assert.equal(plan.blocked, null);
        assert.equal(plan.targetId, body.id);
        assert.equal(plan.targetGeneration, body.occupantGeneration);
        if (!aimed) key(t, code, true);
        key(t, code, false);
        sim.step();
        assert.equal(powerPreviewPlan(state), null);
        if (verb === 'bomb') {
          const thrown = checkResult(t, 'thrown');
          assert.equal(state.player.cargo.items.cmdty_impulse_charge, 1);
          const device = state.entities.get(thrown.targetId);
          assert.equal(device.data.armed, false);
          sim.runTicks(55);
          assert.equal(device.data.hostId, body.id);
          const det = powerPreviewPlan(state, 'bomb');
          assert.ok(det.moves.some(m => m.id === body.id && m.toX > m.x));
          key(t, code, true); key(t, code, false); sim.step();
          const hit = checkResult(t, 'hit', body);
          assert.ok(hit.contacts[0].dx > 0 && body.vel.x > 0);
          assert.equal(state.player.cargo.items.cmdty_impulse_charge, 1);
        } else if (verb === 'pin') {
          assert.equal(t.outcomes.length, 0, 'bolt still travelling');
          sim.runTicks(18);
          const p = checkResult(t, 'staked', body);
          assert.equal(p.readyAt, state.player.massSeed.cooldownUntil);
          assert.equal(body.data.masslineAnchor, true);
          assert.ok(Math.abs(body.pos.z - p.pos.z) < 2 && Math.abs(body.vel.z) < 1);
        } else if (verb === 'rig') {
          assert.equal(plan.moves[0].effect, 'capture');
          checkResult(t, 'captured', body);
          assert.equal(state.fields.plow.held[0].id, body.id);
          sim.runTicks(4);
          const domains = new Map();
          for (const update of createDomainDiffer().diff({ fields: state.fields }, state.tick).updates) {
            applyDomainPathUpdate(domains, update);
          }
          const mirrored = powerPreviewPlan({ ...state, fields: domains.get('fields') }, verb);
          assert.equal(mirrored.moves[0].effect, 'launch');
          assert.equal(mirrored.targetGeneration, body.occupantGeneration);
          key(t, code, true); key(t, code, false); sim.step();
          checkResult(t, 'launched', body);
          assert.ok(body.vel.x > 100);
          assert.equal(state.fields.plow.held.length, 0);
        } else {
          const p = checkResult(t, 'hit', body);
          const sign = verb === 'pull' ? -1 : 1;
          // The wreck can cross the well and swing past its starting point by 1.5 s.
          assert.ok(sign * (plan.moves[0].path[2] - plan.moves[0].x) > 0);
          assert.ok(Math.abs(p.contacts[0].dx - body.vel.x) < 0.1);
          assert.ok(sign * p.contacts[0].dx > 0 && sign * body.vel.x > 0);
          assert.equal(p.readyAt, state.fields.cooldowns[verb === 'pull' ? 'well' : 'repulsor']);
        }
        if (verb !== 'rig') {
          assert.ok(powerPreviewPlan(state, verb).blocked);
          key(t, code, true); key(t, code, false); sim.step();
          const denied = checkResult(t, 'cooldown');
          assert.equal(denied.accepted, false);
          assert.ok(denied.readyAt > state.simTime);
        }
        assert.equal(player.cap, energy);
        sim.runTicks(3);
        assert.equal(t.outcomes.length, 0);
      } finally { t.cleanup(); }
    });
  }
}

function picture(t, body) {
  const root = new Group();
  t.state.render = { meshes: new Map([[body.id, root]]) };
  const fx = new PowerFx(new Scene(), {});
  const events = new Map();
  for (const [name, method] of [
    ['massSeed:stakeCast', 'stakeCast'], ['massSeed:staked', 'staked'],
    ['massSeed:stakeReleased', 'stakeReleased'], ['fields:plowLaunched', 'plowLaunched'],
    ['presentation:powerOutcome', 'onOutcome'],
  ]) t.sim.bus.on(name, p => { events.set(name, p); fx[method](p, t.state); });
  t.sim.bus.on('fields:plowDropped', p => events.set('drop', p));
  const draw = () => fx.update(SIM_DT, t.state);
  const tap = (code, aim) => {
    key(t, code, true, aim); key(t, code, false); t.sim.step(); draw();
  };
  draw();
  return { root, fx, events, tap, draw };
}

test('Moving Pin seats on arrival, braces along accepted Pull and clears on sector exit', async () => {
  const t = await boot();
  t.player.pos.z = 0;
  const body = movingBody(t, 'asteroid', 108, 12);
  const { fx, events, tap, draw } = picture(t, body);
  try {
    tap('Digit3', { x: 108, z: 0 });
    assert.equal(fx.activeStakes.size, 0);
    for (let i = 0; i < 18 && !events.has('massSeed:staked'); i++) { t.sim.step(); draw(); }
    const anchor = events.get('massSeed:staked').pos;
    const cast = events.get('massSeed:stakeCast');
    assert.notEqual(anchor.z, cast.to.z);
    const [A, B, C, D] = fx.sheets.arrays;
    assert.equal(D[7], SHEET_KIND.CLAMP_VANE);
    assert.equal(B[5], body.radius);
    assert.equal(B[4], Math.fround(Math.atan2(cast.from.z - anchor.z, cast.from.x - anchor.x)));
    checkResult(t, 'staked', body);
    tap('Digit1', { x: 108, z: 64 });
    const hit = checkResult(t, 'hit', body).contacts[0];
    assert.ok(hit.dz > 0);
    assert.equal(B[0], Math.fround(Math.atan2(hit.dz, hit.dx)));
    assert.ok(C[0] > 9);
    assert.deepEqual([A[0], A[2]], [Math.fround(anchor.x), Math.fround(anchor.z)]);
    assert.deepEqual([A[4], A[6]], [Math.fround(body.pos.x), Math.fround(body.pos.z)]);
    t.sim.bus.emit('sector:exit', {});
    draw();
    assert.equal(events.get('massSeed:stakeReleased').targetId, body.id);
    assert.equal(fx.activeStakes.size, 0);
    // FX-31 review B1: sector exit clears PIN sheets; the energised-body
    // FLANK_CURTAIN trail is sim-owned (body.energisedUntil still live) and
    // legitimately survives — kind-scope to pin sheets, do not demand 0.
    {
      const [, , , D] = fx.sheets.arrays;
      for (let i = 0; i < fx.sheets.sustainedCursor; i++) {
        const kind = D[i * 4 + 3];
        assert.notEqual(kind, SHEET_KIND.CLAMP_VANE, 'no pin clamp vane survives sector exit');
        assert.notEqual(kind, SHEET_KIND.TENSION_CABLE, 'no pin tension cable survives sector exit');
      }
    }
  } finally { fx.dispose(); t.cleanup(); }
});

for (const mode of ['low', 'reducedMotion', 'reducedFlash']) {
  test('Rig turns its loaded mouth and ejects along the committed axis / ' + mode, async () => {
    const t = await boot();
    t.player.pos.z = 0;
    t.player.angVel = 0.8;
    t.state.settings.video = { qualityPreset: mode === 'low' ? 'low' : 'high' };
    t.state.settings.accessibility = { reducedMotion: mode === 'reducedMotion', reducedFlash: mode === 'reducedFlash' };
    const body = movingBody(t, 'wreck', 108);
    const { root, fx, events, tap, draw } = picture(t, body);
    try {
      tap('Digit5');
      checkResult(t, 'captured', body);
      assert.ok(root.userData.powerPlowRim > 0);
      const start = fx.plow.dz;
      t.sim.runTicks(5); draw();
      const cone = t.state.fields.active.find(f => f.kind === 'cone' && f.ownerId === t.player.id);
      assert.notEqual(cone.dir.z, start);
      assert.equal(fx.plow.dz, cone.dir.z);
      const end = fx.sheets.straight.geometry.getAttribute('fB');
      for (const [tip, side] of [[1, -1], [3, 1]]) {
        const theta = Math.atan2(cone.dir.z, cone.dir.x) + side * cone.halfAngleRad;
        assert.ok(Math.abs(end.getX(tip) - cone.center.x - cone.radius * Math.cos(theta)) < 0.001);
        assert.ok(Math.abs(end.getZ(tip) - cone.center.z - cone.radius * Math.sin(theta)) < 0.001);
      }
      t.sim.registry.get('input').ingestLaneDomEvent({ type: 'cursorProjection', x: -120, z: -110 });
      const first = fx.sparks.cursor;
      tap('Digit5');
      const launch = events.get('fields:plowLaunched');
      assert.deepEqual(launch.ids, [body.id]);
      assert.equal(root.userData.powerPlowRim, 0);
      assert.equal(fx.stats.plowHeldBodies, 0);
      assert.equal(fx.stats.plowTrailBodies, 1);
      assert.equal(fx.sparks.cursor, first + 2);
      const v = fx.sparks.attrs[1], speed = mode === 'reducedMotion' ? 0 : Math.min(320, launch.speed);
      assert.equal(v.getX(first), Math.fround(launch.dir.x * speed));
      assert.equal(v.getZ(first), Math.fround(launch.dir.z * speed));
      assert.equal(fx.sparks.attrs[2].getX(first), mode === 'reducedFlash' ? 1 : 2);
    } finally { fx.dispose(); t.cleanup(); }
  });
}

test('Rig disruption relaxes at rest and an empty sweep carries nothing', async () => {
  const t = await boot();
  t.player.pos.z = 0;
  const body = movingBody(t, 'wreck', 108);
  const { root, fx, events, tap, draw } = picture(t, body);
  try {
    tap('Digit5');
    checkResult(t, 'captured', body);
    const first = fx.sparks.cursor;
    t.sim.registry.get('fields').disruptNear(t.state, t.player.pos, 100);
    t.sim.step(); draw();
    assert.equal(events.get('drop').count, 1);
    assert.equal(events.has('fields:plowLaunched'), false);
    assert.equal(root.userData.powerPlowRim, 0);
    assert.equal(fx.stats.plowTrailBodies, 0);
    assert.equal(fx.sparks.cursor, first + 1);
    assert.equal(fx.sparks.attrs[1].getX(first), 0);
    assert.equal(fx.sparks.attrs[1].getZ(first), 0);
    t.player.rot = Math.PI;
    tap('Digit5');
    checkResult(t, 'opened');
    assert.equal(fx.stats.plowHeldBodies, 0);
    assert.equal(fx.sheets.straightCount, 0);
    assert.equal(root.userData.powerPlowRim, 0);
  } finally { fx.dispose(); t.cleanup(); }
});

test('A blocked Pin returns two open jaws at the source without a second grip', async () => {
  const t = await boot();
  t.player.pos.z = 0;
  const body = movingBody(t, 'asteroid', 108);
  const { fx, tap, draw } = picture(t, body);
  try {
    tap('Digit3', { x: 108, z: 0 });
    t.sim.runTicks(18); draw();
    checkResult(t, 'staked', body);
    const first = fx.sheets.transientBase + fx.sheets.cursor;
    tap('Digit3', { x: -100, z: 0 });
    assert.equal(checkResult(t, 'cooldown').accepted, false);
    const [A, B, , D] = fx.sheets.arrays;
    for (const i of [first, first + 1]) {
      assert.equal(D[i * 4 + 3], SHEET_KIND.CLAMP_VANE);
      assert.equal(A[i * 4], Math.fround(t.player.pos.x));
      assert.ok(B[i * 4 + 1] > B[i * 4 + 2]);
    }
    assert.deepEqual([...fx.activeStakes.keys()], [body.id]);
  } finally { fx.dispose(); t.cleanup(); }
});

test('Pin loses immunity race during flight without seating a tooth on the receiver', async () => {
  const t = await boot();
  t.player.pos.z = 0;
  const body = movingBody(t, 'asteroid', 108);
  const { fx, events, tap, draw } = picture(t, body);
  try {
    tap('Digit3', { x: 108, z: 0 });
    assert.equal(events.get('massSeed:stakeCast').targetId, body.id);
    body.flags = { ...body.flags, docked: true };
    t.sim.step(); draw();
    checkResult(t, 'immune', body);
    assert.equal(events.has('massSeed:staked'), false);
    assert.equal(fx.activeStakes.size, 0);
    assert.equal(fx.sheets.sustainedCursor, 0);
    assert.equal(fx.pinAttempt, null);
  } finally { fx.dispose(); t.cleanup(); }
});
