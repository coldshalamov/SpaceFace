// The VFX kit and Shove (2026-11-20 VFX rebuild). The rule: a power is LIGHT, MATTER and a FRONT
// that reaches the field's true edge — never semi-opaque cloth ribbons hugging the hull. Energy
// draws additive or premultiplied (it adds light), and the effect's timing has a frame-0 peak.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, shoveFrontDelay, SHOVE_FRONT_S, POWER_FIELD_MAX_RADIUS } from '../src/render/vfx/kit/powerFx.js';
import { showFieldContacts } from '../src/render/vfx/kit/powerVisualShared.js';
import { SparkField, sparkSpec, SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { ShockShell } from '../src/render/vfx/kit/shockShell.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';

function host() {
  const calls = { light: [], distortion: [], retained: new Map() };
  return {
    calls,
    foundryDeck: true,
    setPowerLight(key, source) {
      let record = calls.retained.get(key);
      if (!record) { record = {}; calls.retained.set(key, record); calls.light.push(record); }
      Object.assign(record, { pos: { x: source.x, z: source.z }, color: source.color,
        peak: source.intensity, dist: source.radius });
      return true;
    },
    releasePowerLight(key) { calls.retained.delete(key); },
    toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
    flashLight: (pos, color, peak, decay, dist) => { calls.light.push({ pos, color, peak, decay, dist }); return true; },
    distortion: (spec) => { calls.distortion.push(spec); },
  };
}
function state(extra = {}) {
  return { tick: 60, simTime: 1, playerId: 1, settings: { video: {}, accessibility: {} }, fields: { active: [] }, entityList: [], ...extra };
}
// FX-30 seam: one accepted field-sample packet, the same shape the sim publishes on
// fields:contacts and vfx.js forwards to showFieldContacts. Bodies carry the life the
// packet is checked against (occupantGeneration), as the row tests assert.
function accepted(fx, s, fieldId, kind, body, dx, dz) {
  showFieldContacts(fx, s, { tick: s.tick, contacts: [{ fieldId, kind, targetId: body.id,
    generation: body.occupantGeneration, dx, dz }] });
}

test('kit energy adds light: sparks are premultiplied (ONE, ONE_MINUS_SRC_ALPHA), fronts additive — never normal-blended cloth', () => {
  const sparks = new SparkField(new THREE.Scene(), { capacity: 8 });
  const shells = new ShockShell(new THREE.Scene(), { capacity: 4 });
  assert.equal(sparks.material.blending, THREE.CustomBlending);
  assert.equal(sparks.material.blendSrc, THREE.OneFactor);
  assert.equal(sparks.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.equal(shells.material.blending, THREE.CustomBlending);
  assert.equal(shells.material.blendSrc, THREE.OneFactor, 'fronts add their full colour (not scaled by a zero alpha)');
  assert.equal(shells.material.blendDst, THREE.OneFactor);
  assert.equal(sparks.material.depthWrite, false);
  sparks.dispose(); shells.dispose();
});

test('Shove casts a ring-free front to the TRUE field edge with a frame-0 peak, sparks, kicked dust and one light (no rings around things, owner 2026-11-23)', () => {
  const h = host();
  const fx = new PowerFx(new THREE.Scene(), h);
  const s = state();
  fx.update(0, s);
  fx.onFieldDeployed({ fieldId: 'f1', kind: 'repulsor', center: { x: 50, z: -20 }, radius: 170 }, s);
  assert.equal(fx.stats.casts, 1);
  assert.equal(fx.stats.shells, 0, 'no rings around things, owner 2026-11-23');
  assert.equal(fx.stats.particles, 0, 'FX-30: an empty cast sheds no speculative deck dust — material comes only from accepted contact packets');
  assert.equal(h.calls.light.length, 1, 'one HeroLight per cast');
  assert.ok(h.calls.light[0].peak >= 8, 'the cast spike is a real flash, not a glow');
  assert.equal(h.calls.distortion.length, 3);
  assert.ok(h.calls.distortion.every(front => front.mode === 2 && front.arcSpan < Math.PI));
  assert.equal(h.calls.light[0].color, '#ffd9a0');
  for (let i = 0; i < fx.sparks.highWater; i++) assert.notEqual(fx.sparks.attrs[3].getW(i), SPARK_SHAPE.GLOW);
  fx.dispose();
});

test('a body streaks on an accepted Shove sample — never on a bare velocity change — with the front on the 0.35 s force clock', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const rock = { id: 7, type: 'asteroid', alive: true, occupantGeneration: 3, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 10 };
  const s = state({ entityList: [rock], entities: new Map([[7, rock]]) });
  fx.update(0, s);
  fx.onFieldDeployed({ fieldId: 'f2', kind: 'repulsor', center: { x: 0, z: 0 }, radius: 170 }, s);
  s.fields.active = [{ id: 'f2', kind: 'repulsor', center: { x: 0, z: 0 }, radius: 170 }];
  const before = fx.stats.particles;
  s.simTime += 1 / 60; s.tick++; fx.update(1 / 60, s);
  assert.equal(fx.stats.particles, before, 'a stationary body does not receive a fabricated hit');
  // FX-30 clause 1 retires velocity inference: the old rule drew streaks from the body's
  // velocity change alone. Material now follows only accepted samples, so the bare change
  // below must draw nothing.
  rock.vel.x = 90;
  s.simTime += 1 / 60; s.tick++; fx.update(1 / 60, s);
  assert.equal(fx.stats.particles, before, 'FX-30 clause 1: a mere velocity change with no accepted sample draws no streak');
  const at = fx.stats.particles;
  accepted(fx, s, 'f2', 'repulsor', rock, 90, 0);
  assert.equal(fx.stats.particles - at, 2, 'both surface streaks follow the accepted outward sample');
  const V = fx.sparks.attrs[1];
  assert.ok(V.getX(at) > 0 && V.getZ(at) === 0, 'the streaks travel along the accepted impulse');
  accepted(fx, s, 'f2', 'repulsor', rock, 90, 0);
  assert.equal(fx.stats.particles - at, 2, 'replaying the same sample step cannot strike twice');
  assert.equal(shoveFrontDelay(85, 170), 0.175);
  assert.equal(shoveFrontDelay(170, 170), SHOVE_FRONT_S);
  fx.dispose();
});

test('arena machinery repulsors are not casts and draw no floor circles (no rings around things, owner 2026-11-23)', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const s = state();
  fx.onFieldDeployed({ fieldId: 'arena', kind: 'repulsor', center: { x: 0, z: 0 }, radius: POWER_FIELD_MAX_RADIUS + 140, planted: true }, s);
  assert.equal(fx.stats.casts, 0);
  s.fields.active = [{ id: 'arena', kind: 'repulsor', center: { x: 0, z: 0 }, radius: 360 }];
  fx.update(0.016, s);
  assert.equal(fx.shells.held.size, 0, 'no rings around things, owner 2026-11-23');
  assert.ok(fx.stats.particles > 0, 'planted repulsor emits directional flow sparks instead of a ring');
  s.fields.active = [];
  s.simTime += 0.016; fx.update(0.016, s);
  assert.equal(fx.shells.held.size, 0);
  fx.dispose();
});

