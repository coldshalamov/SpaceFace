// A paid kill has one visual journey. The metal opens out of the blast,
// floats for a beat, then threads a bright, narrowing wake into the moving
// hull. No pickup bodies, timers in the simulation or claims on the hold.
import * as THREE from 'three';
import { glowMaterial } from '../ships/shipKit.js';
import { createDynamicStream, publishDynamicPrefix } from '../dynamicBufferRanges.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';

export const REWARD_FLECK_LIMIT = 72;
const SIDES = 6;
const RIBS = 5;
const KEEL = SIDES * 4;
const WAKE = KEEL + 6;
const VERTICES = WAKE + RIBS * 3;
const TURN = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;
const clamp01 = v => Math.max(0, Math.min(1, v));
const ease = v => v * v * (3 - 2 * v);

// Struck hexagonal rims with an open centre, a cut white crystal suspended
// in the hole and a thin three-sided wake. Keep the empty space between
// the rim and crystal even when several flecks turn over one another.
function makeGeometry() {
  const indices = [];
  const join = (a, b, sides) => {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      indices.push(a + i, b + i, a + j, b + i, b + j, a + j);
    }
  };
  for (let i = 0; i < 4; i++) join(i * SIDES, ((i + 1) % 4) * SIDES, SIDES);
  for (let i = 0; i < 4; i++) {
    const a = KEEL + i, b = KEEL + ((i + 1) % 4);
    indices.push(a, b, KEEL + 4, b, a, KEEL + 5);
  }
  for (let i = 1; i < RIBS; i++) join(WAKE + (i - 1) * 3, WAKE + i * 3, 3);
  const index = new Uint16Array(indices.length * REWARD_FLECK_LIMIT);
  for (let i = 0, n = 0; i < REWARD_FLECK_LIMIT; i++) {
    for (const k of indices) index[n++] = k + i * VERTICES;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(index, 1));

  geometry.setDrawRange(0, 0);
  return geometry;
}

// Cut corners, thick at the belt, bright at the chamfer. Keep every
// face's tone on its actual spinning vertex instead of a screen sprite.
const cuts = [];
for (const [radius, depth, tone] of [[1, .04, .36], [.84, .21, 1.2], [.60, .14, .53], [.72, -.18, .70]]) {
  for (let k = 0; k < SIDES; k++) {
    const a = k * TURN / SIDES;
    cuts.push([radius * Math.cos(a) * .82, radius * Math.sin(a) * 1.22, depth,
      tone * (k === 1 || k === 4 ? 1.6 : k === 2 || k === 5 ? .7 : 1)]);
  }
}
cuts.push([.22, 0, 0, 1], [0, .48, 0, 2], [-.22, 0, 0, 1], [0, -.48, 0, 2],
  [0, 0, .2, 2.7], [0, 0, -.2, 2.7]);

function writeHead(vertices, offset, x, y, z, radius, angle, pitch, bank, energy, run) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cb = Math.cos(bank), sb = Math.sin(bank);
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i], n = offset + i * 6;
    const a = (cut[0] * cb - cut[1] * sb) * radius;
    const b = (cut[0] * sb + cut[1] * cb) * radius;
    const c = cut[2] * radius;
    const t = b * cp - c * sp;
    vertices[n] = x + a * ca + t * sa;
    vertices[n + 1] = y + b * sp + c * cp;
    vertices[n + 2] = z + t * ca - a * sa;
    const k = energy * cut[3];
    vertices[n + 3] = k * (run && i < KEEL ? .36 : 1.2);
    vertices[n + 4] = k * (i >= KEEL ? 1.28 : run ? 1.06 : .54);
    vertices[n + 5] = k * (i >= KEEL ? .76 : run ? .076 : .012);
  }
}

