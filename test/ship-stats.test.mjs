// P1 — the Ship Sheet stat model.
//
// Protects the contracts every surface that reads the model makes:
//   1. one scale — exactly six bounded 1–10 stats with absolute anchors;
//   2. the readings match their meaning — Firepower includes every damaging mount and no phantom
//      starter gun, Speed includes the live burner gain, Endurance is a duration, Ram power is ram
//      weight plus tow class;
//   3. monotonicity — adding a gun or mass to the SAME fit never lowers the relevant stat;
//   4. headroom — a full legal fit is not permanently pinned at 10;
//   5. distinctness — the starter hulls read as different characters.
//
// Run: node --test test/ship-stats.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SHIPS } from '../src/data/ships.js';
import { MODULES } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { getLatticeRow } from '../src/data/shipRoleLattice.js';
import {
  buildSlotList,
  fittingsFromDefaultModules,
  fits,
  getDerivedStats,
  outfitBudgetBlocker,
} from '../src/systems/ships.js';
import { governedFightSpeedFor, towClassMassFor } from '../src/systems/shipCapabilities.js';
import {
  BUILD_IDENTITIES,
  SHIP_STAT_DEFS,
  buildIdentityForStats,
  firepowerRawFor,
  hasTowRating,
  shipSheetSentence,
  shipStatDelta,
  shipStatSheet,
} from '../src/ui/ship/shipStats.js';
import { bindShipSheet, shipSheetHtml } from '../src/ui/ship/shipSheet.js';
import { starterAirCard } from '../src/ui/starterAirCard.js';
import { moduleRiskStrip } from '../src/ui/panels/moduleRisk.js';

const stat = (sheet, id) => sheet.stats.find((row) => row.id === id);
const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));
const FITTABLE = [...MODULES, ...WEAPONS].filter((def) => def.purchasable !== false && !def.retiredInto);
const FIRED_DPS = (def) => {
  const dmg = Number(def.dmg) || 0;
  const rof = Number(def.rof) || 0;
  if (!(dmg > 0)) return 0;
  return def.continuous && !(rof > 0) ? dmg : dmg * rof;
};

function slotFor(shipDef, def) {
  const slots = buildSlotList(shipDef);
  const index = slots.findIndex((slot) => fits(slot, def));
  return index;
}

function fitAt(slots, entries) {
  const fit = new Array(slots.length).fill(null);
  for (const [index, id] of entries) fit[index] = id;
  return fit;
}

/** The strongest fit the outfit budget allows: best fitting gun per weapon slot, then modules. */
function strongestLegalFit(shipDef) {
  const slots = buildSlotList(shipDef);
  const fit = new Array(slots.length).fill(null);
  for (const slot of slots) {
    if (slot.type !== 'weapon') continue;
    const options = FITTABLE
      .filter((def) => def.slotType === 'weapon' && fits(slot, def))
      .sort((a, b) => FIRED_DPS(b) - FIRED_DPS(a));
    for (const gun of options) {
      fit[slot.index] = gun.id;
      if (!outfitBudgetBlocker(shipDef, fit)) break;
      fit[slot.index] = null;
    }
  }
  for (const slot of slots) {
    if (fit[slot.index]) continue;
    const options = FITTABLE
      .filter((def) => def.slotType === slot.type && fits(slot, def))
      .sort((a, b) => {
        const damage = (Number(b.mods && b.mods.weaponDmgPct) || 0) - (Number(a.mods && a.mods.weaponDmgPct) || 0);
        if (damage) return damage;
        return (Number(b.mods && b.mods.shieldFlat) || 0) - (Number(a.mods && a.mods.shieldFlat) || 0);
      });
    for (const moduleDef of options) {
      fit[slot.index] = moduleDef.id;
      if (!outfitBudgetBlocker(shipDef, fit)) break;
      fit[slot.index] = null;
    }
  }
  return fit;
}

test('the sheet is exactly six stats, each bounded 1-10, and null input is safe', () => {
  assert.equal(SHIP_STAT_DEFS.length, 6, 'no seventh stat');
  const ids = SHIP_STAT_DEFS.map((def) => def.id);
  assert.deepEqual(ids, ['firepower', 'toughness', 'speed', 'handling', 'power', 'muscle']);
  assert.equal(shipStatSheet(null), null);
  assert.equal(shipStatSheet({}), null);
  assert.equal(shipStatSheet({ shipId: 'not_a_hull' }), null);
  for (const shipDef of SHIPS) {
    const sheet = shipStatSheet({ shipId: shipDef.id });
    assert.ok(sheet, `sheet for ${shipDef.id}`);
    assert.equal(sheet.stats.length, 6);
    assert.ok(sheet.roleLabel && sheet.roleLabel.length > 1, `${shipDef.id} names its authored class`);
    const role = getLatticeRow(shipDef.id)?.roleLabel;
    if (role) assert.equal(sheet.roleLabel, role, `${shipDef.id} uses the Shipyard class`);
    for (const row of sheet.stats) {
      assert.ok(row.value >= 1 && row.value <= 10, `${shipDef.id}.${row.id} in 1..10 (got ${row.value})`);
      assert.ok(row.tenths >= 10 && row.tenths <= 100, `${shipDef.id}.${row.id} tenths in 10..100`);
      assert.equal(row.value, Math.max(1, Math.min(10, Math.round(row.tenths / 10))), 'value is the tenths read whole');
      assert.ok(row.meaning && row.meaning.length > 8, `${row.id} carries a plain meaning`);
      assert.ok(!/%/.test(row.meaning), 'a stat meaning is never a percentage');
    }
    assert.ok(sheet.identity && sheet.identity.label, 'every sheet names a build');
  }
});

