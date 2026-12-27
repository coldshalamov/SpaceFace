import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3 } from 'three';
import { ALIEN_SITES } from '../src/data/alienEcology.js';
import { buildAlienGrowthProp } from '../src/render/faunaVisuals.js';
import { buildFallbackPlaceProp } from '../src/render/proceduralPlaces.js';

const growth = (id, radius = 10) => buildAlienGrowthProp('alien_growth_' + id, radius);

test('neighbouring roots face different bearings without changing geometry on a revisit', () => {
  const place = id => buildFallbackPlaceProp({ id, radius:10, data:{placeId:'alien_growth_nerve_lace'} }).children[0];
  const a = place(273), b = place(274), revisit = place(273), seam = place();
  assert.notEqual(a.rotation.y, b.rotation.y);
  assert.equal(a.rotation.y, revisit.rotation.y);
  assert.equal(a.scale.y, revisit.scale.y);
  assert.equal(seam.rotation.y, 0);
  assert.equal(seam.scale.y, 1);
  for (const root of [a, b, revisit, seam]) for (const part of root.children) part.material.dispose();
});

test('the living dock shares the shaped skin across scales and keeps each growth within two draws', () => {
  const modules = new Set(Object.values(ALIEN_SITES).flatMap(site => site.morphologyMix || []));
  for (const id of modules) {
    const small = growth(id, 5), large = growth(id);
    assert.ok(large.children.length >= 1 && large.children.length <= 2, id);
    const box = new Box3().setFromObject(large);
    assert.ok(box.min.y < 0 && box.max.y > 0, id + ' has roots at the attachment');
    assert.ok(Math.max(-box.min.x, -box.min.z, box.max.x, box.max.z) < 11 && box.max.y < 22, id);
    let triangles = 0;
    for (const [i, mesh] of large.children.entries()) {
      const twin = small.children[i], geometry = mesh.geometry;
      assert.ok(geometry === twin.geometry && geometry.userData.spacefaceSharedAsset);
      assert.ok(mesh.material !== twin.material && mesh.receiveShadow);
      assert.equal(mesh.scale.x, twin.scale.x * 2);
      triangles += geometry.index.count / 3;
      const { position, normal, uv } = geometry.attributes;
      assert.equal(uv.count, position.count);
      assert.equal(normal.count, position.count);
      for (const attribute of [position, normal, uv]) assert.ok(attribute.array.every(Number.isFinite), id);
      mesh.material.dispose();
      twin.material.dispose();
    }
    assert.ok(triangles <= 900, id);
  }
});

test('the reactor has a lit heart behind a separate shell, the severed crown has no live tissue', () => {
  const core = growth('red_core'), dead = growth('dead_crown'), lure = growth('false_cable');
  const [cage, heart] = core.children;
  assert.ok(cage.material.emissiveIntensity < .1 && heart.material.emissiveIntensity > 1);
  assert.ok(new Box3().setFromObject(cage).containsBox(new Box3().setFromObject(heart)));
  assert.ok(dead.children.every(part => part.material.emissive.getHex() === 0));
  const bait = lure.children.find(part => part.material.emissiveIntensity > .5);
  assert.ok(bait.position.x > 6 && bait.scale.x < 2, 'the cable ends in a small lure off the centreline');
  for (const root of [core, dead, lure]) for (const part of root.children) part.material.dispose();
});
