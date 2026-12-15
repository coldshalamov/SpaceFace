// P1 — one tow law on one screen.
//
// The Ship Sheet's Muscle bar is Ram power (ram weight with the tow rating as a factor —
// `ship-stats.test.mjs` pins that formula), so the tow rating the sheet itself prints is
// `detail.towClass`. The capability band must name a hull from that same rating — the heaviest
// roster hull at or under it — and the tow doors must open at exactly that rating. A band or a
// door that read a second tow law could contradict the sheet beside it (a higher printed
// rating naming a lighter hull, or a door refusing what the sheet says the line can take),
// which is the defect this file locks out. This replaces the file's older premise that the
// Muscle raw IS the tow rating, which the Ram-power redesign retired; ROUTE-TOW-2 updates the
// premise and pins the tug tier (empty Hawser ~284 t) on the same one rating.

import test from 'node:test';
import assert from 'node:assert/strict';

import { SHIPS } from '../src/data/ships.js';
import { getDerivedStats } from '../src/systems/ships.js';
import {
  dryTowClassMassFor,
  hasTowRating,
  revisitDoorState,
  towClassMassFor,
} from '../src/systems/shipCapabilities.js';
import { capabilityBandModel } from '../src/ui/ship/shipBandModels.js';
import { shipStatSheet } from '../src/ui/ship/shipStats.js';

const SHIP_BY_NAME = new Map(SHIPS.map((ship) => [ship.name, ship]));

function sheetFor(shipId, player = null) {
  return shipStatSheet({ shipId, fittings: [], player });
}

/** The tow rating the sheet prints for this fit, in tonnes (detail.towClass). */
function towRatingOf(sheet) {
  return sheet.detail.towClass;
}

/** The roster mass the band's lead names; Infinity for "any hull", 0 for "none in reach". */
function leadMassFor(sheet) {
  const derived = getDerivedStats(sheet.shipId, [], null);
  const model = capabilityBandModel({ derived, state: {}, fittings: [] });
  return {
    lead: model.lead,
    mass: leadMassFrom(model.lead),
  };
}

function leadMassFrom(lead) {
  if (!lead) return 0;
  if (lead.value === 'no Line load') return null;
  if (lead.word === 'any hull') return Infinity;
  if (lead.word === 'too loaded' || lead.value === 'no hull') return 0;
  const name = String(lead.word || '').replace(/^(an? )/i, '');
  const hull = SHIP_BY_NAME.get(name);
  return hull ? Number(hull.mass) : null;
}

test('Atlas and Hawser: the higher tow rating names the heavier hull', () => {
  const atlas = sheetFor('ship_atlas');
  const hawser = sheetFor('ship_hawser');
  assert.ok(towRatingOf(hawser) > towRatingOf(atlas),
    `the tug out-tows the heavy hauler (${towRatingOf(hawser)} vs ${towRatingOf(atlas)})`);
  assert.ok(towRatingOf(hawser) >= 260,
    `the empty tug clears its authored 260 t doors (${towRatingOf(hawser)} t printed)`);
  const atlasLead = leadMassFor(atlas);
  const hawserLead = leadMassFor(hawser);
  assert.ok(atlasLead.mass != null && hawserLead.mass != null, 'both rated hulls name a lead');
  assert.ok(hawserLead.mass > atlasLead.mass,
    `Hawser tow ${towRatingOf(hawser)} names ${hawserLead.mass} t, Atlas tow ${towRatingOf(atlas)} names ${atlasLead.mass} t`);
});

test('Mule against Ironback: a rated hull names a tow, an unrated hull says it rams', () => {
  const mule = sheetFor('ship_mule');
  const ironback = sheetFor('ship_ironback');
  assert.ok(towRatingOf(mule) > towRatingOf(ironback),
    `the Mule prints a tow rating, the Ironback prints none (${towRatingOf(mule)} vs ${towRatingOf(ironback)})`);
  const muleLead = leadMassFor(mule);
  const ironbackLead = leadMassFor(ironback);
  assert.ok(muleLead.mass > 0, 'the Mule has a real Line load');
  assert.equal(ironbackLead.lead.value, 'no Line load');
  assert.equal(ironbackLead.lead.word, 'rams instead');
  assert.doesNotMatch(ironbackLead.lead.why, /too loaded/i);
  assert.equal(hasTowRating(getDerivedStats('ship_ironback', [], null)), false);
});

