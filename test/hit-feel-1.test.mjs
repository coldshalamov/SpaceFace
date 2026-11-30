import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { impactMaterialForTarget } from '../src/presentation/causalVfxGrammar.js';
import {
  impactForceScale,
  impactRadiusWU,
  impactSeverityForAmount,
} from '../src/render/vfx/impactFeel.js';
import { impactVoicePerformance } from '../src/audio/hitVoice.js';
import { addHazardBand, addPanelPlate, arenaMaterials } from '../src/render/arenaFinish.js';
import { createImpactRecord, writeImpactRecord } from '../src/render/combat/impactEventRecord.js';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';

const pulse = { family: 'plasma', variant: 'pulse-bolt', scale: 1 };
const autocannon = { family: 'kinetic', variant: 'autocannon', scale: 1 };
const concussion = { family: 'concussion', variant: 'concussion-slug', scale: 1 };

test('weapon class scales the same hit from pulse tick to autocannon knock to concussion thump', () => {
  const pulseForce = impactForceScale(12, pulse);
  const gunForce = impactForceScale(12, autocannon);
  const slamForce = impactForceScale(12, concussion);
  assert.ok(pulseForce < gunForce, `pulse ${pulseForce} must stay below autocannon ${gunForce}`);
  assert.ok(gunForce < slamForce, `autocannon ${gunForce} must stay below concussion ${slamForce}`);
  assert.ok(impactSeverityForAmount(12, pulse) < impactSeverityForAmount(12, autocannon));
  assert.ok(impactRadiusWU(8, 12, pulse) < impactRadiusWU(8, 12, concussion));
});

test('material identity comes from the struck body, not the weapon', () => {
  assert.equal(impactMaterialForTarget({ type: 'asteroid', data: { substance: 'ice' } }, 'hull'), 'ice');
  assert.equal(impactMaterialForTarget({ type: 'asteroid', data: { material: 'crystal' } }, 'hull'), 'ceramic');
  assert.equal(impactMaterialForTarget({ type: 'asteroid', data: { material: 'metal' } }, 'hull'), 'composite');
  assert.equal(impactMaterialForTarget({ type: 'ship', data: {} }, 'armor'), 'armor');
  assert.equal(impactMaterialForTarget({ type: 'ship', data: {} }, 'hull'), 'hull');
  assert.equal(impactMaterialForTarget({ type: 'ship', data: {} }, 'shield'), 'shield');
});

test('impact voice performance preserves material routing while scaling force', () => {
  const scratch = {};
  const pulseVoice = impactVoicePerformance({ weaponId: 'wpn_pulse_laser_m', amount: 8 }, { severity: 0.08 }, scratch);
  assert.equal(pulseVoice, scratch, 'caller-owned scratch is reused');
  const gunVoice = impactVoicePerformance({ weaponId: 'wpn_autocannon_m', amount: 20 }, { severity: 0.2 }, {});
  const slamVoice = impactVoicePerformance({ weaponId: 'wpn_concussion_cannon_m', amount: 45 }, { severity: 0.35 }, {});
  assert.ok(pulseVoice.gainScale < gunVoice.gainScale);
  assert.ok(gunVoice.gainScale < slamVoice.gainScale);
  assert.ok(slamVoice.rateScale < gunVoice.rateScale);
  assert.ok(gunVoice.rateScale < pulseVoice.rateScale);
});

test('arena trim uses the decal-depth materials without depth-shifting prop bodies', () => {
  const mats = arenaMaterials();
  assert.equal(mats.hazard.polygonOffset, false);
  assert.equal(mats.mid.polygonOffset, false);
  assert.equal(mats.hazardTrim.polygonOffset, true);
  assert.equal(mats.panelTrim.polygonOffset, true);
  assert.ok(mats.hazardTrim.polygonOffsetFactor < 0);
  assert.ok(mats.panelTrim.polygonOffsetFactor < 0);

  const group = new THREE.Group();
  const band = addHazardBand(group);
  const plate = addPanelPlate(group);
  assert.equal(band.material, mats.hazardTrim);
  assert.equal(plate.material, mats.panelTrim);
});

test('impact records are rewritten in their pooled slot without replacing the object', () => {
  const rec = createImpactRecord();
  const first = writeImpactRecord(rec, 1, 0.2, 2, 1, 0, 0, true, 0.2, 'rock', 2, 10, 4, 0, 5, 7, 'a', 'pinprick');
  const second = writeImpactRecord(rec, 3, 0.2, 4, 0, 0, 1, true, 0.4, 'ice', 3, 11, 0, 0, 0, 8, 'b', 'fracture');
  assert.equal(first, rec);
  assert.equal(second, rec);
  assert.equal(rec.x, 3);
  assert.equal(rec.z, 4);
  assert.equal(rec.materialId, 'ice');
  assert.equal(rec.eventClass, 'fracture');
});


test('foundry pillar caps stand physically proud instead of sharing a coplanar top', () => {
  const rows = buildFoundryLevelRows().blocks;
  const bodies = rows.filter((r) => r[3] === 44 && r[5] === 44);
  assert.ok(bodies.length >= 10, 'the generated hall contains structural pillars');
  let capped = 0;
  for (const body of bodies) {
    const cap = rows.find((r) => r[0] === body[0] && r[2] === body[2] && r[3] === 52 && r[5] === 52);
    assert.ok(cap, 'pillar body has its cap');
    const bodyTop = body[1] + body[4] / 2;
    const capTop = cap[1] + cap[4] / 2;
    assert.ok(capTop > bodyTop, `cap top ${capTop} must clear body top ${bodyTop}`);
    capped += 1;
  }
  assert.equal(capped, bodies.length);
});
