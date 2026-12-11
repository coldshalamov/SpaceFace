import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  ROCK_TRIPLANAR_FAMILIES,
  installTriplanarRock,
} from '../src/render/rockTriplanar.js';

// A foreground ice-substance rock near Helios (ast_common_rock stamped substance 'ice', and
// ast_icy bodies) read as a translucent blue-white hologram: the ice triplanar family multiplied
// its already-pale albedo by a >1.4 tint, lifted pale facets with frost, and ran roughness 0.44,
// so the environment washed the diffuse out. Solid rock instead: near-unity tint (proper
// diffuse), stone roughness, a whisper of frost, and the tight rim kept — opaque throughout.
// installTriplanarRock is the exact producer both paths call (astMaterial for procedural rocks,
// authoredMaterialProfiles for place rocks), so the surface is driven through it here.
function iceRockMaterial(color, roughness) {
  const material = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
  assert.equal(installTriplanarRock(material, 'ice', { flatColor: ROCK_TRIPLANAR_FAMILIES.ice.flat }), true);
  return material;
}

function shaderUniformsFor(material) {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, null);
  return shader.uniforms;
}

for (const [label, color, roughness] of [
  // ast_icy def colour/roughness as astMaterial hands it to the install.
  ['ast_icy leaf', 0x8fd8f0, 0.46],
  // Untinted ast_common_rock (white def) stamped substance 'ice' — the Helios foreground rock.
  ['common rock stamped ice', 0xffffff, 0.88],
]) {
  test(`${label}: opaque solid ice rock — proper diffuse, stone roughness, tight rim`, () => {
    const material = iceRockMaterial(color, roughness);
    assert.equal(material.userData.spacefaceTriplanarRock, 'ice');
    assert.equal(material.transparent, false, 'no transparency');
    assert.equal(material.opacity, 1);
    assert.equal(material.depthWrite, true);

    const uniforms = shaderUniformsFor(material);
    assert.ok(uniforms.sfTpRough.value >= 0.75, `family roughness is stone, got ${uniforms.sfTpRough.value}`);
    assert.ok(uniforms.sfTpTint.value.x <= 1.2 && uniforms.sfTpTint.value.y <= 1.3 && uniforms.sfTpTint.value.z <= 1.45,
      `tint no longer blows the pale albedo out (got ${uniforms.sfTpTint.value.toArray().join(',')})`);
    assert.ok(uniforms.sfTpFrost.value <= 0.15, `frost lift is a whisper, got ${uniforms.sfTpFrost.value}`);
    assert.ok(uniforms.sfTpContrast.value >= 1.45, `diffuse contrast carries the form, got ${uniforms.sfTpContrast.value}`);
    const rim = uniforms.sfTpRim.value;
    assert.ok(rim.x > 0 && rim.y > 0 && rim.z > 0, 'the tight rim stays: silhouette separates from space');
    const flat = uniforms.sfTpFlatColor.value;
    const flatLum = flat.r * 0.2126 + flat.g * 0.7152 + flat.b * 0.0722;
    assert.ok(flatLum < 0.4, `maps-off branch is solid stone, not pale placeholder (lum ${flatLum.toFixed(2)})`);
  });
}

test('the ice family spec itself is solid: diffuse nearer unity, stone rough, dark maps-off flat', () => {
  const ice = ROCK_TRIPLANAR_FAMILIES.ice;
  assert.ok(Math.max(...ice.tint) <= 1.15, `tint near unity, got ${ice.tint}`);
  assert.ok(ice.rough >= 0.75);
  assert.ok(ice.contrast >= 1.45);
  assert.ok(ice.frost <= 0.15);
  assert.ok(ice.rim.some((channel) => channel > 0), 'rim present');
  const flatLum = ((ice.flat >> 16 & 255) * 0.2126 + (ice.flat >> 8 & 255) * 0.7152 + (ice.flat & 255) * 0.0722) / 255;
  assert.ok(flatLum < 0.62, `maps-off flat colour is solid stone, not pale placeholder (lum ${flatLum.toFixed(2)})`);
});