test('every roster pair with a rating keeps printed tow rank and band lead rank in step', () => {
  const rated = SHIPS.map((ship) => ({
    ship,
    sheet: sheetFor(ship.id),
    derived: getDerivedStats(ship.id, [], null),
    lead: leadMassFor(sheetFor(ship.id)),
  })).filter((row) => hasTowRating(row.derived) && towRatingOf(row.sheet) > 0);
  assert.ok(rated.length >= 2, 'the roster has rated hulls to compare');

  for (const row of rated) {
    const rating = towClassMassFor(row.derived);
    assert.ok(Math.abs(towRatingOf(row.sheet) - rating) < 0.06,
      `${row.ship.id} printed tow ${towRatingOf(row.sheet)} is the tow rating ${rating}`);
    assert.ok(row.lead.mass == null || row.lead.mass === 0 || row.lead.mass === Infinity
      || row.lead.mass <= towRatingOf(row.sheet) + 1e-9,
      `${row.ship.id} names ${row.lead.mass} t against a ${towRatingOf(row.sheet)} t rating`);
    // The doors read the same rating: open at the rating, shut one tonne above it.
    assert.equal(revisitDoorState({ derived: row.derived }, { kind: 'tow', massT: rating }).ready, true,
      `${row.ship.id} door opens at its printed rating ${rating}`);
    assert.equal(revisitDoorState({ derived: row.derived }, { kind: 'tow', massT: rating + 1 }).ready, false,
      `${row.ship.id} door shuts above its printed rating ${rating}`);
  }

  for (let i = 0; i < rated.length; i += 1) {
    for (let j = i + 1; j < rated.length; j += 1) {
      const a = rated[i];
      const b = rated[j];
      const ratingA = towClassMassFor(a.derived);
      const ratingB = towClassMassFor(b.derived);
      if (Math.abs(ratingA - ratingB) < 1e-9) {
        assert.equal(a.lead.mass, b.lead.mass,
          `${a.ship.id} and ${b.ship.id} share a rating and must name the same class of hull`);
      } else if (ratingA > ratingB) {
        assert.ok(a.lead.mass >= b.lead.mass,
          `${a.ship.id} (${ratingA} t -> ${a.lead.mass}) must not name a lighter hull than ${b.ship.id} (${ratingB} t -> ${b.lead.mass})`);
      } else {
        assert.ok(b.lead.mass >= a.lead.mass,
          `${b.ship.id} (${ratingB} t -> ${b.lead.mass}) must not name a lighter hull than ${a.ship.id} (${ratingA} t -> ${a.lead.mass})`);
      }
    }
  }
});

test('hasTowRating reads the dry load factor, so a full hold cannot erase the rating', () => {
  for (const shipId of ['ship_atlas', 'ship_mule', 'ship_hawser']) {
    const dry = getDerivedStats(shipId, [], { cargo: { usedMass: 0 } });
    const loaded = getDerivedStats(shipId, [], { cargo: { usedMass: 600 } });
    assert.equal(hasTowRating(dry), true, `${shipId} has a dry rating`);
    assert.equal(hasTowRating(loaded), true, `${shipId} keeps its rating with a full hold`);
    // The dry figure is reconstructed from the live profile (`towRatedForce`), so its exact
    // value moves with the load-factor normalization; the hull's rated verdict must not.
    assert.ok(dryTowClassMassFor(dry) > 0 && dryTowClassMassFor(loaded) > 0,
      `${shipId} dry rating is not erased by cargo (dry ${dryTowClassMassFor(dry).toFixed(1)} t, loaded ${dryTowClassMassFor(loaded).toFixed(1)} t)`);
    assert.equal(towClassMassFor(loaded), 0, `${shipId} cannot spend the rating while overloaded`);
  }
});
