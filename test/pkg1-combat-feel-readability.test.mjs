// Package 1 — combat feel, readability & weapons: the engine sputter and lamp flicker of a
// wounded hull, the pre-warmed hit flash, lasting enemy scars, honest shop figures, the early
// weapon retune with native railgun pierce and forged hero forms, the armor-mismatch cue, the
// pack brain's wounded fallback, and the mothlight/tendril job corrections.
import test from 'node:test';
import assert from 'node:assert/strict';

import { bodyDamageTier, plumeStutter, lampFlicker } from '../src/render/vfx/bodyHitRead.js';
import { warmHullHitFlash, hullFlashMeshCount } from '../src/render/hullHitFlash.js';
import { HullScorchPool, HULL_SCORCH_CAPACITY, ENEMY_HULL_SCORCH_MIN_LIFE_S, CONTACT_MARK_KINDS } from '../src/render/weapons/contactMarks.js';
import { formatWeaponShopFigures, GUN_FAMILY_LABELS, weaponShopFigures } from '../src/data/gunFamilies.js';
import { partFacts } from '../src/ui/ship/partFacts.js';
import { WEAPONS, npcWeaponDef } from '../src/data/weapons.js';
import { SWARM_FORGE_HERO_FORMS, swarmForgeFormName } from '../src/data/swarmMods.js';
import { playerArmorMismatchFor, targetConditionReadout } from '../src/ui/targetCondition.js';
import { WOUNDED_FALLBACK_HULL_FRAC, WOUNDED_FALLBACK_TICKS } from '../src/ai/core/brain.js';
import { ENEMY_JOBS } from '../src/data/enemyJobs.js';

const weaponById = (id) => WEAPONS.find((w) => w.id === id);

// ── 1+2: deterministic stutter & flicker wiring ─────────────────────────────
test('plumeStutter is deterministic, tier-gated, and cuts the drive hard at fire tier', () => {
  assert.equal(plumeStutter(7, 3.2, 1), 1, 'below sparks tier the drive is steady');
  const a = plumeStutter(7, 3.2, 2);
  const b = plumeStutter(7, 3.2, 2);
  assert.equal(a, b, 'same inputs, same drive');
  assert.ok(a >= 0.55 && a <= 1, 'tier 2 flicker never drops below 0.55');
  // Fire tier: over a spread of times some frame cuts hard.
  let sawCut = false;
  for (let t = 0; t < 4; t += 0.05) {
    if (plumeStutter(7, t, 3) <= 0.12) { sawCut = true; break; }
  }
  assert.ok(sawCut, 'tier 3 stutter cuts the drive to 0.12 in bursts');
  const reduced = plumeStutter(7, 3.2, 3, true);
  assert.ok(reduced >= 0.82, 'reduced flash never strobes');
  assert.equal(bodyDamageTier(0.2, 1), 2, '20% hull is the sparks tier');
  assert.equal(bodyDamageTier(0.08, 1), 3, '8% hull is the fire tier');
});

test('lampFlicker is deterministic in (id, time) and severity-scaled', () => {
  assert.equal(lampFlicker('e1:nav:0', 2.0, 0), 1, 'zero severity is a steady lamp');
  const a = lampFlicker('e1:nav:0', 2.0, 1);
  assert.equal(a, lampFlicker('e1:nav:0', 2.0, 1), 'deterministic');
  assert.notEqual(a, lampFlicker('e1:nav:1', 2.0, 1), 'per-lamp salt differs');
});

// ── 3: hit-flash pre-warm ────────────────────────────────────────────────────
test('warmHullHitFlash pre-allocates clones without swapping any material', () => {
  const mkMat = () => ({
    emissive: { isColor: true, r: 0, g: 0, b: 0, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; } },
    emissiveIntensity: 0.5,
    transparent: false,
    blending: 1,
    clone() { return mkMat(); },
    userData: {},
  });
  const orig = mkMat();
  const mesh = { isMesh: true, material: orig, userData: {}, parent: {} };
  const group = { traverse(fn) { fn(mesh); } };
  const count = warmHullHitFlash(group);
  assert.equal(count, 1);
  assert.equal(mesh.material, orig, 'no swap on warm — the authored material stays on');
  // A second warm is a no-cost no-op.
  assert.equal(warmHullHitFlash(group), 1);
  assert.equal(hullFlashMeshCount(group), 1);
});