test('Firepower ignores the phantom starter gun and counts every damaging mount', () => {
  const empty = shipStatSheet({ shipId: 'ship_kestrel' });
  assert.equal(stat(empty, 'firepower').raw, 0, 'an empty fit carries no gun');
  assert.match(stat(empty, 'firepower').meaning, /No damaging gun fitted/);
  assert.match(SHIP_STAT_DEFS.find((def) => def.id === 'firepower').meaning, /mount by mount/i,
    'Firepower is stated per mount');
  assert.equal(stat(empty, 'firepower').value, 1);

  // A Vector Mine is a launcher for a live weapon; in the Kestrel's S mount it is an illegal fit.
  // The fallback Pulse Laser injected on that same slot index is not the fitted gun and must not
  // be counted as one.
  const mine = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_vector_mine_m'] });
  assert.equal(stat(mine, 'firepower').raw, 0, 'a Vector Mine alone is not a phantom Pulse Laser');
  assert.match(stat(mine, 'firepower').meaning, /No damaging gun fitted/);

  // Player guns sustain the full fitted rate.
  const gunById = (id) => WEAPONS.find((def) => def.id === id);
  const burstReading = (def) => (Number(def.dmg) || 0) * ((Number(def.rof) || 0) > 0 ? Number(def.rof) : 1);
  const cooker = gunById('wpn_thermal_cooker');
  const arcGun = gunById('wpn_arc_caster');
  assert.ok(cooker && cooker.dmg > 0 && cooker.continuous, 'fixture: the Thermal Cooker is a continuous damaging gun');
  assert.ok(arcGun && arcGun.dmg > 0, 'fixture: the Arc Caster is a damaging gun');

  const thermal = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_thermal_cooker'] });
  const thermalRaw = stat(thermal, 'firepower').raw;
  const thermalExpected = burstReading(cooker);
  assert.ok(Math.abs(thermalRaw - thermalExpected) < 1e-6,
    `Thermal Cooker sustains its full output (got ${thermalRaw}, expected ${thermalExpected})`);

  const arc = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_arc_caster'] });
  const arcRaw = stat(arc, 'firepower').raw;
  const arcExpected = burstReading(arcGun);
  assert.ok(Math.abs(arcRaw - arcExpected) < 1e-6,
    `Arc Caster adds its full damage (got ${arcRaw}, expected ${arcExpected})`);
  assert.ok(thermalRaw > arcRaw, `the cooker out-reads the arc caster (${thermalRaw} vs ${arcRaw})`);
  assert.ok(stat(thermal, 'firepower').tenths > stat(empty, 'firepower').tenths, 'an ARC weapon never paints a loss');

  const saucer = shipStatSheet({ shipId: 'ship_saucer' });
  assert.ok(stat(saucer, 'firepower').raw > 0, 'the Saucer keeps its intrinsic emitters');
});

test('adding a gun never lowers the fit', () => {
  const drifter = SHIP_BY_ID.get('ship_drifter');
  const slots = buildSlotList(drifter);
  const mSlot = slots.findIndex((slot) => slot.type === 'weapon' && slot.size === 'M');
  const rack = 'wpn_missile_rack_m';
  const beam = 'wpn_beam_laser_m';
  const beamSlot = slots.findIndex((slot, index) => index !== mSlot && slot.type === 'weapon' && fits(slot, WEAPONS.find((w) => w.id === beam)));
  assert.ok(mSlot >= 0 && beamSlot >= 0, 'the Drifter has two mounts for this test');

  const rackFit = fitAt(slots, [[mSlot, rack]]);
  const beamFit = fitAt(slots, [[beamSlot, beam]]);
  const bothFit = fitAt(slots, [[mSlot, rack], [beamSlot, beam]]);
  const rackRaw = firepowerRawFor(drifter, rackFit, null, getDerivedStats(drifter.id, rackFit, null));
  const beamRaw = firepowerRawFor(drifter, beamFit, null, getDerivedStats(drifter.id, beamFit, null));
  const bothRaw = firepowerRawFor(drifter, bothFit, null, getDerivedStats(drifter.id, bothFit, null));
  assert.ok(beamRaw > 0 && rackRaw > 0);
  // Per-runtime duty is additive: the beam never drains the rack's capacitor.
  assert.ok(Math.abs(bothRaw - (rackRaw + beamRaw)) < 1e-6, `${bothRaw} should be ${rackRaw} + ${beamRaw}`);

  // Every hull/slot/gun pair, with one second gun added: Firepower can only rise. The Saucer is
  // excluded because a fitted gun replaces an intrinsic emitter in that slot by design.
  for (const shipDef of SHIPS.filter((ship) => ship.id !== 'ship_saucer')) {
    const hullSlots = buildSlotList(shipDef);
    for (let index = 0; index < hullSlots.length; index += 1) {
      if (hullSlots[index].type !== 'weapon') continue;
      for (const gun of FITTABLE) {
        if (gun.slotType !== 'weapon' || !fits(hullSlots[index], gun)) continue;
        const single = fitAt(hullSlots, [[index, gun.id]]);
        const singleRaw = firepowerRawFor(shipDef, single, null, getDerivedStats(shipDef.id, single, null));
        for (let other = 0; other < hullSlots.length; other += 1) {
          if (other === index || hullSlots[other].type !== 'weapon') continue;
          const second = FITTABLE.find((candidate) => candidate.slotType === 'weapon'
            && candidate.id !== gun.id && fits(hullSlots[other], candidate));
          if (!second) continue;
          const pair = single.slice();
          pair[other] = second.id;
          const pairRaw = firepowerRawFor(shipDef, pair, null, getDerivedStats(shipDef.id, pair, null));
          assert.ok(pairRaw + 1e-6 >= singleRaw,
            `${shipDef.id} slot ${index}: adding ${second.id} lowered ${gun.id} (${singleRaw} -> ${pairRaw})`);
        }
      }
    }
  }
});

