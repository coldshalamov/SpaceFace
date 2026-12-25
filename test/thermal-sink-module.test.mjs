// SUPERSEDES the thermal-sink cooling assertions: Wave B (fh2-refvid-01) replaced
// weaponHeatDissipPct with projectile speed — Thermal Sink S/M and the Cryo-Shroud Sink
// are now Accelerators granting weaponProjSpeedPct (ids unchanged for saves). Player
// guns carry no heat, so there is no cooling left to scale; the shots fly faster.
import assert from 'node:assert/strict';
import { MODULES } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import { getDerivedStats, makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';

// 1. Catalog registration
const acceleratorS = MODULES.find((m) => m.id === 'mod_thermal_sink_s');
assert.ok(acceleratorS, 'mod_thermal_sink_s must exist in MODULES');
assert.equal(acceleratorS.name, 'Accelerator S', 'the retired thermal sink sells as an Accelerator now');
assert.equal(acceleratorS.mods.weaponProjSpeedPct, 0.25, 'Accelerator S grants +25% projectile speed');
assert.equal(acceleratorS.mods.weaponHeatDissipPct, undefined, 'no heat-dissipation stat survives on the part');

const acceleratorM = MODULES.find((m) => m.id === 'mod_thermal_sink_m');
assert.ok(acceleratorM, 'mod_thermal_sink_m must exist in MODULES');
assert.equal(acceleratorM.mods.weaponProjSpeedPct, 0.40, 'Accelerator M grants +40% projectile speed');

const cryoAccelerator = MODULES.find((m) => m.id === 'unique_cryo_shroud_sink');
assert.ok(cryoAccelerator, 'unique_cryo_shroud_sink must exist in MODULES');
assert.equal(cryoAccelerator.mods.weaponProjSpeedPct, 0.65, 'Cryo Accelerator grants +65% projectile speed');
assert.equal(cryoAccelerator.mods.weaponDmgPct, 0.05, 'the Cryo Accelerator keeps its damage bonus');

// 2. Derived stats computation
const baseStats = getDerivedStats('ship_kestrel', []);
assert.equal(baseStats.weaponProjSpeedPct, 0, 'base ship has 0 projectile-speed bonus');
assert.equal(baseStats.weaponProjSpeedMult, 1, 'base ship has 1x projectile-speed mult');
assert.equal(baseStats.weaponHeatDissipPct, undefined, 'the retired stat no longer derives');

const fittedKestrel = fittingsFromDefaultModules('ship_kestrel', ['mod_thermal_sink_s']);
const fittedStats = getDerivedStats('ship_kestrel', fittedKestrel);
assert.equal(fittedStats.weaponProjSpeedPct, 0.25, 'fitted Accelerator S grants 0.25 weaponProjSpeedPct');
assert.equal(fittedStats.weaponProjSpeedMult, 1.25, 'fitted Accelerator S grants 1.25x weaponProjSpeedMult');

const fittedIronback = fittingsFromDefaultModules('ship_ironback', ['mod_thermal_sink_m']);
const fittedIronbackStats = getDerivedStats('ship_ironback', fittedIronback);
assert.equal(fittedIronbackStats.weaponProjSpeedPct, 0.40, 'fitted Accelerator M grants 0.40 weaponProjSpeedPct');
assert.equal(fittedIronbackStats.weaponProjSpeedMult, 1.40, 'fitted Accelerator M grants 1.40x weaponProjSpeedMult');

// 3. Runtime weapon instantiation: a PLAYER fit's accelerator scales the mount's own
// projectile speed (ships.js stamps it once, so lead solving and spawning agree).
const autocannonDef = WEAPONS.find((w) => w.id === 'wpn_autocannon_s');
assert.ok(autocannonDef, 'wpn_autocannon_s must exist in catalog');

const baseShip = makeShipEntitySpec('ship_ironback', { isPlayer: true, fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_autocannon_m']) });
const sinkShip = makeShipEntitySpec('ship_ironback', { isPlayer: true, fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_autocannon_m', 'mod_thermal_sink_m']) });

const baseWpn = baseShip.data.weapons[0];
const sinkWpn = sinkShip.data.weapons[0];

assert.ok(Math.abs((sinkWpn.projSpeed / baseWpn.projSpeed) - 1.40) < 1e-4, 'accelerator-fitted player weapon runtime has 1.40x projSpeed');
assert.equal(sinkWpn.heatDissip, baseWpn.heatDissip, 'heat dissipation is unscaled: player heat no longer exists to cool');

const beamFit = fittingsFromDefaultModules('ship_ironback', ['wpn_beam_laser_m', 'mod_thermal_sink_m']);
const beam = makeShipEntitySpec('ship_ironback', { isPlayer: true, fittings: beamFit }).data.weapons[0];
assert.equal(beam.defId, 'wpn_beam_laser_m');
// cd1e1a6b80: a beam has no bolt speed, so it converts HALF the accelerator pct into
// reach (+40% -> +20%), where a projectile mount above keeps the full 1.40x speed.
assert.equal(beam.range, WEAPONS.find(w => w.id === beam.defId).range * 1.2);
assert.equal(getDerivedStats('ship_ironback', beamFit).maxWeaponRange, beam.range, 'fit preview matches beam reach');

console.log('Accelerator (retired thermal sink) module tests passed.');
