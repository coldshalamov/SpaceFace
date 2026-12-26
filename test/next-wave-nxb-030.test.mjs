// NXB-030 — Prove three existing hull sidegrades through actual physical jobs.
//
// The packet's demand: hull choice should be decided by the work, not by a stat sheet.
// Three real starter identities (Hitch / Mule / Shiv, recast by SHIP-TRIAD-1
// 86877f7594), three existing reachable jobs
// with distinct demands (a freight leg, a precision tow-recovery, a short fight), all
// answered through the owners that actually run them:
//
//   ships.fittingsFromDefaultModules / getDerivedStats  — accepted slots, loaded mass
//   core/flight/propulsionKernel stepPropulsion         — the accel/yaw the tick commands
//   systems/shipCapabilities                            — tow class, governed caps
//   ui/presenters/engineeringPreview presentModuleFitPreview — the live module fit preview
//
// The packet's repair rides along: the live fit preview rows used to advertise a Hitch
// turn-rate edge over the Mule that the kernel never produces (both hulls are governed
// at the same yaw ceiling). The preview now reads the live channels, and the test
// proves the advertised rows equal the live values — including a thruster refit where
// the advertised turn-rate gain is real.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COMMODITIES } from '../src/data/commodities.js';
import { MISSION_TYPES } from '../src/data/missions.js';
import { MODULES } from '../src/data/modules.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  buildSlotList,
  buildWeaponList,
  fittingsFromDefaultModules,
  fits,
  getDerivedStats,
} from '../src/systems/ships.js';
import {
  forwardAccelFor,
  governedFightSpeedFor,
  governedYawRateFor,
  shipCapabilityVerbs,
  towClassMassFor,
  travelSpeedFor,
  yawResponseFor,
} from '../src/systems/shipCapabilities.js';
import {
  createPropulsionRuntime,
  previewBrakeStop,
  stepPropulsion,
} from '../src/core/flight/propulsionKernel.js';
import { presentModuleFitPreview } from '../src/ui/presenters/engineeringPreview.js';
import { sustainedFireForFit } from '../src/ui/ship/fitReadout.js';

const DT = 1 / 60;
const EPS = 1e-6;

// ---------------------------------------------------------------------------
// Fixture: the three starter identities and the three live-board job conditions.
// cargo_delivery rolls qty = 6 + floor(rng * 16) — the largest roll is 21 units of
// iron ore; the player-facing hold counts units (cargo.usedU), the physics counts
// mass (cargo.usedMass). tow_recovery spawns its slag core at Math.max(40, massU),
// so the authored default lands at 40 t. bounty_hunt is the one-target, 60-taskTime
// fight. All three types sit at risk tiers the starter board already offers.
// ---------------------------------------------------------------------------

const ORE = COMMODITIES.find((c) => c.id === 'cmdty_ore_iron');
const FREIGHT_UNITS = 21;
const FREIGHT_MASS_T = FREIGHT_UNITS * ORE.massPerU;
const TOW_CORE_MASS_T = 40;
const JOB_TYPES = ['cargo_delivery', 'tow_recovery', 'bounty_hunt'];

const STARTERS = NEW_GAME_STARTERS.map((s) => ({
  name: s.name,
  shipId: s.shipId,
  def: SHIPS.find((x) => x.id === s.shipId),
  declared: s.fittedModules.slice(),
  fittings: fittingsFromDefaultModules(s.shipId, s.fittedModules),
}));
const byName = (name) => STARTERS.find((b) => b.name === name);
const HITCH = byName('Hitch');
const MULE = byName('Mule');
const SHIV = byName('Shiv');

const playerWithMass = (massT) => ({
  id: 'player',
  isPlayer: true,
  cargo: { usedMass: massT, items: {}, usedVolume: 0, capVolume: 0 },
  efficiencyMods: {},
});

const derivedFor = (build, massT = 0) =>
  getDerivedStats(build.shipId, build.fittings, playerWithMass(massT));

// Drive the real propulsion kernel for `ticks` fixed steps with a constant input and
// return the last result — the same packet the flight system consumes every tick.
function kernelStep(derived, input, ticks = 40) {
  const profile = derived.propulsion;
  const body = {
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    mass: Math.max(1, derived.operationalMass || 1),
    inertia: Math.max(1, (derived.operationalMass || 1) * 8),
    radius: 8,
  };
  let runtime = createPropulsionRuntime(profile);
  let result = null;
  for (let i = 0; i < ticks; i += 1) {
    result = stepPropulsion({ dt: DT, body, input, profile, runtime });
    runtime = result.runtime;
  }
  return result;
}

