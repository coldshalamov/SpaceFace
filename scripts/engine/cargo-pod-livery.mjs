#!/usr/bin/env node
// Cargo pod livery: the hazard band, lot-number patch and cage lamp that make a Foundry pod read as
// working freight even when it is drawn 40 to 100 px across (LOD2). One generator for all three
// pods (standard, standard_breached, hazmat); the geometry is vertex-coloured Band_* / Patch_* /
// Lamp_* nodes, so it survives decimation (the decimator protects those prefixes) and needs no
// texture. The step is idempotent: it removes its own nodes before adding them.
//
//   standard      node scripts/engine/decimate-place-lods.mjs --only=place_cargo_pod_standard
//                 (the decimator calls applyCargoPodLivery after it has cut LOD2)
//   kit pods      node scripts/engine/cargo-pod-livery.mjs     (hazmat + breached, assets/incubator)
//
// Colours (the design call): standard band 0xb18a41 hazard yellow, hazmat band 0xa83228 red, both
// with black chevrons; lot patch bone 0xe8e2cc; cage lamp amber, emissive 2.0.
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LIVERY_PREFIX = /(^|_)(Band|Patch|Lamp)_/;

const srgb = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hex = (h) => [srgb(((h >> 16) & 255) / 255), srgb(((h >> 8) & 255) / 255), srgb((h & 255) / 255), 1];
const BLACK = hex(0x0d0d0f);
const BONE = hex(0xe8e2cc);
const INK = hex(0x2a2822);
const GUN = hex(0x3a3f46);
const CAGE = hex(0x17181a);

// Per-pod frame, in glTF space: X along the pod, Y up, Z across. hy/hz are the band's outer
// half-height/half-width (just proud of the rails); roofY is the skin the patch and lamp sit on.
export const PODS = Object.freeze({
  standard: { band: 0xb18a41, hy: 1.6, hz: 1.7, roofY: 1.53, bandX: -1.0, patch: { x: 1.15, z: 0.75, len: 1.0 }, lampX: -2.45, mat: 'Material_Livery', lampMat: 'Material_Livery_Lamp', root: 'SF_PLACE_CARGO_POD_STANDARD_ROOT' },
  standard_breached: { band: 0xb18a41, hy: 1.66, hz: 1.56, roofY: 1.5, bandX: 0, patch: { x: 2.05, z: 0.55, len: 1.0 }, lampX: -2.3, mat: 'esk_livery', lampMat: 'esk_livery_lamp', root: 'pod_grp' },
  hazmat: { band: 0xa83228, hy: 1.66, hz: 1.56, roofY: 1.5, bandX: 0, patch: { x: 2.05, z: 0.55, len: 1.0 }, lampX: -2.3, mat: 'esk_livery', lampMat: 'esk_livery_lamp', root: 'pod_grp' },
});
const BAND_H = 0.56; // 18 percent of the 3.1 pod height

class Mesh {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; }
  // quad (a,b,c,d) counter-clockwise seen from outside, one flat colour
  quad(a, b, c, d, n, color) {
    const e1 = sub(b, a), e2 = sub(d, a);
    const cr = cross(e1, e2);
    const flip = dot(cr, n) < 0;
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) { this.pos.push(...p); this.nor.push(...n); this.col.push(...color); }
    this.idx.push(...(flip ? [base, base + 3, base + 2, base, base + 2, base + 1] : [base, base + 1, base + 2, base, base + 2, base + 3]));
  }
  box(c, s, color, skipDown = true) {
    const [x, y, z] = c, [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const P = (sx, sy, sz) => [x + sx * hx, y + sy * hy, z + sz * hz];
    this.quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), [0, 1, 0], color);
    if (!skipDown) this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), [0, -1, 0], color);
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), [0, 0, 1], color);
    this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), [0, 0, -1], color);
    this.quad(P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1), [1, 0, 0], color);
    this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), [-1, 0, 0], color);
  }
  get tris() { return this.idx.length / 3; }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const at = (c, eu, ev, u, v, lift, n) => [c[0] + eu[0] * u + ev[0] * v + n[0] * lift, c[1] + eu[1] * u + ev[1] * v + n[1] * lift, c[2] + eu[2] * u + ev[2] * v + n[2] * lift];