test('a gun with a higher sustained reading never reads a lower whole Firepower bar', () => {
  // The bar is the player's reading; it measures SUSTAINED damage, so burst dps alone is not the
  // comparison (a hotter cycling gun can lose to a cooler one with a better duty). What must never
  // invert is the model's own raw reading: a fit whose raw is higher cannot print a lower bar.
  // The Saucer is excluded: fitting a gun replaces an intrinsic emitter in that slot.
  for (const shipDef of SHIPS.filter((ship) => ship.id !== 'ship_saucer')) {
    const hullSlots = buildSlotList(shipDef);
    for (let index = 0; index < hullSlots.length; index += 1) {
      if (hullSlots[index].type !== 'weapon') continue;
      const guns = FITTABLE.filter((gun) => gun.slotType === 'weapon' && fits(hullSlots[index], gun));
      const readings = guns.map((gun) => {
        const fit = fitAt(hullSlots, [[index, gun.id]]);
        const sheet = shipStatSheet({ shipId: shipDef.id, fittings: fit });
        return { gun, raw: stat(sheet, 'firepower').raw, value: stat(sheet, 'firepower').value };
      });
      for (let a = 0; a < readings.length; a += 1) {
        for (let b = a + 1; b < readings.length; b += 1) {
          if (readings[a].raw === readings[b].raw) continue;
          const high = readings[a].raw > readings[b].raw ? readings[a] : readings[b];
          const low = readings[a].raw > readings[b].raw ? readings[b] : readings[a];
          assert.ok(high.value >= low.value,
            `${shipDef.id} slot ${index}: ${high.gun.id} (${high.raw}) reads ${high.value}, ${low.gun.id} (${low.raw}) reads ${low.value}`);
        }
      }
    }
  }
});

test('the strongest legal fit stays below the Firepower ceiling and no hull saturates', () => {
  const def = SHIP_STAT_DEFS.find((row) => row.id === 'firepower');
  let strongest = 0;
  let strongestHull = null;
  let saturated = 0;
  for (const shipDef of SHIPS) {
    const fit = strongestLegalFit(shipDef);
    assert.equal(outfitBudgetBlocker(shipDef, fit), null, `${shipDef.id} fit is legal`);
    const sheet = shipStatSheet({ shipId: shipDef.id, fittings: fit });
    const raw = stat(sheet, 'firepower').raw;
    if (raw > strongest) { strongest = raw; strongestHull = shipDef.id; }
    if (stat(sheet, 'firepower').value >= 10) saturated += 1;
  }
  assert.ok(strongest < def.ceiling,
    `the strongest fit (${strongestHull} ${strongest}) must stay under the ${def.ceiling} ceiling`);
  assert.equal(saturated, 0, `no hull may pin Firepower at 10 (${saturated} did)`);
});

test('a 60 percent gun upgrade moves at least one tenth', () => {
  const beam = shipStatSheet({ shipId: 'ship_drifter', fittings: ['wpn_beam_laser_m'] }); // 60 dps
  const plasma = shipStatSheet({ shipId: 'ship_drifter', fittings: ['wpn_plasma_cannon_m'] }); // 102 dps
  const before = stat(beam, 'firepower').raw;
  const after = stat(plasma, 'firepower').raw;
  assert.ok(after >= before * 1.6, `upgrade is at least 60 percent (${before} -> ${after})`);
  assert.ok(stat(plasma, 'firepower').tenths - stat(beam, 'firepower').tenths >= 1,
    `the bar moves (${stat(beam, 'firepower').tenths} -> ${stat(plasma, 'firepower').tenths})`);
});

