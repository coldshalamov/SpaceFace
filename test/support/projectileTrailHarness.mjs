// Projectile-trail self-check harness, moved out of src/render/vfx.js (FND-FX-1).
// Test and gate scripts import vfx through here and call the evidence entry points
// explicitly; importing vfx.js no longer reads process.argv or runs a self-check.
import * as THREE from 'three';
import { vfx } from '../../src/render/vfx.js';
import { assertProjectileTrailProfileContracts } from '../../src/render/vfxProfiles.js';
import { BOLT_VARIANT, FLIGHT_MODE, resolveWeaponRecipe } from '../../src/render/weapons/index.js';
import { tableVfxDrawWuFromState } from '../../src/render/tabletopPolicy.js';
import { PROJECTILE_DRAW_PAD_WU } from '../../src/combat/projectileFlight.js';

function _makeProjectileTrailSelfCheckHarness(projectiles, video = {}) {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const entities = new Map([[player.id, player]]);
  const entityList = [player, ...projectiles];
  for (const p of projectiles) entities.set(p.id, p);
  const state = {
    playerId: player.id,
    entities,
    entityList,
    settings: {
      video: {
        particleQuality: 'high',
        motionReduce: false,
        engineTrails: false,
        bloom: true,
        ...video,
      },
    },
    render: { scene },
    content: {},
  };
  const system = Object.create(vfx);
  // The minimal bus the presentation lane really touches: subscriptions for init and
  // emit for prompt-deck adapters (SWITCHBACK interactions fail fast without an
  // emitting bus), so a full update pass runs headless without owning the UI deck.
  system.init({ state, bus: { on() {}, emit() {} }, helpers: {} });
  return system;
}

function _selfCheckProjectile(id, weaponId, extraData = {}, position = null) {
  const spawn = position || { x: 100 + id * 20, z: 50 };
  return {
    id,
    type: 'projectile',
    alive: true,
    pos: { x: spawn.x, z: spawn.z },
    vel: { x: 280, z: 40 },
    rot: 0,
    radius: 1.2,
    data: { weaponId, kind: 'bullet', ...extraData },
  };
}