// The departing fan inherits the dead ship's momentum. The pull is computed
// against the presented pilot every frame, including turns during pickup.
function point(out, f, age, target, calm) {
  const split = clamp01(age / .25);
  const flight = clamp01((age - f.wait) / f.duration);
  const pull = flight * flight * (1.66 - .66 * flight);
  const reach = (1 - (1 - split) ** 3) * f.reach;
  const curl = calm ? 0 : Math.sin(flight * Math.PI) * f.bow;
  const dx = reach * f.dx + f.vx * split - f.dz * curl;
  const dz = reach * f.dz + f.vz * split + f.dx * curl;
  const dy = (f.vy + f.lift * (1 - .44 * split)) * split + .26 * curl;
  out.x = (f.x + dx) * (1 - pull) + target.x * pull;
  out.z = (f.z + dz) * (1 - pull) + target.z * pull;
  out.y = (f.y + dy) * (1 - pull) + target.y * pull;
}

function fleck() {
  return { x: 0, y: 0, z: 0, dx: 0, dz: 0, vx: 0, vy: 0, vz: 0, lift: 0, reach: 0, bow: 0,
    age: 0, wait: 0, duration: 0, phase: 0, run: false, lead: false, receipt: null };
}

// One draw, fixed storage. A multi-kill shares the same upload and never
// creates a mesh, light or material for an individual piece of currency.
export class CombatRewardFlight {
  constructor(scene, localize, landed) {
    this.localize = localize;
    this.landed = landed;
    this.flecks = Array.from({ length: REWARD_FLECK_LIMIT }, fleck);
    this.count = 0;
    this.pilotId = this.pilotLife = null;
    this.serial = 0;
    this.target = { x: 0, y: 0, z: 0, rot: 0 };
    this.frustum = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
    this.extent = new THREE.Sphere();
    this.head = new THREE.Vector3();
    this.trail = new THREE.Vector3();
    this.origin = { x: 0, z: 0 };
    const material = glowMaterial(0xffffff, 1);
    material.setValues({ name: 'Combat reward facets', vertexColors: true,
      forceSinglePass: true, fog: false, toneMapped: false });
    this.mesh = new THREE.Mesh(makeGeometry(), material);
    this.stream = createDynamicStream(this.mesh.geometry, VERTICES * REWARD_FLECK_LIMIT,
      { position: 3, color: 3 }, false);
    this.mesh.name = 'SF_CombatRewardFlight';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
    this.indices = this.mesh.geometry.index.count / REWARD_FLECK_LIMIT;
    scene?.add?.(this.mesh);
  }

  burst(p, state) {
    if (!p || p.playerId !== state?.playerId || !(p.credits > 0 || p.xp > 0)) return;
    const source = p.pos;
    if (!Number.isFinite(source?.x) || !Number.isFinite(source?.z)) return;
    const life = state.entities?.get?.(p.playerId)?.occupantGeneration;
    if (this.count && (this.pilotId !== p.playerId || this.pilotLife !== life)) this.clear();
    this.pilotId = p.playerId;
    this.pilotLife = life;
    const calm = motionReducedFromSettings(state.settings);
    const tier = Math.min(4, Math.max(1, p.tier | 0));
    // Leave room for the next kill in the same burst. Once the air is
    // full the lead facets from different deaths matter more than extras.
    const crowd = clamp01((this.count - 8) / 28);
    // A deep round's Scrap is worth more, and more of it flies: one piece for every doubling of the
    // smallest first-round kill.
    const rich = p.wallet === 'run' ? Math.max(0, Math.floor(Math.log2(Math.max(1, p.credits / 10)))) : 0;
    const size = Math.ceil(Math.min(13 + Math.min(5, rich), 4 + tier * 2 + Math.min(3, (p.count | 0) - 1) + rich) * (1 - .56 * crowd));
    const wanted = calm ? 2 : state.settings?.video?.particleQuality === 'low' ? Math.ceil(size * .6) : size;
    // In a full sky a new kill still shows: it takes over loose pieces that
    // are nearly home. A piece that carries a payment is never taken.
    const least = Math.min(wanted, calm ? 1 : tier === 4 ? 8 : 2);
    while (REWARD_FLECK_LIMIT - this.count < least && this._takeLoose());
    const n = Math.min(wanted, REWARD_FLECK_LIMIT - this.count);
    if (!n) { this.landed?.(p); return; }
    const bearing = (++this.serial * GOLDEN_ANGLE) % TURN;
    const vx = Number.isFinite(p.vel?.x) ? p.vel.x : 0;
    const vy = Number.isFinite(p.vel?.y) ? p.vel.y : 0;
    const vz = Number.isFinite(p.vel?.z) ? p.vel.z : 0;
    const drift = Math.min(.066, 11 / Math.max(1, Math.hypot(vx, vy, vz))) * (calm ? .25 : 1);
    for (let i = 0; i < n; i++) {
      const f = this.flecks[this.count++];
      const a = bearing + i * GOLDEN_ANGLE;
      const wave = (i * .617 + bearing / TURN) % 1;
      f.x = source.x; f.y = Number.isFinite(source.y) ? source.y : 0; f.z = source.z;
      f.dx = Math.cos(a); f.dz = Math.sin(a);
      f.vx = vx * drift; f.vy = vy * drift; f.vz = vz * drift;
      f.lift = calm ? 6 : 9 + 22 * wave;
      f.reach = calm ? 6 : (15 + 17 * wave) * (.95 + tier * .1);
      f.bow = (i % 2 ? -1 : 1) * (19 + 18 * wave);
      f.age = 0;
      // Stagger an entire boss payout inside a short volley. The last
      // piece trails the first by the same amount at every quality.
      const stagger = i / Math.max(1, n - 1);
      f.wait = calm ? .2 : .24 - .09 * crowd + stagger * .068;
      f.duration = calm ? .52 : .42 - .046 * crowd + stagger * .044;
      f.phase = a;
      f.run = p.wallet === 'run';
      f.lead = i === 0;
      f.receipt = f.lead ? p : null;
    }
  }