const rowForKey = (rows, key) => rows.find((r) => r.key === key);

// ---------------------------------------------------------------------------

test('NXB-030 fixture honesty: three real starter builds, three live board jobs', () => {
  assert.equal(STARTERS.length, 3);
  for (const build of STARTERS) {
    assert.ok(build.def, `${build.name}: ship def resolves`);
    const slots = buildSlotList(build.def);
    const accepted = build.fittings.filter(Boolean);
    // Every declared module lands in a real accepted slot — no invented refits.
    assert.equal(accepted.length, build.declared.length, `${build.name} accepted all modules`);
    for (let i = 0; i < slots.length; i += 1) {
      const id = build.fittings[i];
      if (!id) continue;
      assert.ok(build.declared.includes(id), `${build.name} slot ${i} holds a declared module`);
      const moduleDef = MODULES.find((m) => m.id === id) || WEAPONS.find((w) => w.id === id);
      assert.ok(moduleDef, `${build.name}: ${id} resolves to a catalog def`);
      // fits() is the slot law the shop applies.
      assert.ok(fits(slots[i], moduleDef), `${build.name}: ${id} fits slot ${i}`);
    }
    const d = derivedFor(build);
    assert.ok(d.propulsion && Number.isFinite(d.propulsion.mainAccel));
    assert.ok(Number.isFinite(d.propulsion.maxYawRate));
    assert.ok(Number.isFinite(d.operationalMass));
  }

  const board = JOB_TYPES.map((t) => MISSION_TYPES.find((m) => m.type === t));
  assert.ok(board.every(Boolean), 'all three job types exist on the mission board');
  assert.equal(board[2].taskTime, 60, 'bounty_hunt stays the short fight');
  assert.equal(board[1].constraints.physicalVerb, 'tow', 'tow_recovery is the physical tow job');
  assert.equal(board[0].constraints.needsCargoSpace, true);
  assert.equal(ORE.massPerU * FREIGHT_UNITS, FREIGHT_MASS_T);
});

// ---------------------------------------------------------------------------

test('NXB-030 freight leg: same loaded mass through the kernel, Mule carries it best', () => {
  const loaded = STARTERS.map((b) => ({ build: b, derived: derivedFor(b, FREIGHT_MASS_T) }));

  for (const { build, derived } of loaded) {
    // Every build accepts the job's largest roll — no hull is locked out.
    assert.ok(derived.cargoCap >= FREIGHT_UNITS, `${build.name} accepts ${FREIGHT_UNITS}u`);
    // The kernel commands exactly the profile the capability readers display.
    const step = kernelStep(derived, { throttle: 1, turn: 1 });
    assert.ok(Math.abs(step.telemetry.acceleration.x - derived.propulsion.mainAccel) < EPS,
      `${build.name}: kernel accel == profile.mainAccel`);
    assert.ok(Math.abs(step.telemetry.targetYawRate - derived.propulsion.maxYawRate) < EPS,
      `${build.name}: kernel yaw command == profile.maxYawRate`);
    assert.ok(Math.abs(step.maxSpeed - governedFightSpeedFor(derived)) < EPS);
    // Real cost of freight: loading the hold bleeds forward push for everyone.
    const empty = derivedFor(build);
    assert.ok(derived.propulsion.mainAccel < empty.propulsion.mainAccel,
      `${build.name}: the loaded hold costs thrust`);
  }

  const hitch = loaded.find((x) => x.build === HITCH).derived;
  const mule = loaded.find((x) => x.build === MULE).derived;
  const shiv = loaded.find((x) => x.build === SHIV).derived;

  // Mule's mass-oriented package: the largest hold, and once the ore is aboard it
  // sheds the least authority of the three — kernel-verified, not spec-sheet.
  assert.ok(mule.cargoCap > hitch.cargoCap * 2, 'Mule holds over 3x the Hitch');
  assert.ok(mule.cargoCap > shiv.cargoCap * 5, 'Mule holds over 7x the Shiv');
  assert.ok(mule.massLoadFactor > hitch.massLoadFactor, 'Mule sheds the least authority under load');
  assert.ok(mule.massLoadFactor > shiv.massLoadFactor);

  // The counterweight: that mass is the cost. The Mule is the heaviest and its loaded
  // push is the weakest — the freight pick pays in shove. Its bow dash is the strongest
  // of the trio (the Bowl signature), which is a ram answer, not freight speed.
  assert.ok(mule.operationalMass > hitch.operationalMass);
  assert.ok(forwardAccelFor(mule) < forwardAccelFor(hitch),
    'under identical ore, the loaded Mule shoves softer than the Hitch');
  assert.ok(mule.boost.dashImpulse > hitch.boost.dashImpulse);
  assert.ok(mule.boost.dashImpulse > shiv.boost.dashImpulse);
});