test('Shove no longer draws cloth: the field presenter emits no ribbons for a repulsor', () => {
  const owner = new FieldForcePresentation(new THREE.Scene());
  const s = { simTime: 0, settings: { video: {}, accessibility: {} }, massSeed: null,
    fields: { active: [{ id: 'r', kind: 'repulsor', center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 170, engaged: false }] } };
  owner.update(0, s); s.simTime = 0.5; owner.update(0.5, s);
  assert.equal(owner.stats.active, 1, 'the field is still tracked (its light and lifecycle stay)');
  assert.equal(owner.batch.count, 0, 'but no folded cloth surface is drawn for it');
  owner.dispose();
});

test('origin rebase moves live particles and echoes together', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const body = { id: 11, type: 'ship', alive: true, occupantGeneration: 1, pos: { x: 20, z: 10 }, vel: { x: 0, z: 0 }, radius: 8 };
  const s = state({ entityList: [body], entities: new Map([[11, body]]) });
  fx.onFieldDeployed({ fieldId: 'f3', kind: 'repulsor', center: { x: 10, z: 10 }, radius: 120 }, s);
  // FX-30: live particles exist only from accepted samples now (the speculative deck
  // births that used to seed this fixture are deleted), so strike one first.
  accepted(fx, s, 'f3', 'repulsor', body, 40, 0);
  assert.equal(fx.stats.particles, 2, 'one accepted sample, one stroke pair live in the pool');
  const x0 = fx.sparks.attrs[0].getX(0);
  fx.reproject(-500, 250);
  assert.equal(fx.sparks.attrs[0].getX(0), x0 - 500);
  assert.equal(fx.echoes.get('f3').x, 10 - 500);
  fx.dispose();
});

