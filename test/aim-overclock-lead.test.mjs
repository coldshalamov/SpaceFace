// Wave B follow-up: the two external lead consumers that lagged the Overclock spawn
// dividend — combat/aimPoint.js (HUD lead pip, via playerAimLeadSpeed) and
// combat/aimAssist.js (stick aim-assist) — must solve at the same effective speed
// weapons spawns at (mount.projSpeed x1.35 while player Overclock runs; Accelerator is
// already folded into mount.projSpeed by ships.js). NPC effective speed stays at base.
// Graph note: effectiveProjectileSpeed lives in combat/tetherFireControl.js (the shared
// fire-control home weapons and aimAssist already import) and is re-exported from
// systems/weapons.js, so no combat -> systems cycle is introduced.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyAimAssist, playerAimLeadSpeed, solveAimLeadPoint, solveMountLead,
} from '../src/combat/aimAssist.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import { effectiveProjectileSpeed as effectiveFromShared } from '../src/combat/tetherFireControl.js';
import { WEAPONS } from '../src/data/weapons.js';
import { modelTruthShotOrigin } from '../src/data/modelTruth.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { effectiveProjectileSpeed as effectiveFromWeapons, weapons } from '../src/systems/weapons.js';

const DEF = new Map(WEAPONS.map((w) => [w.id, w]));
const PULSE = DEF.get('wpn_pulse_laser_s'); // projSpeed 480

function pulseMount() {
  return { defId: 'wpn_pulse_laser_s', slotIndex: 0, projSpeed: PULSE.projSpeed, range: PULSE.range };
}