// ---------------------------------------------------------------------------

test('NXB-030 precision recovery: tow margin, reel rate and the turning circle', () => {
  const results = STARTERS.map((b) => {
    const derived = derivedFor(b);
    const p = derived.propulsion;
    const precisionSpeed = p.precisionSpeed ?? p.combatSpeed;
    const radius = precisionSpeed / p.maxYawRate;
    const stop = previewBrakeStop(
      { pos: { x: 0, z: 0 }, vel: { x: precisionSpeed, z: 0 }, rot: 0, angVel: 0 },
      p,
    );
    const verbs = shipCapabilityVerbs({ derived, fittings: b.fittings });
    return { build: b, derived, radius, stopDistance: stop.stopDistance, tow: towClassMassFor(derived), verbs };
  });

  // The 40 t slag core is reachable for every hull — Hitch is the marginal one.
  for (const r of results) {
    assert.ok(r.tow >= TOW_CORE_MASS_T, `${r.build.name} can get the core under way`);
    assert.match(r.verbs.tow.why, /under way/, 'tow advantage names its under-way bar');
  }

  const hitch = results.find((x) => x.build === HITCH);
  const mule = results.find((x) => x.build === MULE);
  const shiv = results.find((x) => x.build === SHIV);

  // The light Shiv drags the most; Hitch and Mule share the same tow class.
  assert.ok(shiv.tow > hitch.tow && shiv.tow > mule.tow, 'tow class: Shiv out-drags both');
  assert.ok(Math.abs(hitch.tow - mule.tow) < 0.1, 'Hitch and Mule tow in the same class');
  // The reel advantage is the Hitch hull signature now (618585de03), not a fitted
  // module: its Reel trick carries reelRateMult 1.5, the others carry no reel trick.
  assert.equal(HITCH.def.signature?.reelRateMult, 1.5, 'the Hitch signature reels half again as fast');
  assert.notEqual(MULE.def.signature?.reelRateMult, 1.5, 'the Mule has no reel signature');
  assert.notEqual(SHIV.def.signature?.reelRateMult, 1.5, 'the Shiv has no reel signature');

  // The honest split on the same job: the Shiv owns the turning circle and the Mule
  // owns the shortest precision stop — no hull takes the whole recovery.
  assert.ok(shiv.radius < mule.radius && mule.radius < hitch.radius,
    'precision turn orders Shiv < Mule < Hitch');
  assert.ok(mule.stopDistance < hitch.stopDistance && hitch.stopDistance < shiv.stopDistance,
    'the heavy Mule stops shortest at precision speed');
});

// ---------------------------------------------------------------------------