test('reduced motion drops the refraction punch and stills accepted streaks (FX-30: no speculative matter left to halve)', () => {
  // The old rule halved the speculative deck dust (64 births full, 16 reduced). FX-30
  // clause 3 deletes those births, so both arms now receive the same accepted sample and
  // reduced motion shows as stillness in the streaks, not as a smaller count.
  const fullBody = { id: 21, type: 'ship', alive: true, occupantGeneration: 1, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 10 };
  const fullState = state({ entityList: [fullBody], entities: new Map([[21, fullBody]]) });
  const full = new PowerFx(new THREE.Scene(), host());
  full.onFieldDeployed({ fieldId: 'a', kind: 'repulsor', center: { x: 0, z: 0 }, radius: 170 }, fullState);
  accepted(full, fullState, 'a', 'repulsor', fullBody, 60, 0);
  const h = host();
  const calmBody = { id: 22, type: 'ship', alive: true, occupantGeneration: 1, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 10 };
  const calmState = state({ entityList: [calmBody], entities: new Map([[22, calmBody]]),
    settings: { video: { motionReduce: true }, accessibility: {} } });
  const calm = new PowerFx(new THREE.Scene(), h);
  calm.onFieldDeployed({ fieldId: 'b', kind: 'repulsor', center: { x: 0, z: 0 }, radius: 170 }, calmState);
  accepted(calm, calmState, 'b', 'repulsor', calmBody, 60, 0);
  assert.equal(full.stats.particles, 2, 'one accepted sample, one stroke pair');
  assert.equal(calm.stats.particles, full.stats.particles,
    'FX-30: accepted matter is receipt-driven, so reduced motion no longer halves a count');
  assert.ok(full.sparks.attrs[1].getX(0) > 0, 'full motion: the accepted streaks travel');
  assert.equal(calm.sparks.attrs[1].getX(0), 0, 'reduced motion: the same accepted streaks are still');
  assert.equal(calm.sparks.attrs[1].getZ(0), 0);
  assert.equal(h.calls.distortion.length, 0, 'reduced motion still drops the refraction punch');
  full.dispose(); calm.dispose();
});

test('Pull sustains sheet intake on empty space and drains the last arc on release, with no contracting rings (no rings around things, owner 2026-11-23)', () => {
  const h = host();
  const fx = new PowerFx(new THREE.Scene(), h);
  const s = state();
  fx.update(0, s);
  fx.onFieldDeployed({ fieldId: 'w1', kind: 'well', center: { x: 0, z: 0 }, radius: 190 }, s);
  s.fields.active = [{ id: 'w1', kind: 'well', center: { x: 0, z: 0 }, radius: 190 }];
  s.simTime += 1 / 60; s.tick++; fx.update(1 / 60, s);
  assert.equal(fx.stats.shells, 0, 'no rings around things, owner 2026-11-23');
  // The old rule admitted sixteen inward spiral motes per 0.2 s as speculative matter.
  // FX-30 clauses 2-3 retire cast-well motes: with no accepted samples the well sheds no
  // particles, and the inward current lives in the ACCRETION sheets' advection instead.
  assert.equal(fx.sparks.emitted, 0, 'FX-30: an empty cast well emits no mote matter without accepted samples');
  assert.equal(fx.sheets.sustainedCursor, 5, 'four intake streams and the throat draw on empty space');
  assert.equal(h.calls.light.length, 1);
  s.fields.active = [{ id: 'w1', kind: 'well', center: { x: 0, z: 0 }, radius: 190 }];
  for (let i = 0; i < 40; i++) { s.simTime += 0.05; fx.update(0.05, s); }
  assert.equal(fx.wells.size, 1, 'sustained while the field lives');
  s.fields.active = [];
  s.simTime += 0.05; fx.update(0.05, s);
  assert.equal(fx.wells.size, 1, 'the removed field retains only its 0.2 s implosion light');
  assert.equal(fx.sheets.sustainedCursor, 5, 'the draining intake keeps drawing its last arc while it contracts');
  for (let i = 0; i < 5; i++) { s.simTime += 0.05; s.tick += 3; fx.update(0.05, s); }
  assert.equal(fx.wells.size, 0, 'the release light retires after 0.2 s');
  assert.equal(fx.sheets.sustainedCursor, 0, 'no sheets survive the drained well');
  fx.dispose();
});

