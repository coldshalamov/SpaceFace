import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { createVolley, SHOVE } from '../src/render/friendShove.js';
import { createHaul, PULL } from '../src/render/friendPull.js';

// INF-043 — pull and push distinguishable without reading. Pull is the friend's hands on each body
// the force has (render/friendPull.js, since 48930f69aa); Shove is the friend striking out to each
// body it hit (render/friendShove.js, since cb5b03fb87). Neither draws a ring (no rings around
// things, owner 2026-11-23), and with nobody caught the true reach is shown. The legacy folded-cloth
// strips for both are gone (they were the "blurry blanket").

const RADIUS = 190;
const host = () => ({ foundryDeck: true, toLocal: (x, z, out) => { out.x = x; out.z = z; return out; } });
const cast = (kind) => {
  const fx = new PowerFx(new THREE.Scene(), host());
  const state = { tick: 60, simTime: 1, settings: { video: {} }, fields: { active: [] } };
  fx.update(0, state);
  const field = { id: kind, kind, center: { x: 30, z: -25 }, radius: RADIUS };
  fx.onFieldDeployed({ ...field, fieldId: kind }, state);
  state.fields.active.push(field); state.simTime += 1 / 60; state.tick++;
  fx.update(1 / 60, state);
  return fx;
};
// Since 06e4238cdd the verbs are carried by sheets, and matter is shed only by something the field
// actually catches, so an empty cast is read from the sheets alone.
const sheets = (fx) => {
  const [, B, , D] = fx.sheets.arrays;
  return Array.from({ length: fx.sheets.sustainedCursor }, (_, i) => ({ reach: B[i * 4 + 1], kind: D[i * 4 + 3] }));
};
const haulEnv = { hand: { x: -120, y: 8, z: 10 }, arm: true, ship: { x: -200, y: 0, z: 0, r: 15 }, wpp: 0.31, scale: 1, still: false };
const heldBody = (id, gx, gz) => ({ id, gen: 1, gx, gz, y: 0, r: 7, mass: 20 });
function haulFrame(v, age) {
  const out = [];
  v.age = age;
  for (let i = 0; i < PULL.lines; i++) { v.x[i] = v.gx[i]; v.z[i] = v.gz[i]; }
  v.draw(haulEnv, {}, (o) => out.push({ ...o, far: Math.hypot(o.x, o.z) }));
  return out;
}
const haulPlay = (v, from, to) => { let last; for (let t = from; t <= to + 1e-6; t += 1 / 60) last = haulFrame(v, t); return last; };