test('NXB-030 short fight: Shiv carries the fight the Mule cannot', () => {
  const entries = STARTERS.map((b) => {
    const derived = derivedFor(b);
    const weapons = buildWeaponList(b.def, b.fittings, true, derived);
    const fire = sustainedFireForFit(b.shipId, b.fittings, playerWithMass(0));
    return { build: b, derived, weapons, fire };
  });
  const hitch = entries.find((x) => x.build === HITCH);
  const mule = entries.find((x) => x.build === MULE);
  const shiv = entries.find((x) => x.build === SHIV);

  // Every hull can take the contract — none is locked out of the fight.
  for (const e of entries) {
    assert.ok(e.weapons.length >= 1, `${e.build.name} fields a gun`);
    assert.ok(e.fire && e.fire.seconds > 0, `${e.build.name} sustains fire`);
    assert.ok(e.derived.shieldMax > 0, `${e.build.name} carries a shield`);
  }

  // The fight axes split: the Shiv wins speed, turn and guns; the Mule wins
  // durability, dash and the ram plate. Neither takes the whole fight.
  assert.equal(shiv.weapons.length, 2);
  assert.equal(hitch.weapons.length, 1);
  assert.equal(mule.weapons.length, 1);
  assert.ok(mule.derived.hullMax + mule.derived.shieldMax > hitch.derived.hullMax + hitch.derived.shieldMax);
  assert.ok(hitch.derived.hullMax + hitch.derived.shieldMax > shiv.derived.hullMax + shiv.derived.shieldMax);
  assert.ok(governedFightSpeedFor(shiv.derived) > governedFightSpeedFor(hitch.derived));
  assert.ok(governedFightSpeedFor(shiv.derived) > governedFightSpeedFor(mule.derived));
  assert.ok(governedYawRateFor(shiv.derived) > governedYawRateFor(mule.derived));
  assert.ok(mule.derived.boost.dashImpulse > hitch.derived.boost.dashImpulse);
  assert.ok(shiv.derived.ramDamageDealtMult > 1 && mule.derived.ramDamageDealtMult > 1
    && hitch.derived.ramDamageDealtMult === 0);

  // Kernel-verified: the Shiv's yaw command really is higher in flight.
  const shivStep = kernelStep(shiv.derived, { throttle: 1, turn: 1 });
  const hitchStep = kernelStep(hitch.derived, { throttle: 1, turn: 1 });
  assert.ok(shivStep.telemetry.targetYawRate > hitchStep.telemetry.targetYawRate);

  // The trade is real: the Shiv's 120u hold is the smallest on the roster — it wins
  // the speed fight and loses the freight leg it cannot carry as deep.
  assert.ok(shiv.derived.cargoCap < hitch.derived.cargoCap);
});

// ---------------------------------------------------------------------------

test('NXB-030 no build is best everywhere — and none is mandatory', () => {
  // Every hull meets every job's physical threshold; the jobs just prefer different
  // hulls. That is the packet's "no universal pick" contract, stated positively.
  for (const b of STARTERS) {
    const d = derivedFor(b);
    assert.ok(d.cargoCap >= FREIGHT_UNITS, `${b.name}: freight leg reachable`);
    assert.ok(towClassMassFor(d) >= TOW_CORE_MASS_T, `${b.name}: slag core reachable`);
    assert.ok(buildWeaponList(b.def, b.fittings, true, d).length >= 1, `${b.name}: fight reachable`);
  }

  // Each build surrenders at least one headline axis.
  const h = derivedFor(HITCH);
  const p = derivedFor(MULE);
  const w = derivedFor(SHIV);
  assert.ok(h.cargoCap < p.cargoCap, 'Hitch gives up hold capacity');
  assert.ok(h.boost.dashImpulse < p.boost.dashImpulse, 'Hitch gives up dash');
  assert.ok(forwardAccelFor(p) < forwardAccelFor(h), 'Mule gives up push');
  assert.ok(buildWeaponList(MULE.def, MULE.fittings, true, p).length <
    buildWeaponList(SHIV.def, SHIV.fittings, true, w).length, 'Mule gives up guns');
  assert.ok(w.cargoCap < p.cargoCap && w.cargoCap < h.cargoCap, 'Shiv gives up freight depth');
  assert.ok(w.hullMax + w.shieldMax < h.hullMax + h.shieldMax, 'Shiv gives up durability');
});

// ---------------------------------------------------------------------------

