import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HOSTILE_TRIM } from '../src/data/palettes.js';
import { paletteFor, sharedMaterialFor, hostileWarmTrim } from '../src/render/partsLibrary.js';

function cyanTrim() {
  const m = new THREE.MeshStandardMaterial({ color: 0x223344, emissive: new THREE.Color(0x1ccfff), emissiveIntensity: 0.75 });
  m.name = 'Material_Emissive_Cyan';
  m.userData.spacefaceMaterialRole = 'signal';
  return m;
}
const tags = {};
const hostile = (mass, extra = {}) => ({ team: 1, mass, radius: 10, ...extra });
const hex = (m) => m.emissive.getHex();

test('hostile weight classes get ember, amber and crimson trims', () => {
  for (const [mass, want] of [[10, HOSTILE_TRIM.light], [50, HOSTILE_TRIM.medium], [120, HOSTILE_TRIM.heavy], [400, HOSTILE_TRIM.capital]]) {
    const palette = paletteFor(hostile(mass));
    assert.equal(palette.trimEmissive, want);
    const m = sharedMaterialFor(cyanTrim(), tags, palette);
    assert.equal(hex(m), want, `mass ${mass}`);
    assert.equal(m.emissiveIntensity, 0.75, 'authored intensity kept');
  }
});

test('player and friendly hulls keep cool trim', () => {
  for (const team of [0, 2]) {
    const palette = paletteFor({ team, mass: 20, radius: 10 });
    assert.equal(palette.trimEmissive, undefined);
    const base = cyanTrim();
    const m = sharedMaterialFor(base, tags, palette);
    assert.equal(hex(m), base.emissive.getHex());
  }
});

test('ten hostile Wasps share one warm material per source and family', () => {
  const base = cyanTrim();
  const seen = new Set();
  for (let i = 0; i < 10; i++) seen.add(sharedMaterialFor(base, tags, paletteFor(hostile(10))));
  assert.equal(seen.size, 1);
  const other = sharedMaterialFor(base, tags, paletteFor(hostile(120)));
  assert.notEqual(other, [...seen][0]);
  const friendly = sharedMaterialFor(base, tags, paletteFor({ team: 0, mass: 10, radius: 10 }));
  assert.notEqual(friendly, [...seen][0]);
});

test('already warm or non-emissive materials are not recoloured', () => {
  const palette = paletteFor(hostile(10));
  const warm = new THREE.MeshStandardMaterial({ emissive: new THREE.Color(0xff8800), emissiveIntensity: 1 });
  hostileWarmTrim(warm, warm, palette);
  assert.equal(warm.emissive.getHex(), 0xff8800);
  const plain = new THREE.MeshStandardMaterial({ color: 0x336699 });
  hostileWarmTrim(plain, plain, palette);
  assert.equal(plain.emissive.getHex(), 0);
});