test('Speed reads the live burner gain, never the boost reservoir', () => {
  const warden = SHIP_BY_ID.get('ship_warden');
  const slots = buildSlotList(warden);
  const burner = MODULES.find((def) => def.id === 'mod_afterburner_m');
  const index = slotFor(warden, burner);
  assert.ok(index >= 0);
  const bare = fitAt(slots, []);
  const burned = fitAt(slots, [[index, burner.id]]);
  const bareSheet = shipStatSheet({ shipId: warden.id, fittings: bare });
  const burnedSheet = shipStatSheet({ shipId: warden.id, fittings: burned });
  const fight = governedFightSpeedFor(getDerivedStats(warden.id, bare, null));
  assert.equal(stat(bareSheet, 'speed').raw, Math.round(fight * 100) / 100, 'no burner, no phantom boost');
  assert.ok(stat(burnedSheet, 'speed').raw >= stat(bareSheet, 'speed').raw * 1.3,
    `a 40 percent burn moves the raw reading (${stat(bareSheet, 'speed').raw} -> ${stat(burnedSheet, 'speed').raw})`);
  assert.ok(stat(burnedSheet, 'speed').tenths > stat(bareSheet, 'speed').tenths, 'the bar moves, not just the raw');
});

test('Endurance is a duration: sustained fire when bounded, capacitor reserve when open', () => {
  const empty = shipStatSheet({ shipId: 'ship_kestrel' });
  const derived = getDerivedStats('ship_kestrel', [], null);
  const reserveSeconds = (derived.capMax + 5 * derived.capRegen) / 20;
  assert.ok(Math.abs(stat(empty, 'power').raw - reserveSeconds) < 0.06,
    `a gunless fit falls back to the capacitor reserve (${stat(empty, 'power').raw} vs ${reserveSeconds})`);
  assert.match(stat(empty, 'power').note, /capacitor reserve/i, 'the no-gun note names the reserve');
  assert.match(stat(empty, 'power').meaning, /capacitor reserve/i);

  const hot = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s'] });
  assert.ok(Math.abs(stat(hot, 'power').raw - reserveSeconds) < 0.06, 'Pulse leaves the reserve intact');
  assert.doesNotMatch(stat(hot, 'power').meaning, /heat/i);

  const open = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_autocannon_s'] });
  assert.ok(Math.abs(stat(open, 'power').raw - reserveSeconds) < 0.06, 'an open burst limit falls back to the capacitor');
});

test('Ram power reads dry-mass ram weight with tow class; cargo never raises it', () => {
  const ids = ['ship_mule', 'ship_kestrel', 'ship_atlas', 'ship_hawser'];
  const loads = [0, 200, 600, 1000];
  for (const id of ids) {
    const shipDef = SHIP_BY_ID.get(id);
    for (const [label, fittings] of [['empty', []], ['full legal', strongestLegalFit(shipDef)]]) {
      let previous = Infinity;
      for (const usedMass of loads) {
        const player = { cargo: { usedMass } };
        const sheet = shipStatSheet({ shipId: id, fittings, player });
        const muscle = stat(sheet, 'muscle');
        const derived = getDerivedStats(id, fittings, player);
        const expected = derived.dryMass * derived.dryMass * (derived.boost?.dashImpulse || 0) / 1000
          * (1 + Math.max(0, towClassMassFor(derived)) / 1200);
        assert.ok(Math.abs(muscle.raw - expected) < 0.06,
          `${id} (${label}) Ram power reads mass x ram momentum plus tow (${muscle.raw} vs ${expected})`);
        assert.ok(muscle.raw <= previous + 1e-9,
          `${id} (${label}) Ram power rose with cargo ${previous} -> ${muscle.raw} at ${usedMass} t`);
        previous = muscle.raw;
        if (!hasTowRating(derived)) assert.match(muscle.meaning, /No Line load/i, `${id} (${label}) has no rating and says so`);
      }
    }
  }

});

test('the bow limit in Details is the heaviest body the fitted nose can throw', () => {
  for (const { shipId, fittedModules } of NEW_GAME_STARTERS) {
    const fittings = fittingsFromDefaultModules(shipId, fittedModules);
    for (const usedMass of [0, 7]) {
      const player = { cargo: { usedMass } };
      const fit = getDerivedStats(shipId, fittings, player);
      const sheet = shipStatSheet({ shipId, fittings, player });
      const ratio = shipId === 'ship_mule' ? 1.5 : 1;
      const tonnes = Math.round(fit.operationalMass * ratio * 10) / 10;
      assert.equal(sheet.detail.bowLimit, tonnes, shipId);
      assert.ok(shipSheetHtml(sheet).includes(tonnes + ' t'));
    }
  }
  assert.equal(shipStatSheet({ shipId: 'ship_saucer' }).detail.bowLimit, null, 'Horizon replaces the stock bow');
});