test('INF-043: the friend holds what Pull has and strikes what Shove hit, to the true reach, with no ring (owner 2026-11-23)', () => {
  const pull = cast('well'), shove = cast('repulsor');
  try {
    for (const fx of [pull, shove]) {
      assert.equal(sheets(fx).some((s) => s.kind === SHEET_KIND.BOUNDARY_ARC), false, 'no rings');
      assert.equal(fx.sparks.highWater, 0, 'nothing is shed before something is caught');
    }
    assert.equal(sheets(pull).length, 0, 'Pull has no sheet: the friend holds it');
    assert.equal(sheets(shove).length, 0, 'Shove has no sheet');
    const haul = createHaul();
    haul.begin({ gx: 0, gz: 0, reach: RADIUS, axis: 0.5, born: 1 });
    haul.feed(haul.take(heldBody(2, 50, 0)), 4);
    haul.feed(haul.take(heldBody(3, 0, 170)), 4);
    const heldFrame = haulPlay(haul, 0, 0.4);
    for (const [x, z] of [[50, 0], [0, 170]])
      assert.ok(heldFrame.filter((o) => Math.hypot(o.x - x, o.z - z) < 11 && o.violet > 0.5).length >= 15, 'fingers on each body held');
    assert.equal(haul.holds(2), true); assert.equal(haul.holds(3), true); assert.equal(haul.holds(4), false);
    assert.ok(heldFrame.filter((o) => Math.hypot(o.x + 60, o.z) < 11).length < 12, 'nothing held where the force has nobody');
    const empty = createHaul();
    empty.begin({ gx: 0, gz: 0, reach: RADIUS, axis: 0.5, born: 1 });
    const farthest = Math.max(...haulPlay(empty, 0, 0.6).filter((o) => o.a > 0.05).map((o) => o.far));
    assert.ok(farthest > 180 && farthest <= 196, `feelers to the true edge (${farthest})`);
    haulPlay(haul, 0.41, 1); haul.letGo = 1;
    assert.equal(haulPlay(haul, 1, 1 + PULL.total).filter((o) => o.a > 0.02).length, 0, 'drawing stops when Pull stops');
    const volley = createVolley(), env = { ship: { x: 0, y: 0, z: 0, r: 15 }, winch: { x: 0, y: 0, z: 0 }, wpp: 0.3, scale: 1, still: false };
    volley.begin({ gx: 0, gz: 0, reach: RADIUS });
    const reach = (age) => {
      let far = 0;
      volley.age = age;
      for (let i = 0; i < volley.n; i++) if (volley.stroke(i, env)) { const o = volley.speck({}, 0); far = Math.max(far, Math.hypot(o.x, o.z)); }
      return far;
    };
    let last = 0;
    for (let f = 0; f / 60 < SHOVE.frontS; f++) { const r = reach(f / 60); assert.ok(r > last, 'always outward'); last = r; }
    assert.ok(last > RADIUS * 0.9 && last < RADIUS * 1.1, 'to the live edge');
    const strike = createVolley();
    strike.begin({ gx: 0, gz: 0, reach: RADIUS, axis: 0.5 });
    strike.aim([heldBody(2, 60, 0), heldBody(3, 0, 150)]);
    for (let f = 0; f <= 20; f++) {
      strike.age = f / 60;
      for (let i = 0; i < strike.n; i++) { strike.x[i] = strike.gx[i]; strike.z[i] = strike.gz[i]; strike.stroke(i, env); }
    }
    assert.ok(Math.abs(strike.land[0] - (strike.far[0] / RADIUS) * SHOVE.frontS) < 0.06, 'the stroke lands as the front reaches it');
    const grip = [];
    strike.stroke(0, env);
    for (let k = 0; k < SHOVE.grains; k++) { const o = strike.speck({}, k); if (o.a > 0.02) grip.push({ ...o }); }
    assert.ok(grip.filter((o) => Math.hypot(o.x - 60, o.z) < 10 && o.violet > 0.8).length >= 8, 'Shove hands on what it hit');
    assert.equal(grip.filter((o) => Math.hypot(o.x, o.z - 150) < 10).length, 0, 'and not on the other body');
    for (let f = 21; f / 60 < SHOVE.total; f++) {
      strike.age = f / 60;
      for (let i = 0; i < strike.n; i++) strike.stroke(i, env);
    }
    strike.age = SHOVE.total;
    const home = [];
    for (let i = 0; i < strike.n; i++) if (strike.stroke(i, env)) for (let k = 0; k < SHOVE.grains; k++) { const o = strike.speck({}, k); if (o.a > 0.02) home.push(o); }
    assert.equal(home.length, 0, 'drawing stops when Shove stops');
  } finally { pull.dispose(); shove.dispose(); }
});

test('INF-043: the folded-cloth presenter draws no strips for Pull or Shove any more', () => {
  for (const kind of ['well', 'repulsor']) {
    const owner = new FieldForcePresentation(new THREE.Scene());
    const s = { simTime: 0, settings: { video: {} }, massSeed: null,
      fields: { active: [{ id: kind, kind, center: { x: 30, z: -25 }, dir: { x: 1, z: 0 }, radius: RADIUS, engaged: true }] } };
    try {
      owner.update(0, s); s.simTime = 0.5; owner.update(0.5, s);
      assert.equal(owner.mesh.count, 0, `${kind}: no cloth strips`);
    } finally { owner.dispose(); }
  }
});
