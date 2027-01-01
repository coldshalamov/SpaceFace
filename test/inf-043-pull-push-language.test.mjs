import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { createVolley, SHOVE } from '../src/render/friendShove.js';

// INF-043 — pull and push distinguishable without reading. Since the 2026-11-20 VFX rebuild the
// powers are drawn by the VFX kit, and the verb is carried by MOTION, never tint: Pull's currents
// run in from the field's true reach; Shove's strokes, the pointer's swarm, run out to it. Neither draws a ring (no rings
// around things, owner 2026-11-23). The legacy folded-cloth strips for both are gone (they were the
// "blurry blanket").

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

test('INF-043: Pull is a current drawn from the true reach and Shove strokes thrown out to it, with no ring (owner 2026-11-23)', () => {
  const pull = cast('well'), shove = cast('repulsor');
  try {
    for (const fx of [pull, shove]) {
      assert.equal(sheets(fx).some((s) => s.kind === SHEET_KIND.BOUNDARY_ARC), false, 'no rings');
      assert.equal(fx.sparks.highWater, 0, 'nothing is shed before something is caught');
    }
    const intake = sheets(pull).filter((s) => s.kind === SHEET_KIND.ACCRETION);
    assert.ok(intake.length > 0, 'Pull is drawn as inward currents');
    assert.equal(Math.max(...intake.map((s) => s.reach)), RADIUS, 'the longest current starts at the live edge');
    assert.equal(sheets(pull).some((s) => s.kind === SHEET_KIND.BOW_WALL), false);
    assert.equal(sheets(shove).length, 0, 'Shove has no sheet');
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