test('Shiv, Hitch and Mule each gain a full mark of Ram power on the ship sheet', () => {
  // A heavier engine builds speed more slowly. The raw formula above uses
  // each ship's own boost. Check the separation pilots can actually see.
  const trio = ['ship_wasp', 'ship_kestrel', 'ship_mule']
    .map(id => stat(shipStatSheet({ shipId: id }), 'muscle'));
  for (const [lighter, heavier] of [[trio[0], trio[1]], [trio[1], trio[2]]]) {
    assert.ok(heavier.raw > lighter.raw, `Ram power ${lighter.raw} -> ${heavier.raw}`);
    assert.ok(heavier.value > lighter.value, `whole marks ${lighter.value} -> ${heavier.value}`);
    assert.ok(heavier.tenths - lighter.tenths >= 10, `refit comparison ${lighter.tenths} -> ${heavier.tenths}`);
  }
});

test('adding mass to the same fit never raises Handling', () => {
  const dry = shipStatSheet({ shipId: 'ship_mule', player: { cargo: {} } });
  const loaded = shipStatSheet({ shipId: 'ship_mule', player: { cargo: { usedMass: 200 } } });
  assert.ok(stat(loaded, 'handling').tenths <= stat(dry, 'handling').tenths,
    'a loaded hold never improves how the hull turns');
});

test('the live sheet carries the rules the deleted handlingProfile bars pinned (GATE-3D)', () => {
  // Cargo aboard costs agility on the live reading and lands on operational mass: the old
  // offline profile's inertia/agility axes asserted exactly this move, and the live
  // Handling raw must show it (a tenths-only check above could hide a dead channel).
  const empty = shipStatSheet({ shipId: 'ship_kestrel', player: null });
  const loaded = shipStatSheet({ shipId: 'ship_kestrel', player: { cargo: { usedMass: 200 } } });
  assert.ok(stat(loaded, 'handling').raw < stat(empty, 'handling').raw,
    `200 t aboard lowers Handling (${stat(empty, 'handling').raw} -> ${stat(loaded, 'handling').raw})`);
  assert.ok(loaded.detail.mass > empty.detail.mass, 'the cargo lands on the sheet mass');

  // Today's live handling order across three authored hulls (the profile check pinned the
  // same order on its agility axis): if the drive catalog retunes it, update these numbers
  // with the new readings rather than hiding the move.
  const handlingOf = (id) => stat(shipStatSheet({ shipId: id }), 'handling').raw;
  assert.ok(handlingOf('ship_hornet') > handlingOf('ship_kestrel'),
    `Hornet handling ${handlingOf('ship_hornet')} over Kestrel ${handlingOf('ship_kestrel')}`);
  assert.ok(handlingOf('ship_kestrel') > handlingOf('ship_ironback'),
    `Kestrel handling ${handlingOf('ship_kestrel')} over Ironback ${handlingOf('ship_ironback')}`);

  // The tow prediction the old profile printed now lives on the sheet detail, off the same
  // towClassMassFor law the capability verbs read — one rating, no second reader.
  for (const shipDef of SHIPS) {
    const sheet = shipStatSheet({ shipId: shipDef.id });
    const derived = getDerivedStats(shipDef.id, [], null);
    assert.equal(sheet.detail.towClass, Math.round(Math.max(0, towClassMassFor(derived)) * 10) / 10,
      `${shipDef.id} towClass detail reads the live tow rating`);
    assert.ok(stat(sheet, 'handling').raw > 0, `${shipDef.id} handling reads a live response`);
    assert.ok(sheet.detail.fightSpeed > 0 && stat(sheet, 'speed').raw >= sheet.detail.fightSpeed - 1,
      `${shipDef.id} speed raw is the governed fight speed plus any burner gain (detail rounds to whole wu)`);
  }
});

test('the Hitch shield shelf warns about the change, not an unrelated mining laser or an existing heavy fit', () => {
  const { shipId, fittedModules } = NEW_GAME_STARTERS.find(s => s.id === 'starter_hitch');
  const fittings = fittingsFromDefaultModules(shipId, fittedModules);
  const slotIndex = fittings.indexOf('mod_shield_booster_s');
  assert.ok(slotIndex >= 0);
  const before = getDerivedStats(shipId, fittings, null);
  const risks = (fit, derived, swap) => moduleRiskStrip(fit, { shipId, fittings: fit, derived, swap }).risks.map(r => r.id);
  const liner = fittings.slice();
  liner[slotIndex] = 'mod_shield_liner_s';
  const lighter = getDerivedStats(shipId, liner, null);
  assert.deepEqual(risks(liner, lighter).sort(), ['heavy_build', 'mining_noise']);
  assert.deepEqual(risks(liner, lighter, { slotIndex, before }), []);
  assert.deepEqual(risks(fittings, before, { slotIndex, before: lighter }), ['heavy_build']);
  assert.deepEqual(risks(fittings, before, { slotIndex: fittings.indexOf('mod_mining_laser_s'), before }), ['mining_noise']);
  const over = { ...before, continuousDrain: before.capRegen + 1 };
  assert.deepEqual(risks(fittings, over, { slotIndex, before }), ['power_hungry']);
  assert.deepEqual(risks(fittings, over, { slotIndex, before: over }), []);
});