test('Bomb has a brief ignition, cooling fire, momentum carrying debris and one room light', () => {
  const h = host();
  const fx = new PowerFx(new THREE.Scene(), h);
  fx.update(0, state());
  fx.bomb(0, 0, 30, 'c1');
  const C1 = fx.sparks.attrs[4];
  let soot = 0;
  let light = 0;
  for (let i = 0; i < fx.sparks.highWater; i++) { if (C1.getW(i) >= 0.8) soot++; else if (C1.getW(i) <= 0.2) light++; }
  assert.ok(soot >= 8, 'dark soot that darkens what is behind it (alpha matter)');
  assert.ok(light >= 60, 'additive fire, sparks and embers');
  let flash = false; let scorch = false;
  for (let i = 0; i < fx.sparks.highWater; i++) {
    const life = fx.sparks.attrs[1].getW(i);
    if (life <= 0.12 && fx.sparks.attrs[3].getX(i) >= 12) flash = true;
  }
  for (let i = 0; i < fx.sheets.capacity; i++) {
    if (fx.sheets.arrays[3][i * 4 + 3] === SHEET_KIND.HEAT_SHIMMER && fx.sheets.arrays[1][i * 4 + 3] === 6) scorch = true;
  }
  assert.ok(flash, 'a compact ignition spark lasts no longer than 75 ms');
  assert.ok(scorch, 'a scorch mark that lingers on the deck for seconds');
  assert.equal(h.calls.light.length, 1);
  assert.ok(h.calls.light[0].dist >= 100, 'the flash lights the room, not a 20 WU dot');
  fx.dispose();
});

test('the hose and the cannon look as different as they play: pin-pricks vs a wallop with a ring', () => {
  const h = host();
  const fx = new PowerFx(new THREE.Scene(), h);
  fx.update(0, state());
  fx.gunImpact('hose', 0, 0, 1, 0, false, false);
  const hose = fx.stats.particles;
  assert.ok(hose <= 6, `a hose round is a fizz (${hose} particles)`);
  assert.equal(fx.stats.shells, 0);
  assert.equal(h.calls.light.length, 0, 'no light per hose round');
  fx.gunImpact('thump', 0, 0, 1, 0, false, false);
  assert.ok(fx.stats.particles - hose >= 30, 'the cannon throws a real burst');
  assert.equal(h.calls.light.length, 0, 'the hit receipt owns the contact light; the kit adds the ring, sparks and chips');
  fx.dispose();
});

test('Pin on a body: a bolt travels the real path, and a taut cable is redrawn from the body to its stake', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const body = { id: 9, type: 'ship', alive: true, pos: { x: 100, z: 0 }, radius: 10 };
  const s = state({ entities: new Map([[9, body]]), massSeedStakes: { list: [] } });
  fx.update(0, s);
  // As massSeed sends it: startAt is when the bolt lands, endAt when the four-second hold ends.
  fx.stakeCast({ targetId: 9, from: { x: 0, z: 0 }, to: { x: 100, z: 0 }, startAt: 1.11, endAt: 5.11 }, s);
  const A = fx.sparks.attrs[0];
  let last = 0;
  for (let i = 0; i < fx.sparks.highWater; i++) last = Math.max(last, A.getW(i));
  assert.ok(Math.abs(last - (fx.time + 0.11)) < 1e-4, 'the bolt head reaches the body when the sim says it lands');
  fx.staked({ targetId: 9, pos: { x: 100, z: 40 } }, s);
  s.massSeedStakes.list = [{ targetId: 9, pos: { x: 100, z: 40 }, started: true }];
  s.simTime += 0.016; fx.update(0.016, s);
  // The held cable is a sheet on the hull, not a burst of grains (0e22b7fab8).
  const kinds = fx.sheets.arrays[3];
  assert.ok(Array.from({ length: fx.sheets.sustainedCursor }, (_, i) => kinds[i * 4 + 3]).includes(SHEET_KIND.TENSION_CABLE),
    'the cable is drawn between the body and the stake point');
  fx.dispose();
});