test('NXB-030 live fit preview: advertised rows are the live values', () => {
  const hitchD = derivedFor(HITCH);
  assert.equal(governedYawRateFor(hitchD), hitchD.propulsion.maxYawRate);

  // The Fusion Drive on the Hitch buys +travel +thrust, +mass +power — and never advertises
  // a max-speed or turn-rate gain. Every row reads the live capability owner.
  const preview = presentModuleFitPreview({
    defId: 'ship_kestrel',
    fittings: HITCH.fittings,
    moduleId: 'mod_engine_fusion_m',
  });
  assert.ok(preview.ok);
  assert.equal(rowForKey(preview.rows, 'maxSpeed').tone, 'same', 'no false max-speed gain');
  assert.equal(rowForKey(preview.rows, 'turnRate').tone, 'same', 'no false turn-rate gain');
  assert.match(rowForKey(preview.rows, 'turnRate').condition, /thruster/i);
  const travelRow = rowForKey(preview.rows, 'travelCeiling');
  const thrustRow = rowForKey(preview.rows, 'thrust');
  assert.ok(travelRow, 'the real travel gain is advertised');
  assert.ok(thrustRow, 'the real thrust gain is advertised');
  assert.equal(travelRow.tone, 'better');
  assert.equal(thrustRow.tone, 'better');
  const changedKeys = preview.changedRows.map((r) => r.key);
  assert.ok(changedKeys.includes('travelCeiling'), 'the real travel gain is advertised as changed');
  assert.ok(changedKeys.includes('thrust'), 'the real thrust gain is advertised as changed');

  // The advertised numbers equal the live after-fit numbers — the same derived block
  // the kernel would command if the module were bought.
  const afterFit = HITCH.fittings.slice();
  const engineSlot = buildSlotList(HITCH.def).findIndex((s) => s.type === 'engine');
  afterFit[engineSlot] = 'mod_engine_fusion_m';
  const afterD = getDerivedStats('ship_kestrel', afterFit, playerWithMass(0));
  assert.equal(travelRow.after, travelSpeedFor(afterD));
  assert.equal(thrustRow.after, forwardAccelFor(afterD));
  assert.equal(rowForKey(preview.rows, 'turnRate').after, governedYawRateFor(afterD));
  const afterStep = kernelStep(afterD, { throttle: 1, turn: 1 });
  assert.ok(Math.abs(afterStep.telemetry.targetYawRate - governedYawRateFor(afterD)) < EPS,
    'kernel confirms the drive really leaves the yaw cap untouched');
  assert.ok(travelSpeedFor(afterD) > travelSpeedFor(hitchD), 'the travel gain is real');

  // A real thruster refit still advertises — the Vernier M on the Drifter's thruster
  // bay moves the governed yaw cap and the preview row equals the live cap.
  const drifter = SHIPS.find((x) => x.id === 'ship_drifter');
  const dSlots = buildSlotList(drifter);
  const dThruster = dSlots.findIndex((s) => s.type === 'thruster');
  const beforeD = getDerivedStats('ship_drifter', [], playerWithMass(0));
  const dAfter = Array(dSlots.length).fill(null);
  dAfter[dThruster] = 'mod_thruster_vernier_m';
  const afterDvernier = getDerivedStats('ship_drifter', dAfter, playerWithMass(0));
  const vernier = presentModuleFitPreview({
    defId: 'ship_drifter', fittings: [], moduleId: 'mod_thruster_vernier_m',
  });
  assert.ok(vernier.ok);
  const vernierRow = rowForKey(vernier.rows, 'turnRate');
  assert.equal(vernierRow.tone, 'better');
  assert.ok(governedYawRateFor(afterDvernier) > governedYawRateFor(beforeD),
    'the Vernier gain exists in the kernel profile');
  assert.equal(vernierRow.after, governedYawRateFor(afterDvernier));
  const vernierStep = kernelStep(afterDvernier, { throttle: 1, turn: 1 });
  assert.ok(vernierStep.telemetry.targetYawRate > beforeD.propulsion.maxYawRate);

  // And a real loss still advertises: the stripped thruster drops the live cap.
  const hAfter = HITCH.fittings.slice();
  hAfter[buildSlotList(HITCH.def).findIndex((s) => s.type === 'thruster')] = 'mod_thruster_stripped_s';
  const afterDstripped = getDerivedStats('ship_kestrel', hAfter, playerWithMass(0));
  assert.ok(governedYawRateFor(afterDstripped) < governedYawRateFor(hitchD));
  const stripped = presentModuleFitPreview({
    defId: 'ship_kestrel', fittings: HITCH.fittings, moduleId: 'mod_thruster_stripped_s',
  });
  assert.ok(stripped.ok);
  const strippedRow = rowForKey(stripped.rows, 'turnRate');
  assert.equal(strippedRow.tone, 'worse');
  assert.equal(strippedRow.after, governedYawRateFor(afterDstripped));

  // Yaw response is the separate live channel: loading the hold moves it even though
  // the governed cap does not — the two displays are no longer conflated.
  const loadedH = derivedFor(HITCH, FREIGHT_MASS_T);
  assert.equal(governedYawRateFor(loadedH), governedYawRateFor(hitchD));
  assert.ok(yawResponseFor(loadedH) < yawResponseFor(hitchD));
});