test('every starter hull lands on a distinct, peaking shape and a unique rail label', () => {
  const cards = NEW_GAME_STARTERS.map((starter) => starterAirCard(starter));
  const sheets = cards.map((card) => card.sheet);
  const labels = cards.map((card) => card.railLabel);
  assert.equal(new Set(labels).size, labels.length, `starter rail labels are unique: ${labels.join(' | ')}`);
  const values = sheets.map((sheet) => sheet.stats.map((row) => row.value));
  for (let i = 0; i < sheets.length; i += 1) {
    for (let j = i + 1; j < sheets.length; j += 1) {
      const diffs = values[i].filter((value, index) => value !== values[j][index]).length;
      assert.ok(diffs >= 2,
        `${sheets[i].shipId} and ${sheets[j].shipId} must differ by at least two whole bars (got ${diffs})`);
    }
    assert.ok(sheets[i].stats.some((row) => row.value >= 5), `${sheets[i].shipId} has a real strength`);
    // SWARM-TUNE-1: mass now genuinely shapes the starter flight stats. Kestrel and Wasp keep a
    // sharp weakness under a high peak; Pelican is intentionally the flat mining all-rounder — its
    // weakness is the absence of a combat peak, not a second low bar invented by the presenter.
    const peak = Math.max(...sheets[i].stats.map((row) => row.value));
    if (sheets[i].shipId === 'ship_pelican') {
      assert.ok(peak <= 5 && sheets[i].stats.every((row) => row.value >= 3),
        `ship_pelican stays the flat mining all-rounder (peak ${peak})`);
    } else {
      assert.ok(sheets[i].stats.some((row) => row.value <= 3 && peak - row.value >= 3), `${sheets[i].shipId} has a real weakness`);
    }
  }
  for (const sheet of sheets) {
    assert.ok(sheet.stats.some((row) => row.value >= 5), `${sheet.shipId} starter has a peak`);
  }
});

test('the identity word follows the shape, never the scanner vocabulary', () => {
  const allowed = new Set([...BUILD_IDENTITIES.map((row) => row.label), 'All-Rounder']);
  const reserved = new Set(['Gunship', 'Generalist']);
  for (const shipDef of SHIPS) {
    const sheet = shipStatSheet({ shipId: shipDef.id });
    assert.ok(allowed.has(sheet.identity.label), `${shipDef.id} -> ${sheet.identity.label}`);
    assert.ok(!reserved.has(sheet.identity.label), 'the sheet does not reuse a scanner hull-role word');
  }
  const flatHigh = buildIdentityForStats(SHIP_STAT_DEFS.map((def) => ({ id: def.id, value: 8, tenths: 80 })));
  assert.equal(flatHigh.label, 'All-Rounder');
  assert.match(flatHigh.gloss, /every stat is high/i);
  const flatLow = buildIdentityForStats(SHIP_STAT_DEFS.map((def) => ({ id: def.id, value: 3, tenths: 30 })));
  assert.match(flatLow.gloss, /modest|nothing/i);
  const spiky = buildIdentityForStats(SHIP_STAT_DEFS.map((def) => ({
    id: def.id,
    value: def.id === 'firepower' ? 8 : (def.id === 'toughness' ? 9 : 3),
    tenths: def.id === 'firepower' ? 80 : (def.id === 'toughness' ? 90 : 30),
  })));
  assert.equal(spiky.label, 'Brawler', 'firepower + toughness reads as a Brawler');
  const wardenish = buildIdentityForStats([
    { id: 'firepower', value: 7, tenths: 70 },
    { id: 'toughness', value: 6, tenths: 60 },
    { id: 'speed', value: 2, tenths: 20 },
    { id: 'handling', value: 4, tenths: 40 },
    { id: 'power', value: 8, tenths: 80 },
    { id: 'muscle', value: 4, tenths: 40 },
  ], 'gunship');
  assert.equal(wardenish.label, 'Gunboat', 'the authored gunship class wins a two-point near-tie');
  const hawserish = buildIdentityForStats([
    { id: 'firepower', value: 4, tenths: 40 },
    { id: 'toughness', value: 5, tenths: 50 },
    { id: 'speed', value: 8, tenths: 80 },
    { id: 'handling', value: 2, tenths: 20 },
    { id: 'power', value: 5, tenths: 50 },
    { id: 'muscle', value: 7, tenths: 70 },
  ], 'tug');
  assert.equal(hawserish.label, 'Hauler', 'the authored tug class wins a two-point near-tie');
});