  _release(i) {
    const f = this.flecks[i];
    f.receipt = null;
    this.flecks[i] = this.flecks[--this.count];
    this.flecks[this.count] = f;
  }

  /** Free the loose piece closest to the ship. False when every piece carries a payment. */
  _takeLoose() {
    let best = -1, far = -1;
    for (let i = 0; i < this.count; i++) {
      const f = this.flecks[i];
      const done = f.age / (f.wait + f.duration);
      if (!f.receipt && done > far) { far = done; best = i; }
    }
    if (best >= 0) this._release(best);
    return best >= 0;
  }

  update(dt, state) {
    if (!this.count) return;
    const player = state.entities?.get?.(state.playerId);
    if (!player?.pos || player.alive === false || this.pilotId !== state.playerId
      || this.pilotLife !== player.occupantGeneration) { this.clear(); return; }
    const { target, head, trail, origin } = this;
    // Read all three axes from the same displayed pose. The newest simulation
    // height can already be above or below the hull during a climb or dive.
    readPresentedPose(player, state, target);
    target.y += Math.min(4, (player.radius || 10) * .21);
    this.localize?.(0, 0, origin);
    const camera = state.render?.camera;
    const v = camera?.matrixWorld?.elements;
    // The low camera looks along the trajectory. Bank the rim up during
    // the catch so the luminous hole stays distinct from incoming fire.
    const chase = v ? clamp01(state.camera?.viewMix || 0) : 0;
    const bearing = v ? Math.atan2(-v[8], -v[10]) : 0;
    const face = v ? Math.acos(Math.max(-1, Math.min(1, v[9]))) : 0;
    const clip = camera?.isCamera && this.frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const scale = 2 / ((camera?.projectionMatrix?.elements[5] || 2) * (state.render?.viewport?.height || 900));
    const vertices = this.stream.array;
    const calm = motionReducedFromSettings(state.settings);
    const intensity = resolveVfxAccessibilityProfile(state.settings).flashOpacityScale;
    // The draft pauses the world. Round-ending slow motion can leave only
    // a handful of steps for the last catch. Reel it in during cleanup,
    // without moving in a held frame or skipping a burst on a long frame.
    const elapsed = Math.max(0, Number.isFinite(dt) ? dt : 0);
    const reel = !calm && state.run?.kind === 'survival' && state.run.phase === 'cleanup';
    const step = reel ? elapsed + Math.min(.08, elapsed * 3) : elapsed;
    let visible = 0;
    for (let i = 0; i < this.count;) {
      const f = this.flecks[i];
      f.age += step;
      const until = f.wait + f.duration - f.age;
      if (until <= 0) {
        if (f.receipt) this.landed?.(f.receipt);
        this._release(i);
        continue;
      }
      i++;
      point(head, f, f.age, target, calm);
      head.x += origin.x; head.z += origin.z;
      const depth = v ? (v[12] - head.x) * v[8] + (v[13] - head.y) * v[9] + (v[14] - head.z) * v[10] : 250;
      if (depth <= 1) continue;
      const pixel = Math.min(.85, depth * scale);
      const flash = ease(clamp01(f.age / .092)) * ease(clamp01(until / .11));
      const radius = Math.min(13 * pixel, Math.max(6.15 * pixel, 1.8)) * (f.lead ? 1.45 : 1) * (.35 + .65 * flash);
      // Keep the coin dominant even on a long catch. A straight bright wake
      // several coin lengths behind it reads as a shot aimed at the pilot.
      const ceiling = calm ? 0 : f.lead ? Math.min(radius * 3.8, pixel * 46) : Math.min(radius * 2, pixel * 18);
      // Skip the expensive facet and wake writes only once even the far tip
      // is outside. Offscreen receipts keep exactly the same arrival time.
      if (clip && !clip.intersectsSphere(this.extent.set(head, ceiling + 1.4 * radius))) continue;
      const energy = intensity * flash * (f.lead ? 1.28 : .9) * (this.count > 32 ? .72 : 1);
      const offset = visible++ * VERTICES * 6;
      const spin = f.phase + (calm ? 0 : f.age * 7.5);
      // Turn the whole fan rim-out on approach. Only the lead fully seats.
      const seat = !calm && v ? ease(clamp01((.27 - until) / .16)) * (f.lead ? 1 : .77) : 0;
      const tilt = bearing + (1 - seat) * (.97 - .54 * chase) * Math.sin(spin);
      const pitch = .38 + .63 * chase + (.56 - .33 * chase) * Math.sin(spin * 1.4);
      writeHead(vertices, offset, head.x, head.y, head.z, radius, tilt,
        pitch + (face - pitch) * seat, spin * .81, energy, f.run);

      // A short history of the same curling path, with a triangular section.
      // Clamp its reach in screen pixels even if the kill was behind us.
      const feather = calm ? 0 : .09 * clamp01(f.age / .15);
      let shrink = 1;
      for (let j = RIBS - 1; j >= 0; j--) {
        const t = j / (RIBS - 1);
        if (j && feather) {
          point(trail, f, f.age - t * feather, target, false);
          trail.x += origin.x; trail.z += origin.z;
          const d2 = trail.distanceToSquared(head);
          if (d2 * shrink * shrink > ceiling * ceiling) shrink = ceiling / Math.sqrt(d2);
          if (shrink < 1) trail.lerp(head, 1 - shrink);
        } else trail.copy(head);
        const thickness = (calm ? 0 : radius * .42) * (1 - t);
        const k = energy * (f.lead ? .72 : .42) * (1 - t) * (1 - t);
        for (let h = 0; h < 3; h++) {
          const at = offset + (WAKE + 3 * j + h) * 6;
          vertices[at] = trail.x + thickness * (h === 0 ? 1 : -.5);
          vertices[at + 1] = trail.y + thickness * (h === 1 ? 1 : -.5);
          vertices[at + 2] = trail.z + thickness * (h === 2 ? 1 : -.5);
          vertices[at + 3] = k * (f.run ? .105 : 1.08);
          vertices[at + 4] = k * (f.run ? .82 : .42);
          vertices[at + 5] = k * (f.run ? .3 : .048);
        }
      }
    }
    this.mesh.visible = visible > 0;
    this.mesh.geometry.setDrawRange(0, visible * this.indices);
    publishDynamicPrefix(this.stream, visible * VERTICES);
  }

  clear() {
    while (this.count) this._release(this.count - 1);
    this.mesh.visible = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.serial = 0;
  }

  dispose() {
    this.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