// ── 4: lasting enemy scars ───────────────────────────────────────────────────
test('enemy scorch marks carry a 24s floor in the 96-slot ring', () => {
  assert.equal(HULL_SCORCH_CAPACITY, 96);
  assert.equal(ENEMY_HULL_SCORCH_MIN_LIFE_S, 24);
  const pool = new HullScorchPool(null);
  const slot = pool.spawn({
    targetId: 'foe-1', localX: 0, localY: 0, localZ: 0,
    nx: 1, ny: 0, nz: 0, width: 1.6, height: 1.1, life: 4, opacity: 1, heat: 0.8,
  });
  assert.ok(slot >= 0);
  assert.equal(pool.slots[slot].life, 24, 'a 4s scorch on an enemy hull is floored to 24s');
  // Ephemeral splashes and null-target marks keep their authored life.
  const splash = pool.spawn({
    targetId: 'foe-1', surfaceSplash: true, ephemeral: true, localX: 0, localY: 0, localZ: 0,
    nx: 1, ny: 0, nz: 0, width: 1, height: 1, life: 4, opacity: 1, heat: 0.8,
  });
  assert.equal(pool.slots[splash].life, 4, 'ephemeral marks keep their short life');
  const gouge = pool.spawn({
    targetId: 'foe-1', markKind: CONTACT_MARK_KINDS.gouge, localX: 0, localY: 0, localZ: 0,
    nx: 1, ny: 0, nz: 0, width: 1, height: 1, life: 4, opacity: 1, heat: 0.8,
  });
  assert.equal(pool.slots[gouge].life, 4, 'non-scorch kinds keep their authored life');
  pool.dispose();
});

// ── 5: weapon shop figures ───────────────────────────────────────────────────
test('formatWeaponShopFigures reads plain and partFacts carries it', () => {
  const figs = formatWeaponShopFigures(weaponById('wpn_autocannon_s'));
  assert.ok(figs, 'a real weapon formats');
  assert.match(figs.summary, /dmg/, 'the punch reads in damage words');
  assert.match(figs.summary, / m · /, 'the reach reads in metres');
  assert.match(figs.kickText, /kick/, 'the kick reads as a shove word');
  assert.equal(GUN_FAMILY_LABELS.pew, 'Pulse');
  assert.equal(GUN_FAMILY_LABELS.boom, 'Ordnance');
  assert.equal(formatWeaponShopFigures(null), null);
  assert.equal(formatWeaponShopFigures({}), null);
  const facts = partFacts('wpn_autocannon_s');
  assert.ok(facts.weaponFigures && facts.weaponFigures.summary.length > 0, 'partFacts carries the figures');
  assert.equal(partFacts('mod_jump_drive_m').weaponFigures, null, 'modules carry no weapon figures');
  // A continuous beam reads as Beam with a per-second punch.
  const beamDef = WEAPONS.find((w) => w.continuous === true);
  if (beamDef) {
    const bfigs = formatWeaponShopFigures(beamDef);
    assert.equal(bfigs.rateText, 'Beam');
    assert.match(bfigs.punchText, /\/s/);
  }
});

// ── 6: early balance, railgun pierce, forged hero forms ─────────────────────
test('autocannon S player retune with NPC parity preserved', () => {
  const def = weaponById('wpn_autocannon_s');
  assert.equal(def.dmg, 16);
  // Wave B starter buff (5fb64eb12f, fh2-refvid-02): player gun 4/s, NPC copy pins the old 2.2/s.
  assert.equal(def.rof, 4.0);
  assert.equal(def.dps, 64);
  assert.equal(def.armorPierce, 0.65);
  assert.equal(def.impulsePerHit, 56);
  const npc = npcWeaponDef(def);
  assert.equal(npc.dmg, 14, 'NPC autocannon keeps the pre-retune payload');
  assert.equal(npc.rof, 2.2);
  assert.equal(npc.armorPierce, 0.5);
});

test('pulse laser M carries the honest heat/spread trade-off', () => {
  const def = weaponById('wpn_pulse_laser_m');
  // SWARM-TUNE-1 changed the heat economy on purpose: the M pulse used to burn 60 heat/s against
  // 18 cooling, so it heat-locked in 2.4 s — a strictly worse sustained gun than the same-DPS
  // autocannon M despite being the "hose" identity. These are the audited values (dps 72 at 42
  // heat/s, 24 cooling), so the gun trades a wider spread for a burst that actually lasts.
  const heatPerSecond = def.heatPerShot * def.rof;
  const burstS = def.heatMax / (heatPerSecond - def.heatDissip);
  assert.equal(heatPerSecond, 42,
    `pulse laser M must burn 42 heat/s (7/shot x 6 rof) — the audited 0.7 heat-to-damage ratio`);
  assert.equal(def.heatMax, 100);
  assert.equal(def.heatDissip, 24,
    `pulse laser M must cool 24/s so its 72 dps costs a real 5.6 s of sustained fire (got ${burstS.toFixed(2)} s)`);
  assert.ok(burstS > 4 && burstS < 7, `sustained burst must be readable, got ${burstS.toFixed(2)} s`);
  assert.equal(def.spreadDeg, 0.9);
  assert.equal(npcWeaponDef(def).spreadDeg, 0.6, 'NPC pulse keeps the tight spread');
});