test('deltas are tenths of the same scale and the hover line shows the before and after', () => {
  const before = shipStatSheet({ shipId: 'ship_kestrel', fittings: [] });
  const after = shipStatSheet({ shipId: 'ship_kestrel', fittings: ['wpn_thermal_cooker'] });
  const rows = shipStatDelta(before, after);
  assert.equal(rows.length, 6);
  const firepower = rows.find((row) => row.id === 'firepower');
  assert.ok(firepower.delta > 0, 'the gun is a gain');
  assert.equal(firepower.tone, 'gain');
  for (const row of rows) {
    assert.equal(row.delta, row.afterTenths - row.beforeTenths);
    assert.equal(row.beforeValue, Math.max(1, Math.min(10, Math.round(row.beforeTenths / 10))));
    assert.equal(row.afterValue, Math.max(1, Math.min(10, Math.round(row.afterTenths / 10))));
  }
  assert.equal(shipStatDelta(null, after).length, 0);

  const synthetic = [{
    id: 'firepower',
    label: 'Firepower',
    meaning: 'Damage per second you can keep on a target.',
    beforeValue: 2,
    afterValue: 3,
    beforeTenths: 25,
    afterTenths: 27,
    delta: 2,
    tone: 'gain',
  }];
  const html = shipSheetHtml(before, { delta: synthetic });
  assert.match(html, /2\.5 \u2192 2\.7 \(\+0\.2\)/, 'the hover line prints the exact tenths before, after and the move');
  assert.match(html, /left:27%/, 'the ghost marker is drawn from afterTenths, so a 0.2 move shows');
});

test('a sub-whole delta never prints the same before and after number', () => {
  const mule = SHIP_BY_ID.get('ship_mule');
  const slots = buildSlotList(mule);
  const stripped = MODULES.find((def) => def.id === 'mod_thruster_stripped_s');
  const index = slotFor(mule, stripped);
  assert.ok(index >= 0, 'the Mule has an S thruster bay');
  const before = fitAt(slots, []);
  const after = fitAt(slots, [[index, stripped.id]]);
  const beforeSheet = shipStatSheet({ shipId: mule.id, fittings: before });
  const afterSheet = shipStatSheet({ shipId: mule.id, fittings: after });
  const handling = shipStatDelta(beforeSheet, afterSheet).find((row) => row.id === 'handling');
  assert.ok(handling && handling.delta < 0, 'the stripped RCS is a Handling loss');
  assert.equal(handling.beforeValue, handling.afterValue,
    'fixture: the whole-number bar does not move, which is the contradiction to catch');

  const html = shipSheetHtml(beforeSheet, { delta: shipStatDelta(beforeSheet, afterSheet) });
  const line = `${(handling.beforeTenths / 10).toFixed(1)} \u2192 ${(handling.afterTenths / 10).toFixed(1)} (${'\u2212'}${(Math.abs(handling.delta) / 10).toFixed(1)})`;
  assert.ok(html.includes(line), `the delta line prints exact tenths: ${line}`);
  assert.ok(html.includes(`Now ${(handling.afterTenths / 10).toFixed(1)} of 10`),
    'the aria text gives the exact after value');
  const rowStart = html.indexOf('data-sfs-stat="handling"');
  const rowEnd = html.indexOf('data-sfs-stat="power"');
  assert.ok(rowStart >= 0 && rowEnd > rowStart, 'the handling row is present');
  const shown = html.slice(rowStart, rowEnd).match(/class="sfs__delta[^"]*">([^<]+)</);
  assert.ok(shown, 'the delta markup is present');
  if (shown) {
    const [beforeWord, afterWord] = shown[1].split(' \u2192 ');
    assert.notEqual(beforeWord, afterWord, `a nonzero delta must not print ${beforeWord} -> ${afterWord}`);
  }
});

