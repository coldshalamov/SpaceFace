// The light hulls keep their paint as bytes on the chip.
// This holds it to what was drawn when the paint was floats.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightHulls, createLightHullMaterial, ensureLightHullBytes } from '../src/render/lightHulls.js';

const f = Math.fround;
const bytes = await ensureLightHullBytes();

function compiled(material) {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
}

/** The hull file read the way the float decode read it, so the reference owes nothing to the new code. */
function floats() {
  const length = new DataView(bytes).getUint32(0, true);
  const table = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
  return table.map(({ name, verts, tris, offset }) => {
    const paint = new Uint8Array(bytes, 4 + length + offset + verts * 6 + tris * 6, verts * 8);
    const color = new Float32Array(verts * 3), glow = new Float32Array(verts * 3), surface = new Float32Array(verts * 2);
    for (let i = 0; i < verts; i++) {
      for (let k = 0; k < 3; k++) {
        color[i * 3 + k] = (paint[i * 8 + k] / 255) ** 2;
        glow[i * 3 + k] = 8 * (paint[i * 8 + 3 + k] / 255) ** 2;
      }
      surface[i * 2] = paint[i * 8 + 6] / 255;
      surface[i * 2 + 1] = paint[i * 8 + 7] / 255;
    }
    return { name, verts, color, glow, surface };
  });
}

test('every vertex of every hull decodes to the float paint, far inside 1/255 of a displayed step', () => {
  const material = createLightHullMaterial();
  const { vertexShader } = compiled(material);
  // The arithmetic mirrored below is this text.
  for (const line of ['vColor = vec4(vColor.rgb * color.rgb, 1.0);', 'vGlow = 8.0 * (aGlow.rgb * aGlow.rgb);',
    'vec2 aSurface = vec2(color.a, aGlow.a);', 'vSurface = aSurface;']) assert.ok(vertexShader.includes(line), line);
  assert.ok(vertexShader.indexOf('#include <color_vertex>') < vertexShader.indexOf('vColor = vec4(vColor.rgb'));
  const hulls = createLightHulls(bytes, material);
  const most = { color: 0, glow: 0, surface: 0 };
  let vertices = 0, size = 0;
  for (const want of floats()) {
    const { geometry } = hulls.get(want.name);
    const color = geometry.getAttribute('color'), glow = geometry.getAttribute('aGlow');
    for (const attribute of [color, glow]) {
      assert.ok(attribute.array instanceof Uint8Array && attribute.normalized && attribute.itemSize === 4);
      assert.equal(attribute.count, want.verts);
    }
    assert.equal(geometry.getAttribute('aSurface'), undefined);
    size = geometry.getAttribute('position').itemSize * 4 + color.itemSize + glow.itemSize;
    for (let i = 0; i < want.verts; i++) {
      const c = (k) => f(color.array[i * 4 + k] / 255), g = (k) => f(glow.array[i * 4 + k] / 255);
      for (let k = 0; k < 3; k++) {
        most.color = Math.max(most.color, Math.abs(f(c(k) * c(k)) - want.color[i * 3 + k]));
        most.glow = Math.max(most.glow, Math.abs(f(8 * f(g(k) * g(k))) - want.glow[i * 3 + k]));
      }
      most.surface = Math.max(most.surface, Math.abs(c(3) - want.surface[i * 2]), Math.abs(g(3) - want.surface[i * 2 + 1]));
    }
    vertices += want.verts;
  }
  assert.equal(size, 20, 'bytes a vertex, normals and indices aside');
  // The steepest the screen's curve gets is 12.92 (near black), so this bounds the difference in displayed steps.
  const steps = 12.92 * 255 * Math.max(most.color, most.glow);
  console.log(`# ${vertices} vertices; largest difference colour ${most.color}, glow ${most.glow}, surface ${most.surface}; <= ${steps} of a displayed step`);
  assert.ok(steps < 1 / 255);
  assert.equal(most.surface, 0);
  hulls.dispose();
});
