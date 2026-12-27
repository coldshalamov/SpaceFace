// Massline cable surface: the drawn line's centreline and cross-section, and the Snarl strand frame.
//
// Every assertion here is about SHAPE. None of it reads a colour, because the family's contract is
// that the load has to be legible with the colour removed (VFX_TECHNIQUE_STANDARD §1 massline row,
// §3 "Loaded Massline").
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  resolveMasslineCableProfile,
  resolveMasslineWebStrandProfile,
} from '../src/render/masslinePresentation.js';
import {
  MASSLINE_CABLE_SEGMENT_CAPACITY,
  createMasslineCenterline,
  writeMasslineCenterline,
} from '../src/render/masslineCableSurface.js';
import { TetherWebFx } from '../src/render/combat/tetherWebFx.js';
import { createMasslineRopeSurface, writeMasslineRope } from '../src/render/masslineRope.js';
import { WEB_DEF_ID, WEB_LIMITS } from '../src/combat/tetherWebs.js';

function curveFrame(overrides = {}) {
  return {
    ax: 1200, az: -430,
    dx: 96, dz: 38,
    px: -0.368, pz: 0.930,
    segments: 24,
    slackBow: 0,
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */
/* Endpoint truth                                                              */
/* -------------------------------------------------------------------------- */

test('the bonded windings track a taut or bowed line without moving the working cord or exceeding its old buffer', () => {
  const line = createMasslineCenterline();
  const surface = createMasslineRopeSurface();
  const eye = new THREE.Matrix4().setPosition(1160, 75, -455).elements;
  writeMasslineCenterline(line, curveFrame({ segments: MASSLINE_CABLE_SEGMENT_CAPACITY, slackBow: 21 }));
  const frame = { halfWidth: 0.72, load: 1, fray: 1, drift: 1, travel: 0.18, plain: true };
  writeMasslineRope(surface, line, frame, eye);
  const end = line.count * 6;
  const cord = surface.positions.slice(0, end);
  assert.ok(!surface.along.subarray(0, surface.vertexCount).some(x => x >= 10));
  frame.plain = false;
  writeMasslineRope(surface, line, frame, eye);
  assert.equal(surface.capacity, MASSLINE_CABLE_SEGMENT_CAPACITY + 1 + 16 * 4 + 6 * 8);
  assert.ok(surface.indexCount <= surface.indices.length);
  assert.ok(surface.positions.subarray(0, surface.vertexCount * 3).every(Number.isFinite));
  assert.ok(surface.along.subarray(0, surface.vertexCount).some(x => x >= 10));
  const wound = surface.positions.slice(end);
  frame.travel += 0.05;
  writeMasslineRope(surface, line, frame, eye);
  assert.deepEqual(surface.positions.slice(0, end), cord);
  assert.notDeepEqual(surface.positions.slice(end), wound);
  surface.geometry.dispose();
});

test('Rigger returns bots uphill against the lay, opens the cutting edges and keeps the same cord and budget', () => {
  const line = createMasslineCenterline();
  const surface = createMasslineRopeSurface();
  const eye = new THREE.Matrix4().setPosition(64, 220, 0).elements;
  writeMasslineCenterline(line, curveFrame({ ax: 0, ay: 40, az: 0, dx: 128, dz: 0, by: 0,
    segments: MASSLINE_CABLE_SEGMENT_CAPACITY }));
  const frame = { halfWidth: 0.625, load: 1, fray: 0, drift: 0, travel: 0 };
  const write = () => writeMasslineRope(surface, line, frame, eye);
  const { positions, indexCount, vertexCount } = write();
  const cord = positions.slice(0, line.count * 6);
  const joints = (vertexCount - 4 * 8) * 3; // four grains, now the two returning pairs
  const spread = (first, end) => {
    let width = 0;
    for (let i = first + 2; i < end; i += 3) width = Math.max(width, Math.abs(positions[i]));
    return width;
  };
  let radius = spread(cord.length, joints);
  for (frame.reelRank = 1; frame.reelRank <= 3; frame.reelRank++) {
    assert.equal(write().indexCount, indexCount);
    assert.deepEqual(positions.slice(0, cord.length), cord);
    const next = spread(cord.length, joints);
    assert.ok(next > radius, 'each rank reinforces the loaded braid');
    radius = next;
  }
  frame.reelRank = 3;
  const folded = spread(joints, vertexCount * 3);
  frame.cutting = true;
  write();
  assert.ok(spread(joints, vertexCount * 3) > folded * 1.4);
  const x = positions[joints], y = positions[joints + 1];
  frame.travel = 0.05;
  write();
  assert.ok(positions[joints] < x && positions[joints + 1] > y);
  for (let i = joints; i < vertexCount * 3; i += 3) {
    assert.ok(Math.abs(positions[i + 1] - (40 - positions[i] * 40 / 128)) < 1e-4);
  }
  frame.fray = 1;
  frame.crane = true;
  assert.equal(write().indexCount, surface.indices.length);
  surface.geometry.dispose();
});

test('the two filaments circle the keel run in depth on opposite sides of the physical cable', () => {
  const line = createMasslineCenterline();
  const surface = createMasslineRopeSurface();
  writeMasslineCenterline(line, curveFrame({ ax: 0, ay: -6, az: 0, dx: 96, dz: 0, by: 0 }));
  const frame = { halfWidth: 1, load: 0, fray: 0, drift: 1, travel: 0.17 };
  const eye = new THREE.Matrix4().setPosition(-13, 105, 40).elements;
  const read = () => {
    writeMasslineRope(surface, line, frame, eye);
    const turns = [[], []];
    let hand = -1;
    for (let i = 0; i < surface.vertexCount; i += 2) {
      const u = surface.along[i] - 10;
      if (u < 0 || u > 1) continue;
      if (u === 0) hand++;
      const a = new THREE.Vector3().fromArray(surface.positions, i * 3);
      const b = new THREE.Vector3().fromArray(surface.positions, i * 3 + 3);
      turns[hand].push(a.lerp(b, 0.5).sub(new THREE.Vector3(96 * u, -6 + 6 * u, 0)));
    }
    const [left, right] = turns;
    assert.ok(left.length > 10 && left.length === right.length);
    for (let i = 0; i < left.length; ++i) {
      assert.ok(left[i].distanceTo(right[i].negate()) < 0.0002, 'both sides share the sampled centre');
      assert.ok(Math.abs(left[i].x + left[i].y / 16) < 0.0001, 'perpendicular to the climbing cable');
    }
    assert.ok(left[0].length() < 0.0001 && left.at(-1).length() < 0.0001, 'both coils meet the fittings');
    assert.ok(left.some(p => p.y > 1) && left.some(p => p.y < -1), 'over and under the keel line');
    return Math.max(...left.map(p => p.length()));
  };
  const slack = read();
  frame.load = 1;
  assert.ok(read() < slack * 0.6, 'the windings tighten as the load rises');
  surface.geometry.dispose();
});

test('both drawn ends stay welded to the attachment poses they were handed', () => {
  const line = createMasslineCenterline();
  // Deterministic sweep across the whole envelope the live cable can present: deep slack bow
  // and every span count the buffer supports.
  for (let step = 0; step < 64; step += 1) {
    const frame = curveFrame({
      segments: 6 + (step % (MASSLINE_CABLE_SEGMENT_CAPACITY - 5)),
      slackBow: ((step * 7) % 49) - 24,
    });
    writeMasslineCenterline(line, frame);
    const last = line.segments;
    assert.equal(line.x[0], frame.ax, 'the source end is exactly the presented source anchor');
    assert.equal(line.z[0], frame.az);
    assert.ok(Math.abs(line.x[last] - (frame.ax + frame.dx)) < 1e-4,
      'the anchor end is exactly the presented target anchor');
    assert.ok(Math.abs(line.z[last] - (frame.az + frame.dz)) < 1e-4);
    assert.equal(line.count, line.segments + 1);
    assert.ok(line.length >= Math.hypot(frame.dx, frame.dz) - 1e-3,
      'arc length can never be shorter than the chord it spans');
  }
});

/* -------------------------------------------------------------------------- */
/* Curvature-sensitive tessellation                                            */
/* -------------------------------------------------------------------------- */

test('span count follows curvature, not chord length', () => {
  const straight = resolveMasslineCableProfile({ load: 0, taut: true });
  assert.equal(straight.segments, 6, 'a straight line sits on the floor');
  assert.equal(resolveMasslineCableProfile({ bowMagnitude: 9999 }).segments,
    MASSLINE_CABLE_SEGMENT_CAPACITY, 'an extreme curve saturates at the buffer, never past it');

  // Monotone in deviation: no span count may fall as the curve gets harder.
  let previous = 0;
  for (let deviation = 0; deviation <= 76; deviation += 4) {
    const profile = resolveMasslineCableProfile({ bowMagnitude: deviation });
    assert.ok(profile.segments >= previous, `span count fell at deviation ${deviation}`);
    previous = profile.segments;
  }
  assert.ok(previous > straight.segments, 'a slack bow has to be resolved');
});

test('cross-section width is a pure function of the load state', () => {
  const state = { load: 0.62, taut: true };
  assert.equal(resolveMasslineCableProfile({ ...state, bowMagnitude: 0 }).coreHalfWidth,
    resolveMasslineCableProfile({ ...state, bowMagnitude: 31 }).coreHalfWidth,
    'a hanging line must not be inflated into a thicker stroke');

  const slack = resolveMasslineCableProfile({ load: 0, taut: false });
  const tautQuiet = resolveMasslineCableProfile({ load: 0, taut: true });
  const worked = resolveMasslineCableProfile({ load: 1, taut: true });
  assert.ok(tautQuiet.coreHalfWidth < slack.coreHalfWidth,
    'the accepted relation holds at equal load: taut reads tighter than slack');
  assert.ok(worked.coreHalfWidth < tautQuiet.coreHalfWidth && tautQuiet.coreHalfWidth < slack.coreHalfWidth,
    'FX-34: the core narrows as measured tension rises (worked < taut-quiet < slack)');
  assert.ok(worked.coreHalfWidth > 0, 'FX-34: the narrowed worked core stays a drawn line');
});

/* -------------------------------------------------------------------------- */
/* Snarl strands                                                               */
/* -------------------------------------------------------------------------- */

function snarl(restLength, { links = 1, radius = [6, 9], motionReduce = true } = {}) {
  const scene = new THREE.Scene();
  const fx = new TetherWebFx(scene, (x, z, out) => { out.x = x; out.z = z; });
  const byId = {};
  for (let k = 0; k < links; k += 1) {
    byId[`w${k}`] = {
      defId: WEB_DEF_ID, state: 'active', ownerId: 2, targetId: 3, restLength, createdTick: 0,
    };
  }
  fx.update({
    simTime: 100,
    settings: { video: { motionReduce } },
    entities: new Map([
      [2, { alive: true, pos: { x: 0, z: 0 }, radius: radius[0] }],
      [3, { alive: true, pos: { x: 80, z: 20 }, radius: radius[1] }],
    ]),
    combat: { attachments: { byId } },
  });
  return fx;
}

function strandColumn(fx, instance, column) {
  const m = fx.mesh.instanceMatrix.array;
  return new THREE.Vector3(
    m[instance * 16 + column * 4],
    m[instance * 16 + column * 4 + 1],
    m[instance * 16 + column * 4 + 2],
  ).normalize();
}

/** Worst per-joint roll of the cross-section about the strand, after parallel transport. */
function worstTwistDeg(fx, segments = 10) {
  let worst = 0;
  for (let i = 1; i < segments; i += 1) {
    const axisPrev = strandColumn(fx, i - 1, 1);
    const axis = strandColumn(fx, i, 1);
    const carried = strandColumn(fx, i - 1, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axisPrev, axis))
      .normalize();
    const here = strandColumn(fx, i, 0);
    const cross = new THREE.Vector3().crossVectors(carried, here);
    worst = Math.max(worst, Math.abs(Math.atan2(cross.dot(axis), carried.dot(here))));
  }
  return worst * 180 / Math.PI;
}

test('the Snarl cross-section does not twist between neighbouring segments', (t) => {
  for (const restLength of [200, 95, 60]) {
    const fx = snarl(restLength);
    t.after(() => fx.dispose());
    // One facet of the five-sided strand spans 72 degrees. The previous frame (minimal arc from
    // world-up to each segment's own axis) rolled up to 27 degrees per joint on a braided strand —
    // over a third of a facet — and the facets visibly crawled along the cable.
    assert.ok(worstTwistDeg(fx) < 6,
      `rest ${restLength}: cross-section rolled ${worstTwistDeg(fx)} deg per joint`);
  }
});

test('Snarl lay collapses under tension and keeps its turn count', () => {
  const loose = resolveMasslineWebStrandProfile({ slack: 12, maxSlack: 12 });
  const pulled = resolveMasslineWebStrandProfile({ slack: 0, maxSlack: 12 });
  assert.equal(loose.braidTurns, pulled.braidTurns,
    'a rope does not re-braid itself when you pull it');
  assert.ok(pulled.braidAmplitude < loose.braidAmplitude * 0.5,
    'the strands collapse toward one taut line');
  assert.ok(pulled.liftAmplitude < loose.liftAmplitude);
  assert.ok(pulled.braidAmplitude > 0, 'a taut rope is still laid, not a single wire');

  // Monotone, and clamped at both ends of the envelope.
  let previous = -1;
  for (let slack = 0; slack <= 24; slack += 2) {
    const lay = resolveMasslineWebStrandProfile({ slack, maxSlack: 12 });
    assert.ok(lay.braidAmplitude >= previous);
    assert.ok(lay.slackNorm >= 0 && lay.slackNorm <= 1);
    previous = lay.braidAmplitude;
  }
});

test('Snarl strands bite hull surfaces and the batch stays inside its buffer', (t) => {
  const seated = snarl(200, { radius: [6, 9] });
  t.after(() => seated.dispose());
  const centred = snarl(200, { radius: [0, 0] });
  t.after(() => centred.dispose());
  const m = seated.mesh.instanceMatrix.array;
  const c = centred.mesh.instanceMatrix.array;
  // The first segment's midpoint must have moved out of the owner hull and along the link.
  const seatedStart = Math.hypot(m[12], m[14]);
  const centredStart = Math.hypot(c[12], c[14]);
  assert.ok(seatedStart > centredStart + 3,
    'a strand that ends at a hull centre is drawn inside the body it is gripping');

  const flooded = snarl(100, { links: WEB_LIMITS.activeLinks + 5 });
  t.after(() => flooded.dispose());
  const cap = WEB_LIMITS.activeLinks * 20;
  assert.ok(flooded.mesh.count <= cap, 'more links than the batch holds cannot overrun it');
  assert.equal(flooded.mesh.count % 20, 0, 'a link is written whole or not at all');
  assert.equal(flooded.mesh.count, cap);
  assert.equal(flooded.mesh.instanceMatrix.array.length / 16, cap);
});
