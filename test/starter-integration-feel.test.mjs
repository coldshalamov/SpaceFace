// SR-04: the meeting the camera should keep in frame, and the first yard.
import assert from 'node:assert/strict';
import test from 'node:test';

import { STARTER_FIELD_ID, STARTER_FIELD_MACHINE, STARTER_FIELD_SECTOR_ID } from '../src/data/environmentalMachinery.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { zoneAt } from '../src/data/sectorZones.js';
import { chaseCompositionMotionScale } from '../src/render/camera.js';

test('reduced motion softens decorative chase bias, never an active attacker (fh2-feel-frame-08 new rule: the release-meeting lean is deleted — a throw tail is framed by the framing subject, not a chase bias)', () => {
  assert.equal(chaseCompositionMotionScale({ hasActiveAttacker: true }, true), 1);
  assert.equal(chaseCompositionMotionScale({ hasTetherFocus: true }, true), 0.35);
  assert.equal(chaseCompositionMotionScale({ hasReleaseFocus: false }, false), 1);
  assert.equal(chaseCompositionMotionScale({}, true), 0.35);
});

test('Helios starter yard: the claim cracker sits in the starter rocks, a short hop from the station', () => {
  const anchors = SECTOR_ANCHORS[STARTER_FIELD_SECTOR_ID];
  const station = anchors.stations.find((row) => row.id === 'station_helios');
  const field = anchors.fields.find((row) => row.id === STARTER_FIELD_ID);
  const cracker = STARTER_FIELD_MACHINE;
  assert.equal(cracker.sectorId, STARTER_FIELD_SECTOR_ID);
  assert.equal(cracker.id, 'helios_claim_cracker');
  const inside = Math.hypot(cracker.localPos.x - field.center.x, cracker.localPos.z - field.center.z);
  assert.ok(inside < field.clusterRadius, `cracker is inside the starter field (${inside} vs ${field.clusterRadius})`);
  const hop = Math.hypot(cracker.localPos.x - station.pos.x, cracker.localPos.z - station.pos.z);
  assert.ok(hop < 800, `cracker is a short hop from Helios station (${hop} WU)`);
  assert.ok(cracker.anvil.mass >= 1000, 'the anvil is heavy enough to swing around');
  const zone = zoneAt(STARTER_FIELD_SECTOR_ID, cracker.localPos.x, cracker.localPos.z);
  assert.equal(zone && zone.id, 'zone_helios_claim');
});