export function runProjectileTrailEmissionSelfCheck() {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const projectiles = [
    _selfCheckProjectile(10, 'wpn_autocannon_m', { damageType: 'kinetic' }),
    _selfCheckProjectile(11, 'wpn_missile_rack_m', { kind: 'missile', damageType: 'explosive' }),
    _selfCheckProjectile(12, 'wpn_plasma_cannon_m', { damageType: 'thermal' }),
    _selfCheckProjectile(13, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
    _selfCheckProjectile(14, 'wpn_pulse_laser_m', { damageType: 'energy' }, { x: 320, z: 50 }),
  ];
  const system = _makeProjectileTrailSelfCheckHarness(projectiles);
  system._markProjectileCacheDirty();
  for (let f = 0; f < 8; f++) system.update(1 / 60);

  const pt = system.inspect().projectileTrails;
  const presenter = system._weaponPresenter;
  if (!presenter) fail('weapon presenter must own energy-card and ribbon flight');
  if (pt.candidates < 5) fail(`expected 5 projectile candidates, got ${pt.candidates}`);
  if (pt.byClass.kinetic && pt.byClass.kinetic.particles > 0) {
    fail('kinetic class must not emit a glowing particle body');
  }
  if (pt.byClass.plasma && pt.byClass.plasma.particles > 0) {
    fail('plasma class must not emit detached heat particles');
  }
  if (pt.byClass.pulse && pt.byClass.pulse.particles > 0) {
    fail('pulse class must not emit heat particles');
  }
  const ribbons = presenter.ribbons && presenter.ribbons.byEntity;
  const bolts = presenter.bolts;
  if (!bolts || bolts.live < 4) {
    fail(`energy families must write stretched cards, got ${bolts && bolts.live} live bolts`);
  }
  for (const id of [10, 12, 13, 14]) {
    if (!ribbons || !ribbons.has(id)) fail(`projectile ${id} must keep a ribbon wake, not TRAIL_STREAK beads`);
  }
  if (!ribbons || !ribbons.has(11)) fail('missile exhaust must be a ribbon wake on the mesh body');
  const missileRecipe = resolveWeaponRecipe('wpn_missile_rack_m', { kind: 'missile' });
  if (missileRecipe.flight.mode !== FLIGHT_MODE.MESH) {
    fail('missile must keep its mesh body rather than an energy card');
  }
  if (bolts.byEntity && bolts.byEntity.has(11)) {
    const boltIdx = bolts.byEntity.get(11);
    const variant = bolts.size.getW(boltIdx);
    if (variant !== BOLT_VARIANT.MOTOR && variant !== BOLT_VARIANT.HEAVY_MOTOR) {
      fail('missile must keep its mesh body rather than an energy card');
    }
  }

  const offTableId = 15;
  const offTableX = tableVfxDrawWuFromState({}) + PROJECTILE_DRAW_PAD_WU + 24;
  const offTableSystem = _makeProjectileTrailSelfCheckHarness([
    _selfCheckProjectile(offTableId, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: offTableX, z: 0 }),
  ]);
  offTableSystem._markProjectileCacheDirty();
  for (let f = 0; f < 3; f++) offTableSystem.update(1 / 60);
  const offTableRibbons = offTableSystem._weaponPresenter
    && offTableSystem._weaponPresenter.ribbons
    && offTableSystem._weaponPresenter.ribbons.byEntity;
  if (offTableRibbons && offTableRibbons.has(offTableId)) {
    fail('off-table ribbon wake must be culled by the live tabletop envelope');
  }

  const railSystem = _makeProjectileTrailSelfCheckHarness([
    // On-table only: off-table non-priority bolts are culled by the live envelope.
    _selfCheckProjectile(20, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
  ]);
  railSystem._markProjectileCacheDirty();
  for (let f = 0; f < 3; f++) railSystem.update(1 / 60);
  const railBolts = railSystem._weaponPresenter && railSystem._weaponPresenter.bolts;
  let railScale = null;
  if (!railBolts || railBolts.live < 1) fail('rail energy card should be live');
  else {
    const width = railBolts.size.getY(0);
    // e971458f22e split the needle from the frame sweep (pos - prev). Check the
    // capped head itself so neither a long sweep nor the pixel floor can mask a stub.
    const length = Math.min(railBolts.size.getX(0), railBolts.limits.getY(0));
    railScale = { x: width, z: length };
    if (width >= 1.2) fail(`rail needle width must stay thin, got ${width}`);
    if (!(length >= 24)) fail(`rail needle must reach at least 24 WU (e971458f22e), got ${length}`);
  }

  if (errors.length) throw new Error(`projectile trail emission self-check failed:\n${errors.join('\n')}`);
  return {
    ok: true,
    projectileTrails: pt,
    rail: railScale
      ? { width: railScale.x, length: railScale.z, mode: 'energy-card' }
      : null,
    subsystem: system.inspect().subsystems.lastFrame.projectileTrails,
  };
}

export function assertProjectileTrailSleepContracts() {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const idle = _makeProjectileTrailSelfCheckHarness([]);
  idle.update(1 / 60);
  const idleFrame = idle.inspect().subsystems.lastFrame;
  if (idleFrame.projectileTrails !== 0) {
    fail(`idle harness should sleep projectile trails, got ${idleFrame.projectileTrails}`);
  }

  const wake = _makeProjectileTrailSelfCheckHarness([
    // On-table only: this contract checks wake→dash wiring, not envelope reach. Off-table
    // non-priority bolts are culled by the live tabletop envelope (contracted below the
    // emission self-check with the off-table harness).
    _selfCheckProjectile(42, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
  ]);
  wake._markProjectileCacheDirty();
  for (let i = 0; i < 4; i++) wake.update(1 / 60);
  const wakeFrame = wake.inspect().subsystems.lastFrame;
  if (wakeFrame.projectileTrails !== 1) {
    fail(`alive projectile should wake projectile trail subsystem, got ${wakeFrame.projectileTrails}`);
  }
  const wakePresenter = wake._weaponPresenter;
  if (!wakePresenter || wakePresenter.bolts.live <= 0) {
    fail('woken rail projectile should write an energy-card dash');
  }

  if (errors.length) throw new Error(`projectile trail sleep contracts failed:\n${errors.join('\n')}`);
  return {
    ok: true,
    idle: { projectileTrails: idleFrame.projectileTrails },
    wakeup: { projectileTrails: wakeFrame.projectileTrails, bolts: wakePresenter && wakePresenter.bolts.live },
  };
}

function _assertProjectileTrailWiringGuards() {
  if (typeof vfx._emitProjectileTrails !== 'function') {
    throw new Error('vfx must emit projectile trails from _emitProjectileTrails()');
  }
  if (typeof vfx._projectileTrailsRelevant === 'function') {
    throw new Error('projectile trails must read the presenter projectile sample, not the legacy candidate latch');
  }
  if (typeof vfx._ensurePresentedSockets !== 'function') {
    throw new Error('vfx must build the presented socket table for trails/plume');
  }
  console.log('ok    projectile trail wiring guards');
}

export function runProjectileTrailGateEvidenceSync() {
  const profiles = assertProjectileTrailProfileContracts();
  console.log('PASS profile contracts', JSON.stringify(profiles));

  const sleep = assertProjectileTrailSleepContracts();
  console.log('ok    projectile trail sleep', JSON.stringify(sleep.idle));
  console.log('ok    projectile trail wakeup', JSON.stringify(sleep.wakeup));

  const emission = runProjectileTrailEmissionSelfCheck();
  console.log('PASS emission self-check', JSON.stringify(emission));

  _assertProjectileTrailWiringGuards();
  return { ok: true, profiles, sleep, emission };
}

export async function runProjectileTrailGoalEvidence() {
  return runProjectileTrailGateEvidenceSync();
}