test('the sheet is honest to assistive tech and compact keeps its meaning line', () => {
  const sheet = shipStatSheet({ shipId: 'ship_kestrel' });
  const full = shipSheetHtml(sheet);
  assert.ok(!/role="button"/.test(full), 'a stat row is a focusable list item, not a fake button');
  assert.match(full, /tabindex="0"/, 'the dock sheet rows are focus stops');
  assert.match(full, /data-sfs-meaning aria-hidden="true"/, 'the meaning line is not a second live announcement');
  assert.ok(!/aria-live/.test(full), 'focusing a row does not double-announce through a live region');

  const compact = shipSheetHtml(sheet, { compact: true });
  assert.ok(!/tabindex=/.test(compact), 'New Game compact rows add no tab stops');
  assert.ok(!/role="button"/.test(compact));
  assert.match(compact, /data-sfs-meaning/, 'compact keeps the meaning line');
  assert.match(full, new RegExp(sheet.roleLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'the authored class sits beside the build word');
});

test('no raw engineering reading survives on the Shipworks or New Game surfaces', () => {
  const shipworks = readFileSync(new URL('../src/ui/station/screens/shipworks.js', import.meta.url), 'utf8');
  assert.ok(!/\$\{fmt\(moduleMass\)\} t modules/.test(shipworks), 'the side panel does not print module tonnes');
  assert.ok(!/power used ·/.test(shipworks), 'the side panel does not print a power-used fraction');
  assert.ok(!/variantBonusWords|sx-modrow__variant/.test(shipworks), 'a unique module row does not print raw stat percentages');
  const newGame = readFileSync(new URL('../src/ui/screens/newGame.js', import.meta.url), 'utf8');
  assert.ok(!/paintStarterStats|orr-ng-stat|lineWuPerS|STARTER_LINE_GLOSS/.test(newGame),
    'New Game does not draw the raw Mass/Thrust/Line arcs');
  assert.match(newGame, /railLabel/, 'the starter rail reads the sheet class + build word');
});

test('bindShipSheet wires pointer, focus and Details without a real DOM', () => {
  const sheet = shipStatSheet({ shipId: 'ship_kestrel' });
  const handlers = () => {
    const map = new Map();
    return {
      add(type, fn) { if (!map.has(type)) map.set(type, []); map.get(type).push(fn); },
      addEventListener(type, fn) { this.add(type, fn); },
      remove(type, fn) { map.set(type, (map.get(type) || []).filter((entry) => entry !== fn)); },
      removeEventListener(type, fn) { this.remove(type, fn); },
      emit(type, target) { for (const fn of map.get(type) || []) fn({ target }); },
      count(type) { return (map.get(type) || []).length; },
    };
  };
  const stats = sheet.stats.map((row) => ({
    attrs: { 'data-sfs-stat': row.id, 'data-sfs-stat-meaning': row.meaning },
    classList: { toggle() {} },
    closest(selector) { return selector === '[data-sfs-stat]' ? this : null; },
    getAttribute(key) { return this.attrs[key] ?? null; },
  }));
  const list = handlers();
  list.querySelector = (selector) => {
    const match = /data-sfs-stat="([^"]+)"/.exec(selector);
    return match ? stats.find((row) => row.attrs['data-sfs-stat'] === match[1]) || null : null;
  };
  list.querySelectorAll = () => stats;
  const meaning = { textContent: '' };
  const eng = {
    hidden: true,
    hasAttribute(key) { return key === 'hidden' ? this.hidden : false; },
    removeAttribute(key) { if (key === 'hidden') this.hidden = false; },
    setAttribute(key) { if (key === 'hidden') this.hidden = true; },
  };
  const details = handlers();
  details.setAttribute = (key, value) => { details.attrs = { ...(details.attrs || {}), [key]: value }; };
  const root = {
    attrs: { 'data-sfs-default': 'firepower' },
    getAttribute(key) { return this.attrs[key] ?? null; },
    querySelector(selector) {
      if (selector === '.sfs__stats') return list;
      if (selector === '[data-sfs-meaning]') return meaning;
      if (selector === '[data-sfs-details]') return details;
      if (selector === '[data-sfs-eng]') return eng;
      return null;
    },
  };

  const dispose = bindShipSheet(root);
  assert.equal(meaning.textContent, sheet.stats[0].meaning, 'binding starts on the default stat');
  const speed = stats.find((row) => row.attrs['data-sfs-stat'] === 'speed');
  list.emit('pointerover', speed);
  assert.equal(meaning.textContent, sheet.stats.find((row) => row.id === 'speed').meaning, 'hover moves the meaning line');
  list.emit('pointerleave', speed);
  assert.equal(meaning.textContent, sheet.stats[0].meaning, 'leaving restores the default');
  list.emit('focusin', speed);
  assert.equal(meaning.textContent, sheet.stats.find((row) => row.id === 'speed').meaning, 'focus moves the meaning line');

  details.emit('click');
  assert.equal(eng.hidden, false, 'Details opens the engineering block');
  assert.equal(details.attrs['aria-expanded'], 'true', 'Details announces expanded');
  details.emit('click');
  assert.equal(eng.hidden, true, 'Details closes the engineering block');
  assert.equal(details.attrs['aria-expanded'], 'false', 'Details announces collapsed');

  dispose();
  assert.equal(list.count('pointerover'), 0, 'dispose removes the pointer listener');
});

test('two mounted sheets get their own Details id', () => {
  const sheet = shipStatSheet({ shipId: 'ship_kestrel' });
  const first = shipSheetHtml(sheet);
  const second = shipSheetHtml(sheet);
  const firstId = /aria-controls="([^"]+)"/.exec(first)[1];
  const secondId = /aria-controls="([^"]+)"/.exec(second)[1];
  assert.notEqual(firstId, secondId, 'two sheets do not share one aria-controls target');
  assert.ok(first.includes(`id="${firstId}"`) && second.includes(`id="${secondId}"`));
});

test('the sheet sentence never repeats a stat name as its whole message', () => {
  for (const shipDef of SHIPS) {
    const sheet = shipStatSheet({ shipId: shipDef.id });
    const line = shipSheetSentence(sheet);
    assert.ok(line && line.length > 16, `${shipDef.id} has a sentence`);
    assert.ok(!/^(Firepower|Toughness|Speed|Handling|Endurance|Ram power)\.$/.test(line), 'not a naked stat name');
  }
});

test('fitting every catalog module at once never throws and stays on the scale', () => {
  const ids = MODULES.map((def) => def.id);
  for (const shipDef of SHIPS.slice(0, 6)) {
    for (const id of ids.slice(0, 12)) {
      const sheet = shipStatSheet({ shipId: shipDef.id, fittings: [id] });
      assert.ok(sheet, `${shipDef.id} + ${id}`);
      for (const row of sheet.stats) {
        assert.ok(row.value >= 1 && row.value <= 10);
      }
    }
  }
});