function harness(mount, { overclock = false, simTime = 10 } = {}) {
  const player = {
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16,
    data: { weapons: [mount] },
  };
  const target = {
    id: 10, type: 'ship', team: 1, alive: true,
    pos: { x: 160, z: 20 }, vel: { x: -10, z: 70 }, radius: 12, mass: 80,
    data: { ai: { archetype: 'pirate' }, combat: {} },
  };
  const npc = {
    id: 9, type: 'ship', team: 1, alive: true,
    pos: { x: -200, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16,
    data: { weapons: [pulseMount()] },
  };
  const list = [player, target, npc];
  const state = {
    mode: 'flight', simTime, tick: 7, playerId: 1,
    player: { targetId: 10, targetKind: 'hostile', pilot: { nodes: [] } },
    entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    input: { aimWorld: { x: 160, z: 20 }, aimAngle: Math.atan2(20, 160), aimIntentActive: true },
    combat: { beams: [] },
  };
  if (overclock) state.run = { telemetry: { overclockUntil: simTime + 3 }, pilot: { nodes: [] } };
  return { state, player, target, npc, mount };
}

function originOf(player, mount) {
  return (mount && modelTruthShotOrigin(player, mount)) || player.pos;
}

function aimPointAt(h, speed) {
  const sol = solveMountLead(originOf(h.player, h.mount), h.player.vel, h.target, speed, true);
  assert.ok(sol.valid && sol.aimPoint, 'solver must produce a point at the probe speed');
  return sol.aimPoint;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

function tetherSpeed(h) {
  const sys = Object.create(weapons);
  sys._byId = DEF;
  sys.state = h.state;
  return sys._playerProjectileSpeed(h.player);
}

test('overclock: aimPoint lead pip and stick aim-assist solve at the spawned speed (Pulse 480 -> 648), NPC at base', () => {
  assert.equal(effectiveFromWeapons, effectiveFromShared, 'weapons re-export is the shared helper (no cycle fork)');

  // No Overclock: authored speed, unchanged behaviour.
  const base = harness(pulseMount());
  assert.equal(playerAimLeadSpeed(base.state), 480);
  assert.equal(tetherSpeed(base), 480);
  const baseAim = resolveAimPoint(base.state);
  assert.equal(baseAim.lead, true);
  assert.ok(dist(baseAim, aimPointAt(base, 480)) < 1e-9, 'aimPoint leads at base speed with no overclock');
  const baseAssist = applyAimAssist({
    state: base.state, player: base.player, target: base.target, device: 'pad',
    aimWorld: { x: base.target.pos.x, z: base.target.pos.z },
  });
  const baseLead = solveAimLeadPoint(base.player, base.target, 480);
  assert.ok(Math.abs(baseAssist.leadX - baseLead.x) < 1e-9 && Math.abs(baseAssist.leadZ - baseLead.z) < 1e-9,
    'stick assist leads at base speed with no overclock');

  // Player Overclock active: both consumers must use 480 x 1.35 = 648, the spawn speed
  // test/wave-b-weapons-audit.test.mjs proves _spawnProjectile emits.
  const oc = harness(pulseMount(), { overclock: true });
  assert.equal(playerAimLeadSpeed(oc.state), 648);
  assert.equal(effectiveFromWeapons(oc.state, oc.player, oc.mount, PULSE), 648);
  assert.equal(tetherSpeed(oc), 648, 'weapons tether/spawn speed source agrees at 648');

  const ocAim = resolveAimPoint(oc.state);
  const want648 = aimPointAt(oc, 648);
  const at480 = aimPointAt(oc, 480);
  assert.ok(dist(want648, at480) > 1, 'probe discriminates: the 648 and 480 solutions genuinely differ');
  assert.ok(dist(ocAim, want648) < 1e-9, 'aimPoint lead pip solves at the overclocked spawn speed');

  const ocAssist = applyAimAssist({
    state: oc.state, player: oc.player, target: oc.target, device: 'pad',
    aimWorld: { x: oc.target.pos.x, z: oc.target.pos.z },
  });
  const wantLead648 = solveAimLeadPoint(oc.player, oc.target, 648);
  const atLead480 = solveAimLeadPoint(oc.player, oc.target, 480);
  assert.ok(dist(wantLead648, atLead480) > 1, 'assist probe discriminates between 648 and 480');
  assert.ok(Math.abs(ocAssist.leadX - wantLead648.x) < 1e-9 && Math.abs(ocAssist.leadZ - wantLead648.z) < 1e-9,
    'stick aim-assist solves at the overclocked spawn speed');

  // NPC control: the player's Overclock never speeds an NPC mount's effective speed.
  const npcMount = oc.npc.data.weapons[0];
  assert.equal(effectiveFromShared(oc.state, oc.npc, npcMount, PULSE), 480, 'NPC effective speed stays at base under player overclock');

  // Expired Overclock (simTime == until): back to base everywhere.
  const expired = harness(pulseMount(), { overclock: true, simTime: 13 });
  expired.state.run.telemetry.overclockUntil = 13;
  assert.equal(playerAimLeadSpeed(expired.state), 480, 'expired overclock returns to base speed');
});

test('combined accelerator + overclock: both consumers match mount.projSpeed x1.35 (spawn speed)', () => {
  // Live producer: ships.js stamps the fitted Accelerator x1.40 onto the mount.
  const fitted = makeShipEntitySpec('ship_ironback', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_autocannon_m', 'mod_thermal_sink_m']),
  });
  const accMount = fitted.data.weapons[0];
  assert.equal(accMount.defId, 'wpn_autocannon_m');
  assert.ok(Math.abs(accMount.projSpeed / DEF.get('wpn_autocannon_m').projSpeed - 1.4) < 1e-9,
    'accelerator mount carries x1.40 in projSpeed');
  const expected = accMount.projSpeed * 1.35;

  const oc = harness(accMount, { overclock: true });
  assert.equal(playerAimLeadSpeed(oc.state), expected);
  assert.equal(tetherSpeed(oc), expected, 'spawn-path speed source equals accelerator x overclock');

  const want = aimPointAt(oc, expected);
  const atMountOnly = aimPointAt(oc, accMount.projSpeed);
  assert.ok(dist(want, atMountOnly) > 1, 'probe discriminates overclock on top of accelerator');
  const aim = resolveAimPoint(oc.state);
  assert.ok(dist(aim, want) < 1e-9, 'aimPoint matches accelerator+overclock spawn speed');

  const assist = applyAimAssist({
    state: oc.state, player: oc.player, target: oc.target, device: 'touch',
    aimWorld: { x: oc.target.pos.x, z: oc.target.pos.z },
  });
  const wantLead = solveAimLeadPoint(oc.player, oc.target, expected);
  assert.ok(Math.abs(assist.leadX - wantLead.x) < 1e-9 && Math.abs(assist.leadZ - wantLead.z) < 1e-9,
    'stick aim-assist matches accelerator+overclock spawn speed');
});