// A flat rectangle in a face frame (centre c, axes eu/ev, normal n).
function rect(m, c, eu, ev, n, u0, u1, v0, v1, lift, color) {
  m.quad(at(c, eu, ev, u0, v0, lift, n), at(c, eu, ev, u1, v0, lift, n), at(c, eu, ev, u1, v1, lift, n), at(c, eu, ev, u0, v1, lift, n), n, color);
}

// The waist band: yellow (or red) sleeve on the roof and both flanks, with black chevron stripes
// that point toward the middle of each face. Stripes are their own quads a hair proud of the sleeve.
function buildBand(spec, detail) {
  const m = new Mesh();
  const color = hex(spec.band);
  const x0 = spec.bandX - BAND_H / 2, x1 = spec.bandX + BAND_H / 2;
  const faces = [
    { c: [spec.bandX, spec.hy, 0], eu: [0, 0, 1], ev: [1, 0, 0], n: [0, 1, 0], ext: spec.hz },
    { c: [spec.bandX, 0, spec.hz], eu: [0, 1, 0], ev: [1, 0, 0], n: [0, 0, 1], ext: spec.hy },
    { c: [spec.bandX, 0, -spec.hz], eu: [0, 1, 0], ev: [1, 0, 0], n: [0, 0, -1], ext: spec.hy },
  ];
  for (const f of faces) {
    rect(m, f.c, f.eu, f.ev, f.n, -f.ext, f.ext, x0 - spec.bandX, x1 - spec.bandX, 0, color);
    const sw = 0.3, pitch = 0.66, skew = 0.34, hv = BAND_H / 2;
    for (let u = -f.ext + 0.04; u + sw + skew <= f.ext - 0.04; u += pitch) {
      const sgn = u + sw / 2 < 0 ? 1 : -1; // chevron: stripes lean toward the middle of the face
      const p = (uu, vv) => at(f.c, f.eu, f.ev, uu, vv, 0.012, f.n);
      m.quad(p(u + (sgn > 0 ? 0 : skew), -hv + 0.02), p(u + sw + (sgn > 0 ? 0 : skew), -hv + 0.02),
        p(u + sw + (sgn > 0 ? skew : 0), hv - 0.02), p(u + (sgn > 0 ? skew : 0), hv - 0.02), f.n, BLACK);
    }
  }
  if (detail >= 1) {
    // bolts through the sleeve on both flanks (LOD0 and LOD1 only)
    for (const sz of [-1, 1]) for (const sy of [-1, 1]) {
      m.box([spec.bandX, sy * (spec.hy - 0.28), sz * (spec.hz + 0.03)], [0.11, 0.11, 0.07], GUN);
    }
  }
  return m;
}

// Seven-segment digits for the lot number (LOD0/LOD1 stencil; LOD2 keeps the bare bone patch).
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

function buildPatch(spec, detail, lot) {
  const m = new Mesh();
  const { x, z, len } = spec.patch;
  const wid = 0.55, y = spec.roofY + 0.02;
  const eu = [1, 0, 0], ev = [0, 0, 1], n = [0, 1, 0], c = [x, y, z];
  rect(m, c, eu, ev, n, -len / 2, len / 2, -wid / 2, wid / 2, 0, BONE);
  if (detail >= 1) {
    const digits = String(lot).padStart(3, '0').slice(-3);
    const dw = 0.2, dh = 0.34, t = 0.045, gap = 0.1;
    const total = 3 * dw + 2 * gap;
    digits.split('').forEach((d, i) => {
      const ox = -total / 2 + i * (dw + gap);
      const bars = {
        a: [ox, ox + dw, dh / 2 - t, dh / 2], g: [ox, ox + dw, -t / 2, t / 2], d: [ox, ox + dw, -dh / 2, -dh / 2 + t],
        f: [ox, ox + t, 0, dh / 2], b: [ox + dw - t, ox + dw, 0, dh / 2], e: [ox, ox + t, -dh / 2, 0], c: [ox + dw - t, ox + dw, -dh / 2, 0],
      };
      for (const s of SEG[d]) { const [u0, u1, v0, v1] = bars[s]; rect(m, c, eu, ev, n, u0, u1, v0, v1, 0.008, INK); }
    });
  }
  return m;
}

