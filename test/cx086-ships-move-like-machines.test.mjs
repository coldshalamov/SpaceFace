import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
/**
 * CX-086 — Ships move like machines.
 *
 * Presentation tests verifying:
 *  1. Across 20 scripted manoeuvres (player & enemy hulls, including external pull fights),
 *     lit thrusters' net force direction is within 20° of the commanded force (and yaw sign matches).
 *  2. Zero-force / idle state lights zero thrusters and zero thruster lights.
 *  3. Enemy hulls (e.g. Lancer lining up) fire bow retros and corner RCS through the live VFX seam.
 *  4. Presentation-only hull banking rolls player & enemy hulls into turns by up to 25°
 *     without mutating sim `entity.bank`.
 *  5. Boost plume & visible boost trail stay capped at <= 1.5× hull length.
 *  6. Heat-coloured plume light reaches the deck when low over the Foundry floor, and is dark at zero force.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import {
  allocateThrusters,
  buildCommandedWrench,
  createAllocationOutput,
  detectExternalPull,
  HULL_THRUSTER_LAYOUTS,
  MAX_BOOST_TRAIL_HULL_MULT,
  maxBoostTrailLengthWU,
  netForceDirectionErrorDeg,
  resolveHullThrusterLayout,
  resolveShipHullLengthWU,
  THRUSTER_ROLES,
} from '../src/render/thruster/thrusterAllocator.js';
import {
  MAX_HULL_BANK_DEG,
  MAX_HULL_BANK_RAD,
  hullBankAuthorityFor,
  integrateHullBank,
  targetHullBankRad,
} from '../src/render/thruster/hullBanking.js';
import { resolveActuatorScale } from '../src/render/rcsJets.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { PLAYER_PLASMA_STREAM_RECIPE } from '../src/render/thruster/recipes/plasmaStreamRecipe.js';
import { EventLightPool } from '../src/render/thruster/systems/eventLight.js';
import { KESTREL_MAIN_PLUME_RECIPE } from '../src/render/thruster/recipes/kestrelRecipes.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { vfx } from '../src/render/vfx.js';
import {
  OVERFLOW_ROLE_REVERSE_LEFT,
  OVERFLOW_ROLE_REVERSE_RIGHT,
} from '../src/render/thruster/systems/overflowRibbonJets.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

const SCALE = resolveActuatorScale({
  family: 'reaction',
  mainAccel: 40,
  reverseAccel: 24,
  strafeAccel: 20,
  yawAccel: 10,
  yawBrake: 14,
});

function litRoles(alloc) {
  const roles = [];
  for (let i = 0; i < alloc.litCount; i++) roles.push(alloc.firings[i].role);
  return roles;
}

test('straight braking fires an even bow pair without side jets or yaw on every hull', () => {
  const out = createAllocationOutput();
  for (const layout of Object.values(HULL_THRUSTER_LAYOUTS)) {
    allocateThrusters(layout, { fx: 0, fz: 1, tau: 0.5 }, null, out);
    for (const fx of [-0.25, -1, -1.15]) {
      const jets = allocateThrusters(layout, { fx, fz: 0, tau: 0 }, null, out);
      assert.equal(jets.litCount, 2, layout.id);
      assert.equal(jets.rcsPeak, 0);
      assert.ok(jets.retroPortActivation > 0);
      assert.equal(jets.retroPortActivation, jets.retroStarboardActivation);
      assert.equal(jets.netFz, 0);
      assert.equal(jets.netTau, 0);
      assert.ok(Math.abs(jets.netFx - fx) < 0.02, layout.id);
    }
  }
});

test('CX-086: across 20 scripted manoeuvres, lit thrusters net force direction is within 20° of commanded force', () => {
  const pose = { x: 100, y: 0, z: -40, rot: 0.4, radius: 14 };
  const out = createAllocationOutput(8);

  const manoeuvres = [
    // 1–4: axial drive, boost, hard brake, gentle decel
    {
      name: '01 pure forward thrust (Hitch)',
      hull: 'ship_kestrel',
      actuators: { main: 40, reverse: 0, lateral: 0, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.MAIN],
    },
    {
      name: '02 boost forward thrust (Hitch)',
      hull: 'ship_kestrel',
      actuators: { main: 40, reverse: 0, lateral: 0, yaw: 0, boosting: true, boostFraction: 1 },
      boosting: true,
      expectRoles: [THRUSTER_ROLES.MAIN],
      expectMainMin: 1.1,
    },
    {
      name: '03 pure hard brake (Hitch)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 24, lateral: 0, yaw: 0, pilotBrake: true },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD],
      expectMainZero: true,
    },
    {
      name: '04 gentle braking decel (Lancer)',
      hull: 'lancer_sniper',
      actuators: { main: 0, reverse: 10, lateral: 0, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD],
      expectMainZero: true,
    },
    // 5–6: pure yaw turns (corner RCS quads)
    {
      name: '05 pure starboard turn (corner RCS couple)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 0, lateral: 0, yaw: SCALE.yaw * 0.9 },
      expectRoles: [THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_STARBOARD],
      expectTauSign: 1,
      expectMainZero: true,
    },
    {
      name: '06 pure port turn (corner RCS couple)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 0, lateral: 0, yaw: -SCALE.yaw * 0.9 },
      expectRoles: [THRUSTER_ROLES.RCS_BOW_STARBOARD, THRUSTER_ROLES.RCS_STERN_PORT],
      expectTauSign: -1,
      expectMainZero: true,
    },
    // 7–8: pure lateral strafes
    {
      name: '07 pure starboard strafe (Bastion)',
      hull: 'ship_bastion',
      actuators: { main: 0, reverse: 0, lateral: 20, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_PORT],
    },
    {
      name: '08 pure port strafe (Bastion)',
      hull: 'ship_bastion',
      actuators: { main: 0, reverse: 0, lateral: -20, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.RCS_BOW_STARBOARD, THRUSTER_ROLES.RCS_STERN_STARBOARD],
    },
    // 9–12: four diagonal translation quadrants
    {
      name: '09 forward + starboard diagonal (+45°)',
      hull: 'ship_kestrel',
      actuators: { main: 28, reverse: 0, lateral: 14, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_PORT],
    },
    {
      name: '10 forward + port diagonal (-45°)',
      hull: 'ship_hornet',
      actuators: { main: 28, reverse: 0, lateral: -14, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_STARBOARD, THRUSTER_ROLES.RCS_STERN_STARBOARD],
    },
    {
      name: '11 brake + starboard diagonal (+135°)',
      hull: 'ship_pelican',
      actuators: { main: 0, reverse: 18, lateral: 14, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD, THRUSTER_ROLES.RCS_BOW_PORT],
    },
    {
      name: '12 brake + port diagonal (-135°)',
      hull: 'ship_atlas',
      actuators: { main: 0, reverse: 18, lateral: -14, yaw: 0 },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD, THRUSTER_ROLES.RCS_BOW_STARBOARD],
    },
    // 13–16: blended manoeuvres (drive+turn, brake+turn Lancer lineup, strafe+turn)
    {
      name: '13 forward + hard starboard turn',
      hull: 'ship_kestrel',
      actuators: { main: 36, reverse: 0, lateral: 0, yaw: SCALE.yaw * 0.85 },
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_STARBOARD],
      expectTauSign: 1,
    },
    {
      name: '14 forward + hard port turn (Warden)',
      hull: 'ship_warden',
      actuators: { main: 32, reverse: 0, lateral: 0, yaw: -SCALE.yaw * 0.85 },
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_STARBOARD, THRUSTER_ROLES.RCS_STERN_PORT],
      expectTauSign: -1,
    },
    {
      name: '15 Lancer braking and turning to line up shot',
      hull: 'lancer_sniper',
      actuators: { main: 0, reverse: 20, lateral: 0, yaw: SCALE.yaw * 0.75 },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD, THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_STARBOARD],
      expectTauSign: 1,
    },
    {
      name: '16 blended strafe starboard + starboard yaw (single loaded bow corner)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 0, lateral: 12, yaw: SCALE.yaw * 0.6 },
      expectRoles: [THRUSTER_ROLES.RCS_BOW_PORT],
      expectTauSign: 1,
    },
    // 17–20: fighting external pulls (aft well, forward well, oblique well, tow/Pin)
    {
      name: '17 fighting an aft gravity well (main fires at max)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 0, lateral: 0, yaw: 0 },
      externalPull: { active: true, pullX: -Math.cos(pose.rot), pullZ: -Math.sin(pose.rot), strength: 1.0, source: 'well' },
      expectRoles: [THRUSTER_ROLES.MAIN],
      expectMainMin: 1.0,
    },
    {
      name: '18 fighting a forward gravity well (bow retros fire at max)',
      hull: 'ship_kestrel',
      actuators: { main: 0, reverse: 0, lateral: 0, yaw: 0 },
      externalPull: { active: true, pullX: Math.cos(pose.rot), pullZ: Math.sin(pose.rot), strength: 1.0, source: 'well' },
      expectRoles: [THRUSTER_ROLES.RETRO_PORT, THRUSTER_ROLES.RETRO_STARBOARD],
      expectMainZero: true,
    },
    {
      name: '19 fighting an oblique 60° gravity well (main + lateral RCS angled against pull)',
      hull: 'ship_drifter',
      actuators: { main: 0, reverse: 0, lateral: 0, yaw: 0 },
      externalPull: {
        active: true,
        pullX: -Math.cos(pose.rot + Math.PI / 3),
        pullZ: -Math.sin(pose.rot + Math.PI / 3),
        strength: 1.0,
        source: 'well',
      },
      // Counter-pull is +X (forward) and +Z (starboard), so main + port RCS push forward-starboard
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_PORT, THRUSTER_ROLES.RCS_STERN_PORT],
    },
    {
      name: '20 fighting a heavy tow / Pin stake on Saucer hull',
      hull: 'ship_saucer',
      actuators: { main: 12, reverse: 0, lateral: 0, yaw: 0 },
      externalPull: {
        active: true,
        pullX: -Math.cos(pose.rot - Math.PI / 6),
        pullZ: -Math.sin(pose.rot - Math.PI / 6),
        strength: 1.1,
        source: 'pin',
      },
      // Counter-pull is +X (forward) and -Z (port), so main + starboard RCS push forward-port
      expectRoles: [THRUSTER_ROLES.MAIN, THRUSTER_ROLES.RCS_BOW_STARBOARD, THRUSTER_ROLES.RCS_STERN_STARBOARD],
    },
  ];

  assert.equal(manoeuvres.length, 20, 'suite covers exactly 20 scripted manoeuvres');

  for (const m of manoeuvres) {
    const layout = resolveHullThrusterLayout(m.hull);
    const wrench = buildCommandedWrench(m.actuators, SCALE, {
      boosting: !!m.boosting,
      rot: pose.rot,
      externalPull: m.externalPull || null,
    });
    const alloc = allocateThrusters(layout, wrench, pose, out);
    assert.equal(alloc, out, `${m.name}: reuses caller allocation output`);
    assert.ok(alloc.litCount > 0, `${m.name}: must light at least one thruster`);

    const errDeg = netForceDirectionErrorDeg(alloc);
    assert.ok(
      errDeg <= 20,
      `${m.name}: net force direction error ${errDeg.toFixed(2)}° exceeds 20° (cmd=[${alloc.commandedFx.toFixed(2)}, ${alloc.commandedFz.toFixed(2)}], net=[${alloc.netFx.toFixed(2)}, ${alloc.netFz.toFixed(2)}])`,
    );

    const roles = litRoles(alloc);
    for (const expected of m.expectRoles || []) {
      assert.ok(roles.includes(expected), `${m.name}: expected ${expected} lit, got [${roles.join(', ')}]`);
    }
    if (m.expectMainZero) {
      assert.equal(alloc.mainActivation, 0, `${m.name}: main must stay dark`);
    }
    if (m.expectMainMin != null) {
      assert.ok(alloc.mainActivation >= m.expectMainMin, `${m.name}: main ${alloc.mainActivation} < ${m.expectMainMin}`);
    }
    if (m.expectTauSign) {
      assert.equal(Math.sign(alloc.netTau), m.expectTauSign, `${m.name}: yaw torque sign mismatch (${alloc.netTau})`);
    }
    // Every firing obeys Newton's third law (exhaust = -push) in world space
    for (let i = 0; i < alloc.litCount; i++) {
      const f = alloc.firings[i];
      const dot = f.dirX * f.pushX + f.dirZ * f.pushZ;
      assert.ok(dot < -0.999, `${m.name} (${f.name}): exhaust must oppose push (dot=${dot})`);
    }
  }
});

test('CX-086: zero force produces zero lit thrusters and zero thruster light', () => {
  const layout = HULL_THRUSTER_LAYOUTS.ship_kestrel;
  const zeroWrench = buildCommandedWrench({ main: 0, reverse: 0, lateral: 0, yaw: 0 }, SCALE);
  assert.equal(zeroWrench.hasForce, false);
  const alloc = allocateThrusters(layout, zeroWrench, { x: 0, z: 0, rot: 0, radius: 14 });
  assert.equal(alloc.litCount, 0);
  assert.equal(alloc.mainActivation, 0);
  assert.equal(alloc.retroPeak, 0);
  assert.equal(alloc.rcsPeak, 0);

  const pool = new EventLightPool(KESTREL_MAIN_PLUME_RECIPE, { maxLights: 4 });
  const snap = pool.updateMain(0, { x: 0, y: 0, z: 0 }, 1, 0);
  assert.equal(snap.activeCount, 0, 'EventLightPool must stay dark at zero throttle/boost');
  assert.equal(snap.lights[0].alive, false);
  assert.equal(snap.lights[0].intensity, 0);
});

test('CX-086: detectExternalPull recognizes gravity wells, taut towlines, and Pin stakes', () => {
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 14 };
  const target = { id: 2, type: 'asteroid', alive: true, pos: { x: 0, z: 80 }, radius: 12 };
  const entities = new Map([[1, ship], [2, target]]);

  // Gravity well pulling +X
  const wellPull = detectExternalPull({
    simTime: 10,
    fields: { active: [{ id: 'w1', kind: 'well', x: 50, z: 0, radius: 120 }] },
  }, ship);
  assert.equal(wellPull.active, true);
  assert.equal(wellPull.source, 'well');
  assert.ok(wellPull.pullX > 0.99);

  // Taut tow pulling +Z
  const towPull = detectExternalPull({
    simTime: 10,
    playerId: 1,
    entities,
    player: { tether: { active: true, targetId: 2, phase: 'loaded', load: 0.85 } },
  }, ship);
  assert.equal(towPull.active, true);
  assert.equal(towPull.source, 'tow');
  assert.ok(towPull.pullZ > 0.99);

  // Pin stake pinning ship
  const pinPull = detectExternalPull({
    simTime: 10,
    massSeedStakes: { list: [{ targetId: 1, started: true, endAt: 15, x: -30, z: 0 }] },
  }, ship);
  assert.equal(pinPull.active, true);
  assert.equal(pinPull.source, 'pin');
  assert.ok(pinPull.pullX < -0.99);
});

test('CX-086: presentation-only hull banking rolls player & enemy hulls into turns up to 25° without touching sim entity.bank', () => {
  assert.equal(MAX_HULL_BANK_DEG, 25);
  assert.ok(Math.abs(MAX_HULL_BANK_RAD - (25 * Math.PI) / 180) < 1e-9);

  const bus = createBus();
  const micro = createShipMicroMotionTracker();
  micro.bindEvents(bus);

  const hull = new THREE.Group();
  const mesh = new THREE.Group();
  mesh.userData.hull = hull;
  mesh.add(hull);

  // Enemy Lancer making a hard starboard turn at low speed with sim entity.bank = 0
  const lancer = {
    id: 42,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 10, z: 0 },
    rot: 0,
    angVel: 2.6,
    bank: 0,
    pitch: 0,
    radius: 12,
    data: { defId: 'ship_wasp', enemyId: 'lancer_sniper' },
    _flightFrame: {
      actuators: { main: 0, reverse: 18, lateral: 4, yaw: 14 },
    },
  };

  for (let i = 0; i < 45; i++) {
    lancer.rot += lancer.angVel * (1 / 60);
    hull.rotation.x = lancer.bank;
    micro.updateCraftMicroMotion(lancer, mesh, i / 60, 1 / 60, { reducedMotion: false });
  }

  assert.equal(lancer.bank, 0, 'sim entity.bank must never be mutated by presentation banking');
  assert.ok(hull.rotation.x > 0.25, `expected crisp starboard bank (>14°), got ${(hull.rotation.x * 180 / Math.PI).toFixed(1)}°`);
  assert.ok(hull.rotation.x <= MAX_HULL_BANK_RAD + 0.03, `bank exceeded 25° ceiling: ${(hull.rotation.x * 180 / Math.PI).toFixed(1)}°`);

  // Twin-stick / mouse-aim hull where entity.angVel stays finite 0 while entity.rot rotates
  const swarmHull = new THREE.Group();
  const swarmMesh = new THREE.Group();
  swarmMesh.userData.hull = swarmHull;
  swarmMesh.add(swarmHull);
  const swarmShip = {
    id: 43,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 80, z: 0 },
    rot: 0,
    angVel: 0, // finite 0 — must fall back to observed rot delta
    bank: 0,
    pitch: 0,
    radius: 14,
    data: { defId: 'ship_wasp' },
  };
  for (let i = 0; i < 40; i++) {
    swarmShip.rot += 2.4 * (1 / 60);
    swarmHull.rotation.x = 0;
    micro.updateCraftMicroMotion(swarmShip, swarmMesh, i / 60, 1 / 60, { reducedMotion: false });
  }
  assert.equal(swarmShip.bank, 0, 'twin-stick sim entity.bank must remain 0');
  assert.ok(
    swarmHull.rotation.x > 0.25 && swarmHull.rotation.x <= MAX_HULL_BANK_RAD + 0.03,
    `twin-stick turn with angVel=0 must still bank crisply (<=25°), got ${(swarmHull.rotation.x * 180 / Math.PI).toFixed(1)}°`,
  );

  // Verify pure banking helper clamps strictly at ±25° even at extreme yaw rates
  const extreme = targetHullBankRad({ yawRate: 15, yawCommand: 1, lateralCommand: 1, bankAuthority: 1 });
  assert.ok(extreme > 0.40 && extreme <= MAX_HULL_BANK_RAD, `extreme bank ${extreme} must stay <= 25°`);
  assert.ok(hullBankAuthorityFor({ data: { defId: 'ship_atlas' } }) < hullBankAuthorityFor({ data: { defId: 'ship_wasp' } }));

  // Leveling out returns cleanly to 0
  let cur = extreme;
  for (let i = 0; i < 60; i++) cur = integrateHullBank(cur, 0, 1 / 60);
  assert.ok(Math.abs(cur) < 0.01, `bank should level out cleanly, got ${cur}`);
});

test('CX-086: boost jet stays compact while the player tracer records several hull lengths', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);

  const player = { id: 'player-kestrel', radius: 14, data: { defId: 'ship_kestrel' } };
  const hullLen = resolveShipHullLengthWU(player);
  const maxAllowed = maxBoostTrailLengthWU(player);
  assert.ok(Math.abs(maxAllowed - hullLen * MAX_BOOST_TRAIL_HULL_MULT) < 1e-6);

  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  const boostDrive = { drive: 1.35, throttle: 1, boost: 1, speed: 240, paceStretch: 1.25 };
  for (let i = 0; i < 90; i++) {
    sockets[0].x += 4.0; // 240 WU/s boost speed -> 360 WU flown over 1.5 s
    stream.setCameraPosition(sockets[0].x + 10, 60, 20);
    stream.update(1 / 60, sockets, boostDrive, { reducedMotion: false }, player);
  }
  const info = stream.inspect();
  assert.ok(info.ribbon.jetLength > 10, `boost plume should be visible, got ${info.ribbon.jetLength}`);
  assert.ok(
    info.ribbon.jetLength <= maxAllowed + 1e-4,
    `boost live plume ${info.ribbon.jetLength.toFixed(2)} WU exceeded 1.5x hull (${maxAllowed.toFixed(2)} WU)`,
  );
  assert.ok(info.contrail.visibleSpanWU > 4 * hullLen, 'the tracer should outlast the compact jet');
  assert.ok(info.contrail.maxVisibleSpanWU <= 6 * hullLen + 1e-4);
  sockets[0].x += 4;
  stream.update(1 / 60, sockets, { ...boostDrive, trailScale: 2.5 }, {}, player);
  const rankedSpan = stream.inspect().contrail.maxVisibleSpanWU;
  assert.ok(rankedSpan > info.contrail.maxVisibleSpanWU && rankedSpan <= 7 * hullLen + 1e-4,
    'full Swarm rank adds at most one hull of tracer during boost');
  stream.dispose();
});

test('CX-086: enemy Lancer braking & turning fires bow retros + corner RCS through live VFX, and player plume lights Foundry deck', () => {
  const scene = new THREE.Scene();
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 60, z: 0 },
    rot: 0,
    radius: 14,
    maxSpeed: 160,
    flags: { boosting: true },
    data: { defId: 'ship_kestrel' },
    _flightFrame: { throttle: 1, maxSpeed: 160, actuators: { main: 40, reverse: 0, lateral: 0, yaw: 0, boosting: true } },
    presentation: {},
  };
  const lancer = {
    id: 2,
    type: 'ship',
    alive: true,
    pos: { x: 90, z: 30 },
    vel: { x: 40, z: 0 },
    rot: 0.2,
    radius: 12,
    maxSpeed: 150,
    flags: { boosting: false },
    data: { defId: 'ship_wasp', enemyId: 'lancer_sniper' },
    _flightFrame: {
      throttle: 0,
      maxSpeed: 150,
      actuators: { main: 0, reverse: 22, lateral: 0, yaw: 12 },
    },
    mesh: new THREE.Group(),
  };
  lancer.mesh.visible = true;
  scene.add(lancer.mesh);

  const entities = new Map([[1, player], [2, lancer]]);
  const state = {
    playerId: 1,
    mode: 'flight',
    run: { arenaId: FOUNDRY_ARENA_ID }, // Swarm Foundry deck at FOUNDRY_FLOOR_TOP_Y = -24
    player: { cruise: { phase: 'idle' } },
    entities,
    entityList: [player, lancer],
    input: { moveZ: 1, turnIntent: 0 },
    settings: {
      video: { particleQuality: 'high', engineTrails: true, energyMaterials: false, motionReduce: false, bloom: false },
      accessibility: { flashReduce: false },
    },
    camera: { zoom: 180 },
    render: { scene },
    combat: { attachments: { byId: {} } },
  };

  const bus = createBus();
  const system = Object.create(vfx);
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  system.init({ state, bus, helpers: {} });
  system._initEnergy();

  for (let i = 0; i < 40; i++) {
    system._updateEnergyPlume(1 / 60);
  }

  // 1. Enemy Lancer admitted to fleet ALSO receives bow retro swept-ribbon jets + corner RCS impulses!
  assert.ok(system._overflowJets, 'enemy braking initializes overflow ribbon retro pool');
  const lancerRetros = system._overflowJets.driveSlots.filter(
    (s) => s.entityId === lancer.id && s.hold > 0
      && (s.role === OVERFLOW_ROLE_REVERSE_LEFT || s.role === OVERFLOW_ROLE_REVERSE_RIGHT),
  );
  assert.equal(lancerRetros.length, 2, 'braking Lancer should light both bow retro jets');

  const lancerProfile = system._engineProfileIdFor(lancer);
  const lancerRcs = system._energy.fleet.familyRcs(lancerProfile);
  assert.ok(lancerRcs && lancerRcs.pool.activeImpulseCount > 0, 'turning Lancer should fire corner RCS impulses');

  // 2. Player plume light reaches down to the Swarm Foundry deck (y = -24)
  const playerLight = system.effectSources().find((slot) => slot.effectRole === 'player-plume');
  assert.ok(playerLight && playerLight.registered, 'boosting player should own a live plume light');
  const clearance = playerLight.position.y - FOUNDRY_FLOOR_TOP_Y;
  assert.ok(
    playerLight.range > clearance,
    `plume light range ${playerLight.range.toFixed(1)} WU must reach Foundry deck (clearance ${clearance.toFixed(1)} WU)`,
  );

  // 3. Cutting player drive to zero extinguishes the thruster light (no light without force)
  player.flags.boosting = false;
  player.vel.x = 0;
  player._flightFrame.throttle = 0;
  player._flightFrame.actuators = { main: 0, reverse: 0, lateral: 0, yaw: 0 };
  state.input.moveZ = 0;
  for (let i = 0; i < 60; i++) { system._updateEnergyPlume(1 / 60); system._decayEventLights(1 / 60); }
  const deadLight = system.effectSources().find((slot) => slot.effectRole === 'player-plume');
  assert.equal(deadLight, undefined, 'cold engine must release thruster light');

  system._disposeEnergy();
});
