import test from 'node:test';
import assert from 'node:assert/strict';

import { SECTORS } from '../src/data/sectors.js';
import { resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { buildPostcard } from '../src/ui/sectorPostcard.js';
import { velocityBandDrive, resolveVelocityBand, VELOCITY_BAND } from '../src/render/velocityLanguage.js';

const CERES = SECTORS.find((sector) => sector.id === 'sector_ceres_belt');

test('the first Ceres arrival carries a framed destination body, a name card, and live traffic', () => {
  const profile = resolveSectorVisualProfile({ id: 'sector_ceres_belt' });
  assert.equal(profile.id, 'ceres_belt');
  const hero = profile.background.composition.signatureHero;
  assert.ok(hero, 'Ceres has its dwarf-planet vista rather than a generic empty sky');
  assert.equal(hero.kind, 'planet');
  assert.equal(hero.type, 'rocky');
  assert.ok(hero.frac >= 0.09, 'the body is large enough to read on arrival');
  assert.ok(Math.abs(hero.screenNdc[0]) <= 0.6 && Math.abs(hero.screenNdc[1]) <= 0.6,
    'the vista is composed inside the first frame, not off-camera');

  const card = buildPostcard({ ui: { marketNews: { log: [] } }, missions: { active: [] } }, 'sector_ceres_belt');
  assert.equal(card.name, 'Ceres Belt');
  assert.ok(card.wayOfLife || card.nextAction, 'the arrival card names what the destination is for');

  assert.ok(CERES.trafficPerMin >= 6, `destination traffic is present (${CERES.trafficPerMin}/min)`);
  const inboundGate = CERES.gates.find((gate) => gate.to === 'sector_helios_prime');
  const flare = CERES.pois.find((poi) => poi.id === 'poi_ceres_flare_rack');
  assert.ok(inboundGate && flare, 'the Helios arrival leg has its authored first light');
  assert.ok(Math.hypot(flare.pos.x - inboundGate.pos.x, flare.pos.z - inboundGate.pos.z) < 2200,
    'the first light is on the arrival approach');
});

test('cruise-speed readability joins world parallax and smear without losing the wake', () => {
  const combatMax = 100;
  const slow = velocityBandDrive(30, combatMax, false, false, true);
  assert.equal(slow.count, 0, 'precision maneuvering stays quiet');

  const cruise = velocityBandDrive(320, combatMax, false, false, true);
  assert.equal(resolveVelocityBand(3.2), VELOCITY_BAND.HIGH);
  assert.ok(cruise.count >= 30, 'the luminous wake remains present at cruise');
  assert.ok(cruise.lenScale > 2.5, 'the wake is long enough to read direction');
  assert.ok(cruise.parallaxGain > 0, 'world-space parallax joins high cruise');
  assert.ok(cruise.smear > 0, 'subtle background streaking joins high cruise');
  assert.ok(cruise.targetOpacity <= 0.48, 'the cues stay bounded and subtle');

  const reduced = velocityBandDrive(320, combatMax, false, true, true);
  assert.ok(reduced.parallaxGain < cruise.parallaxGain);
  assert.ok(reduced.smear < cruise.smear);
});
