import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LinearFilter, NearestFilter } from 'three';


import {
  CAS_FRAG,
  CAS_SHARPNESS,
  applyCasSetup,
  createCasUniforms,
  drawCas,
  resolveCasSharpenActive,
} from '../src/render/cas.js';
import { FFX_A_H, FFX_CAS_H } from '../src/render/casHeaders.generated.js';
import { buildCasHeadersModule } from '../scripts/build-cas-shader.mjs';

const _bits = new ArrayBuffer(4);
const _f32 = new Float32Array(_bits);
const _u32 = new Uint32Array(_bits);
function f2u(f) { _f32[0] = f; return _u32[0]; }
function u2f(u) { _u32[0] = u; return _f32[0]; }

test('only near-native, linearly filtered targets use the compact reconstruction', () => {
  const uniforms = createCasUniforms();
  const pass = { render: () => uniforms.uCubic.value && !uniforms.uNoScaling.value };
  const frame = { minFilter: LinearFilter, magFilter: LinearFilter };
  const draw = w => drawCas(null, pass, { uniforms }, frame, w, w * 9 / 16, 1920, 1080, null);
  assert.equal(draw(1600), true);
  frame.magFilter = NearestFilter;
  assert.equal(draw(1600), false);
  frame.magFilter = LinearFilter;
  assert.equal(draw(1280), true);
  assert.equal(draw(960), false);
  assert.equal(draw(1920), false);
  assert.equal(uniforms.tSrc.value, null);
});

function rendererHarness() {
  const events = [];
  let activeTarget = null;
  const name = (t) => (t ? `${t.width}x${t.height}` : 'screen');
  const renderer = {
    capabilities: { isWebGL2: true, maxSamples: 0 },
    autoClear: true,
    setRenderTarget(t) { activeTarget = t; events.push(`target:${name(t)}`); },
    getRenderTarget() { return activeTarget; },
    clear() { events.push(`clear:${name(activeTarget)}`); },
    render(scene) {
      if (renderer.autoClear) renderer.clear();
      events.push(`render:${scene && scene.kind || 'quad'}:${name(activeTarget)}`);
    },
  };
  return { renderer, events };
}

test('CAS gate: below-display-resolution frames sharpen, full-res and supersampled frames do not', () => {
  // renderScale 0.5 on a 1x display, dyn-res dip on a 2x display, DPR cap below native.
  assert.equal(resolveCasSharpenActive(960, 540, 1920, 1080), true);
  assert.equal(resolveCasSharpenActive(1920, 1080, 3840, 2160), true);
  assert.equal(resolveCasSharpenActive(1280, 720, 1920, 1080), true);
  // Full-res frames are left alone.
  assert.equal(resolveCasSharpenActive(1920, 1080, 1920, 1080), false);
  assert.equal(resolveCasSharpenActive(1280, 720, 1280, 720), false);
  // Supersampled frames are left alone too (renderScale > 1).
  assert.equal(resolveCasSharpenActive(3840, 2160, 1920, 1080), false);
  // Missing/zero display footprint means "no evidence of below-res" — off.
  assert.equal(resolveCasSharpenActive(640, 360, 0, 0), false);
  assert.equal(resolveCasSharpenActive(640, 360, undefined, undefined), false);
  // Fractional CSS×DPR footprints: a sub-pixel remainder is not an upscale; a full pixel is.
  assert.equal(resolveCasSharpenActive(1600, 900, 1600.5, 900.5), false);
  assert.equal(resolveCasSharpenActive(1600, 900, 1601, 900), true);
  assert.equal(resolveCasSharpenActive(1440, 810, 1600.5, 900.5), true);
});

test('CAS sends only the active AMD FP32 filter to the driver, with both modes in one program', () => {
  const generated = new URL('../src/render/casHeaders.generated.js', import.meta.url);
  assert.equal(readFileSync(generated, 'utf8').replaceAll('\r\n', '\n'), buildCasHeadersModule());
  const vendor = readFileSync(new URL('../vendor/fidelityfx-cas/ffx_cas.h', import.meta.url), 'utf8');
  const operations = new Set(vendor.split('\n').map(line => line.split('//')[0].trim()));
  for (const line of FFX_CAS_H.split('\n')) assert.ok(operations.has(line.trim()), line);
  assert.ok(CAS_FRAG.includes(FFX_A_H) && CAS_FRAG.includes(FFX_CAS_H));
  assert.match(CAS_FRAG, /Copyright .*Advanced Micro Devices/);
  assert.doesNotMatch(CAS_FRAG, /CasSetup\(|CasFilterH\(|bitfieldExtract|CAS_GO_SLOWER/);
  assert.ok(CAS_FRAG.includes('texelFetch(tSrc,clamp('));
  assert.ok(FFX_CAS_H.includes('if(noScaling)'));
  assert.ok(FFX_CAS_H.includes('APrxMedRcpF1('));
  for (const scaling of [true, false]) {
    const call = 'CasFilter(c.r,c.g,c.b,ip,uConst0,uConst1,' + scaling + ')';
    assert.equal(CAS_FRAG.split(call).length, 2);
  }
});

test('applyCasSetup matches the ffx_cas.h CasSetup contract', () => {
  const uniforms = createCasUniforms();
  assert.ok(uniforms.uConst0.value instanceof Uint32Array
    && uniforms.uConst1.value instanceof Uint32Array,
    'constant uniforms carry bit-cast containers');

  applyCasSetup(uniforms, 0, 1280, 720, 1920, 1080);
  const c0 = uniforms.uConst0.value;
  const c1 = uniforms.uConst1.value;
  // const0.xy = input/output ratio; const0.zw = half-texel offset in output space.
  // Constants are float32 bit-cast containers — compare within float32 precision.
  assert.ok(Math.abs(u2f(c0[0]) - 1280 / 1920) < 1e-7);
  assert.ok(Math.abs(u2f(c0[1]) - 720 / 1080) < 1e-7);
  assert.ok(Math.abs(u2f(c0[2]) - (0.5 * (1280 / 1920) - 0.5)) < 1e-7);
  // sharpness 0 -> sharp = -1/8 (AMD default, lower ringing).
  assert.ok(Math.abs(u2f(c1[0]) - (-1 / 8)) < 1e-7);
  // const1.z = 8 * input/output x.
  assert.ok(Math.abs(u2f(c1[2]) - 8 * (1280 / 1920)) < 1e-6);

  // Sharpness saturates: 1 -> -1/5 (maximum, higher ringing).
  applyCasSetup(uniforms, 1, 640, 360, 640, 360);
  assert.ok(Math.abs(u2f(uniforms.uConst1.value[0]) - (-1 / 5)) < 1e-7);
  // Identity sizes -> unit ratio, zero offset.
  assert.equal(u2f(uniforms.uConst0.value[0]), 1);
  assert.equal(u2f(uniforms.uConst0.value[2]), 0);
  applyCasSetup(uniforms, CAS_SHARPNESS, 1280, 720, 1920, 1080);
  const scaledWeight = u2f(uniforms.uConst1.value[0]);
  assert.ok(scaledWeight < -1 / 8 && scaledWeight > -1 / 7, 'a small boost below the high-ringing end');
});