test('Plow: two prongs arc to each captured rock and launch reuses one light', () => {
  const h = host();
  const fx = new PowerFx(new THREE.Scene(), h);
  const me = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 10, rot: 0 };
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 60, z: 10 }, radius: 8 };
  const s = state({ entities: new Map([[1, me], [5, rock]]), entityList: [me, rock] });
  // A player-owned cone is required: environmental cones are deliberately excluded from the player Plow.
  s.fields.active = [{ id: 'cone', kind: 'cone', center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 260, halfAngleRad: 0.56, ownerId: 1 }];
  s.fields.plow = { held: [{ id: 5, f: 60, l: 10 }] };
  fx.update(0.016, s);
  assert.equal(fx.shells.held.size, 0, 'no concentric arcs or per-rock rings, owner 2026-11-23');
  assert.equal(fx.stats.plowArcSegments, 8, 'two prongs each carry four tight arc segments');
  assert.equal(fx.sheets.sustainedCursor, 11, 'two prong markers, one open leading edge, and eight body arc segments');
  assert.equal(fx._powerLights.size, 1);
  s.fields.plow.held = []; s.fields.active = [];
  s.simTime += 0.016; fx.update(0.016, s);
  assert.equal(fx.shells.held.size, 0);
  const beforeLaunch = fx.stats.particles;
  fx.plowLaunched({ count: 1, ids: [5], dir: { x: 1, z: 0 }, speed: 180, energisedUntil: s.simTime + 2 }, s);
  assert.equal(fx._powerLights.size, 1, 'launch refreshes the retained source at the bow');
  assert.equal(fx.stats.particles - beforeLaunch, 2, 'release kicks two pooled streaks off each load');
  fx.dispose();
});

test('enemy tells by job: a Burst dart draws a dive lane that grows; a Reach sniper a line to its target', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const me = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 10 };
  const dart = { id: 2, type: 'ship', alive: true, pos: { x: 200, z: 0 }, radius: 6, rot: Math.PI, data: { enemyTypeId: 'detonator_dart' } };
  const sniper = { id: 3, type: 'ship', alive: true, pos: { x: 0, z: 300 }, radius: 8, data: { enemyTypeId: 'lancer_sniper' } };
  const s = state({ entities: new Map([[1, me], [2, dart], [3, sniper]]) });
  fx.update(0, s);
  fx.telegraph({ entityId: 2, targetId: 1, durationTicks: 60 }, s);
  fx.telegraph({ entityId: 3, targetId: 1, durationTicks: 90 }, s);
  assert.equal(fx.tells.size, 2);
  const before = fx.stats.particles;
  s.simTime += 0.5; fx.update(0.5, s);
  assert.ok(fx.stats.particles - before >= 8, 'both lanes are drawn this frame');
  for (let i = 0; i < 20; i++) { s.simTime += 0.1; fx.update(0.1, s); }
  assert.equal(fx.tells.size, 0, 'tells end with their wind-up');
  fx.dispose();
});

test('split guns hit with their own grammar, not the autocannon look', () => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const s = state(); fx.update(0, s);
  for (const id of ['wpn_bank_stream_m', 'wpn_disc_launcher_m', 'wpn_glaive_s', 'wpn_singularity_mortar_m', 'wpn_debris_orbit_s', 'wpn_tumbler_m']) {
    assert.equal(fx._signatureImpact(id, 0, 0, 1, 0, false, null), true, id + ' has a signature hit');
  }
  assert.equal(fx._signatureImpact('wpn_autocannon_s', 0, 0, 1, 0, false, null), false);
  // The mortar pops a short beat after its pull.
  const before = fx.stats.particles;
  for (let i = 0; i < 6; i++) { s.simTime += 0.1; fx.update(0.1, s); }
  assert.ok(fx.stats.particles > before, 'the mortar pull ends in a pop');
  // No rings around things (owner 2026-11-23): tells, level-up, node pick, pin, and thump emit zero ShockShell rings.
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 10, rot: 0 };
  const s2 = state({ entities: new Map([[1, player]]), entityList: [player] });
  fx.telegraph({ entityId: 1, targetId: 1, phase: 'incoming_mass', durationTicks: 30 }, s2);
  fx.levelUp({ entityId: 1 }, s2);
  fx.nodeTaken({ entityId: 1, branch: 'gunner', kind: 'capstone' }, s2);
  fx.pinLanding({ seedId: 1, pos: { x: 40, z: 0 } }, false);
  fx.pinLanding({ seedId: 1, pos: { x: 40, z: 0 } }, true);
  fx.gunImpact('thump', 20, 0, 1, 0, false, true);
  assert.equal(fx.shells.highWater, 0, 'no rings around things, owner 2026-11-23');
  fx.dispose();
});