// Recessed cage lamp: an amber emissive nub on the roof near the -X end and one on the end face;
// at LOD0/LOD1 a dark cage of four corner posts and a cap stands over each.
function buildLamp(spec, detail) {
  const amber = new Mesh(), cage = new Mesh();
  const y = spec.roofY;
  amber.box([spec.lampX, y + 0.05, 0], [0.34, 0.1, 0.34], [1, 1, 1, 1]);
  if (detail >= 1) {
    amber.box([spec.lampX - 0.02, y - 0.02, 0.0], [0.5, 0.06, 0.5], [1, 1, 1, 1]); // glow collar

    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cage.box([spec.lampX + sx * 0.2, y + 0.11, sz * 0.2], [0.05, 0.22, 0.05], CAGE);
    cage.box([spec.lampX, y + 0.235, 0], [0.5, 0.04, 0.5], CAGE);
  }
  return { amber, cage };
}

function addMesh(doc, buffer, root, nodeName, meshes) {
  const mesh = doc.createMesh(nodeName);
  for (const [m, material] of meshes) {
    if (!m.tris) continue;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.nor)).setBuffer(buffer))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(m.col)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(m.idx)).setBuffer(buffer))
      .setMaterial(material);
    mesh.addPrimitive(prim);
  }
  const node = doc.createNode(nodeName).setMesh(mesh);
  root.addChild(node);
  return node;
}

export function removeLivery(doc) {
  for (const node of doc.getRoot().listNodes()) {
    if (!LIVERY_PREFIX.test(node.getName())) continue;
    const mesh = node.getMesh();
    node.dispose();
    if (mesh) { for (const p of mesh.listPrimitives()) { for (const a of p.listAttributes()) a.dispose(); p.getIndices()?.dispose(); p.dispose(); } mesh.dispose(); }
  }
}

// kind: 'standard' | 'standard_breached' | 'hazmat'. lods: name prefixes to author for
// (['LOD0_','LOD1_','LOD2_'] for the standard pod's three bodies, [''] for single-body kit pods).
export function applyCargoPodLivery(doc, kind, lods, lot = 14) {
  const spec = PODS[kind];
  if (!spec) throw new Error(`no livery spec for ${kind}`);
  removeLivery(doc);
  const root = doc.getRoot().listNodes().find((n) => n.getName() === spec.root);
  if (!root) throw new Error(`pod root ${spec.root} not found`);
  const buffer = doc.getRoot().listBuffers()[0] || doc.createBuffer();
  const ext = doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'KHR_materials_emissive_strength') || doc.createExtension(KHRMaterialsEmissiveStrength);
  const find = (name) => doc.getRoot().listMaterials().find((m) => m.getName() === name);
  const livery = find(spec.mat) || doc.createMaterial(spec.mat).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.6).setMetallicFactor(0.05);
  const lamp = find(spec.lampMat) || doc.createMaterial(spec.lampMat).setBaseColorFactor([0.2, 0.08, 0, 1])
    .setEmissiveFactor([1, 0.45, 0.04]).setRoughnessFactor(0.4).setMetallicFactor(0)
    .setExtension('KHR_materials_emissive_strength', ext.createEmissiveStrength().setEmissiveStrength(2.0));
  const out = {};
  for (const prefix of lods) {
    const detail = prefix === 'LOD2_' ? 0 : prefix === 'LOD1_' ? 1 : (prefix === 'LOD0_' ? 2 : 2);
    const l = buildLamp(spec, detail);
    addMesh(doc, buffer, root, `${prefix}Band_Hazard`, [[buildBand(spec, detail), livery]]);
    addMesh(doc, buffer, root, `${prefix}Patch_Lot`, [[buildPatch(spec, detail, lot), livery]]);
    addMesh(doc, buffer, root, `${prefix}Lamp_Cage`, [[l.amber, lamp], [l.cage, livery]]);
    out[prefix || 'single'] = true;
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const dir = join(ROOT, 'assets/incubator/everyday_space_kit/source');
  for (const [kind, file] of [['hazmat', 'cargo_pod_hazmat'], ['standard_breached', 'cargo_pod_standard_breached']]) {
    const doc = await io.read(join(dir, `${file}.glb`));
    applyCargoPodLivery(doc, kind, [''], kind === 'hazmat' ? 37 : 14);
    await io.write(join(dir, `${file}.glb`), doc);
    console.log(file, 'livery applied');
  }
}
