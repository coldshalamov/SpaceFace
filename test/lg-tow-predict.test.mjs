// Row 278 LG-TOW-PREDICT — the fit screen predicts tow class before you pay (M2).
//
// ONE RATING. The value the fit screen predicts, the Ship Sheet prints as Muscle, and the
// capability band names a hull from are all `towClassMassFor`. The old version of this file also
// asserted a 1.5 s kernel window; that window is still a live measurement of the drive, but it is
// not a second rating and must not choose a different hull on the same screen.

import test from 'node:test';
import assert from 'node:assert/strict';

import { getDerivedStats } from '../src/systems/ships.js';
import {
  hasTowRating,
  heaviestHullWithin,
  shipCapabilityVerbs,
  towClassMassFor,
  withArticle,
} from '../src/systems/shipCapabilities.js';
import { handlingProfileForShip } from '../src/ui/panels/handlingProfile.js';
import { capabilityBandModel } from '../src/ui/ship/shipBandModels.js';
import { SHIPS } from '../src/data/ships.js';

const heaviestRosterHull = SHIPS.reduce((best, ship) => (ship.mass > best.mass ? ship : best));

test('predictions carry tow class off the live tow rating', () => {
  const profile = handlingProfileForShip('ship_kestrel', { fittings: [] });
  const derived = getDerivedStats('ship_kestrel', [], null);
  const expected = towClassMassFor(derived);
  assert.ok(Number.isFinite(profile.predictions.towClassMassT), 'towClassMassT is a number');
  assert.equal(profile.predictions.towClassMassT, Math.round(expected * 1000) / 1000);
});

test('every hull names the heaviest roster hull its printed rating covers', () => {
  let vowelCrest = false;
  for (const ship of SHIPS) {
    const derived = getDerivedStats(ship.id, [], null);
    const rating = towClassMassFor(derived);
    const verbs = shipCapabilityVerbs({ derived });
    const band = capabilityBandModel({ derived, state: {}, fittings: [] });
    const name = verbs.tow.hullName;
    const named = SHIPS.find((row) => row.id === verbs.tow.hullId);
    const expected = hasTowRating(derived) && rating > 0
      ? (rating + 1e-9 >= heaviestRosterHull.mass
        ? null
        : heaviestHullWithin(rating))
      : null;
    assert.equal((named && named.id) || null, (expected && expected.id) || null, `${ship.id} names its rating hull`);
    if (name) {
      assert.equal(verbs.tow.verb, `Can tow ${withArticle(name)}`);
      assert.equal(verbs.tow.hullId, named.id);
      assert.match(verbs.tow.why, /rated for/);
      assert.doesNotMatch(verbs.tow.why, /60 WU\/s/);
      assert.equal(band.lead.value, 'can tow', `${ship.id} band lead verb`);
      assert.equal(band.lead.word, withArticle(name), `${ship.id} band lead word`);
      if (/^[AEIOU]/i.test(name)) {
        vowelCrest = true;
        assert.match(verbs.tow.verb, /^Can tow an /);
      }
    } else if (verbs.tow.coversRoster) {
      assert.equal(verbs.tow.verb, 'Can tow anything on the roster');
      assert.ok(rating + 1e-9 >= heaviestRosterHull.mass);
      assert.equal(band.lead.value, 'can tow', `${ship.id} band lead verb`);
      assert.equal(band.lead.word, 'any hull', `${ship.id} band lead word`);
    } else if (!hasTowRating(derived)) {
      assert.equal(verbs.tow.verb, 'No Line load — this hull rams instead');
      assert.equal(verbs.tow.hasTowRating, false);
      assert.equal(band.lead.value, 'no Line load', `${ship.id} band lead verb`);
      assert.equal(band.lead.word, 'rams instead', `${ship.id} band lead word`);
    }
  }
  assert.equal(vowelCrest, true, 'a live fit names a vowel hull, so the article is on the screen');
  const hitchDerived = getDerivedStats('ship_kestrel', [], null);
  const hitchVerbs = shipCapabilityVerbs({ derived: hitchDerived });
  const hitchBand = capabilityBandModel({ derived: hitchDerived, state: {}, fittings: [] });
  assert.ok(hitchVerbs.tow.hullName, 'the Hitch names a hull');
  assert.equal(hitchBand.lead.value, 'can tow');
  assert.ok(hitchBand.lead.word.length > 0);
});