test('railgun M natively pierces two extra hulls; NPC railguns do not', () => {
  const def = weaponById('wpn_railgun_m');
  assert.deepEqual(def.attackTraits, [['mod_piercing_core', 2]]);
  assert.match(def.sentence, /three hulls/);
  assert.deepEqual(npcWeaponDef(def).attackTraits, [], 'NPC railguns keep single-hull behavior');
});

test('all five forged hero rows carry their bespoke forms', () => {
  const byMatch = Object.fromEntries(SWARM_FORGE_HERO_FORMS.map((r) => [r.match, r]));
  assert.equal(byMatch.bank_stream.form, 'Pinball');
  assert.equal(byMatch.railgun.form, 'Skewer');
  assert.equal(byMatch.railgun.pierce, 3);
  assert.equal(byMatch.heavy_beam.form, 'Sunlance');
  assert.equal(byMatch.disc_launcher.form, 'Ricochet Saw');
  assert.equal(byMatch.disc_launcher.pierce, 1);
  assert.equal(byMatch.singularity_mortar.form, 'Event Horizon');
  assert.equal(swarmForgeFormName('wpn_railgun_m', 'Railgun M'), 'Skewer');
  for (const row of SWARM_FORGE_HERO_FORMS) assert.ok(row.form, `${row.match} has a hero form`);
});

// ── 7: armor mismatch cue ────────────────────────────────────────────────────
function stateWithWeapons(ids) {
  const entities = new Map();
  entities.set('pilot', { id: 'pilot', data: { weapons: ids } });
  return { playerId: 'pilot', entities, combat: { entities: {} }, tick: 0 };
}

test('playerArmorMismatchFor names the light-guns-on-heavy-plate moment only', () => {
  const heavy = { id: 'foe', type: 'ship', alive: true, mass: 120, armorMax: 100, armorHp: 80, shield: 0 };
  const lightGuns = stateWithWeapons(['wpn_pulse_laser_s']);
  assert.equal(playerArmorMismatchFor(lightGuns, heavy), true, 'all-light guns on heavy plate');
  const withRail = stateWithWeapons(['wpn_pulse_laser_s', 'wpn_railgun_m']);
  assert.equal(playerArmorMismatchFor(withRail, heavy), false, 'one real gun ends the mismatch');
  const shielded = { ...heavy, shield: 50 };
  assert.equal(playerArmorMismatchFor(lightGuns, shielded), false, 'shielded targets are not plate');
  const light = { ...heavy, mass: 10, armorMax: 10, armorHp: 5 };
  assert.equal(playerArmorMismatchFor(lightGuns, light), false, 'light hulls are not plate');
  const rock = { ...heavy, type: 'rock' };
  assert.equal(playerArmorMismatchFor(lightGuns, rock), false, 'rocks never print a combat token');
  const readout = targetConditionReadout(lightGuns, heavy);
  assert.equal(readout.armorMismatch, true);
  assert.match(readout.text, /HEAVY PLATE — SWITCH GUN OR THROW/);
  const cleanReadout = targetConditionReadout(withRail, heavy);
  assert.ok(!cleanReadout || !cleanReadout.armorMismatch, 'no mismatch banner with a real gun fitted');
});

// ── 8: wounded fallback + enemy jobs ────────────────────────────────────────
test('pack brain carries the wounded fallback constants and records', () => {
  assert.equal(WOUNDED_FALLBACK_HULL_FRAC, 0.30);
  assert.equal(WOUNDED_FALLBACK_TICKS, 150);
});

test('mothlight denies space and the brood tendril seizes with a rope tell', () => {
  assert.equal(ENEMY_JOBS.mothlight.job, 'deny');
  assert.equal(ENEMY_JOBS.mothlight.brain, 'pack+');
  assert.equal(ENEMY_JOBS.mothlight.cost, 5);
  assert.equal(ENEMY_JOBS.mothlight.tell, 'weapon_charge');
  assert.equal(ENEMY_JOBS.brood_tendril.job, 'seize');
  assert.equal(ENEMY_JOBS.brood_tendril.brain, 'tactical');
  assert.equal(ENEMY_JOBS.brood_tendril.cost, 6);
  assert.equal(ENEMY_JOBS.brood_tendril.tell, 'rope_shot');
});
