import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FLIGHT_CAPABILITY_PROFILES, createFlightProgramFactory, flightProgramFactory,
  selectFlightProgram,
} from '../src/render/programTable.js';
import { surfaces } from '../src/render/flightPrograms.generated.js';
import { createLightHullMaterial } from '../src/render/lightHulls.js';
import { buildFoundrySpillCrate } from '../src/render/visualFactory.js';
import { runCapturePass, withHeadlessCanvasDocument } from '../scripts/engine/flight-programs.mjs';
import { spacefaceProgramSourceKey } from '../vendor/three.module.js';

function compiled(material, layout) {
  const pass = runCapturePass(THREE, FLIGHT_CAPABILITY_PROFILES.desktop, flightProgramFactory,
    [{ material, layout, label: 'cut' }], { bake: true, pass: 'offscreen', offscreen: true });
  const recipes = [...pass.sources].map(source => source.recipe).filter(r => r && r.shaderID !== 'depth');
  assert.equal(recipes.length, 1);
  return recipes[0];
}

test('a lit surface program holds the alpha cut only for a material that asks for one', () => {
  const p = { shaderID: 'physical', defines: {}, alphaTest: false };
  selectFlightProgram(p);
  assert.equal(p.alphaTest, false);
  assert.equal(p.flightPass[3], 0);
});

test('the crate stencil and an opaque hull never share a program', () => withHeadlessCanvasDocument(async () => {
  const stencil = buildFoundrySpillCrate({ radius: 18 }).children[1].material;
  const solid = stencil.clone();
  solid.onBeforeCompile = stencil.onBeforeCompile;
  solid.customProgramCacheKey = stencil.customProgramCacheKey;
  solid.alphaTest = 0;
  const cut = compiled(stencil), whole = compiled(solid);
  assert.equal(cut.surface, 'illustrated');
  assert.equal(!!cut.alphaTest, true);
  assert.equal(!!whole.alphaTest, false);
  assert.equal(!!compiled(createLightHullMaterial(), 'instanced').alphaTest, false);
  // The hull's painted marks share the body family's one program, cut and all.
  const marks = compiled(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  assert.equal(marks.surface, 'body');
  assert.equal(!!marks.alphaTest, true);
}));

test('a cut material is a miss in a family that declares no cut program', () => {
  const family = surfaces.find(s => s.name === 'illustrated');
  const [vertexShader, fragmentShader] = ['cut vertex', 'cut fragment'];
  const keyed = { ...family, keys: [spacefaceProgramSourceKey(vertexShader, fragmentShader, false)] };
  for (const [alphaTest, declaredCut] of [[false, false], [true, true], [true, false]]) {
    const table = createFlightProgramFactory({
      effects: [], surfaces: [keyed], collection: [{ surface: 'illustrated', alphaTest: declaredCut }],
    });
    const material = { shaderID: 'physical', vertexShader, fragmentShader, alphaTest, uniforms: {} };
    const lookup = table.lookup(material, spacefaceProgramSourceKey);
    assert.equal(!!lookup.missing, alphaTest && !declaredCut);
    table.bind(material, null, spacefaceProgramSourceKey);
    assert.equal(material.flightSurface, lookup.family);
    assert.equal(material.flightProgramMiss?.kind, lookup.missing ? 'surface' : undefined);
  }
});
