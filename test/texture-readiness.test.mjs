// TEXTURE-LATE-1: the draw-ready rule — a body is not drawn before its maps can be sampled.
//
// These fixtures pin the verdict the presented draw guard uses. A material whose map exists
// but whose pixels are absent draws its raw color factor (the owner's gold flash), so the rule
// has to name every way three can fail to sample: no image, an image still decoding, a
// compressed texture with no transcoded mips, and a decoded texture with no GPU copy on this
// renderer. No game boots here.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TEXTURE_DRAW_SLOTS,
  collectMaterialTextures,
  materialTextureFault,
  materialTextureSlots,
  textureReadinessFault,
} from '../src/render/textureReadiness.js';

// A renderer stub with three's WebGLProperties surface: get() returns the per-texture record.
function rendererWith(records = new Map()) {
  return {
    properties: {
      get(texture) {
        if (!records.has(texture)) records.set(texture, {});
        return records.get(texture);
      },
    },
    records,
  };
}

function texture(props = {}) {
  return {
    isTexture: true,
    uuid: props.uuid || `tex-${Math.random().toString(36).slice(2)}`,
    version: props.version ?? 1,
    image: props.image ?? { width: 4, height: 4, complete: true },
    mipmaps: props.mipmaps ?? [],
    isCompressedTexture: props.isCompressedTexture === true,
    isRenderTargetTexture: props.isRenderTargetTexture === true,
    ...props,
  };
}

function uploaded(renderer, tex) {
  const record = renderer.properties.get(tex);
  record.__webglTexture = { id: 'gl' };
  record.__version = tex.version;
  return tex;
}

test('a texture with no pixels yet is not draw-ready, and the reason names why', () => {
  const renderer = rendererWith();
  assert.equal(textureReadinessFault(texture({ image: null }), renderer), 'no-image');
  assert.equal(textureReadinessFault(texture({ image: { width: 8, height: 8, complete: false } }), renderer), 'decoding');
  assert.equal(textureReadinessFault(texture({ isCompressedTexture: true, image: { width: 8, height: 8 }, mipmaps: [] }), renderer), 'transcoding');
});

test('a decoded texture with no GPU copy on this renderer is not draw-ready', () => {
  const renderer = rendererWith();
  const tex = texture();
  assert.equal(textureReadinessFault(tex, renderer), 'not-uploaded', 'three would upload inside the draw');
  // A version-0 texture is never uploaded by three at all.
  assert.equal(textureReadinessFault(texture({ version: 0 }), renderer), 'not-uploaded');
  // A stale record (the texture was re-versioned) is not proof of the current pixels.
  const stale = texture();
  uploaded(renderer, stale);
  stale.version += 1;
  assert.equal(textureReadinessFault(stale, renderer), 'not-uploaded');
});

test('a package texture whose CPU mirror was released after upload stays draw-ready', () => {
  // packageCpuDetach empties mipmaps/source.data once the GPU copy is proven; three binds the
  // live WebGLTexture without reading bytes. The fleet is in this state every frame.
  const renderer = rendererWith();
  const compressed = texture({ isCompressedTexture: true, image: { width: 8, height: 8 }, mipmaps: [] });
  uploaded(renderer, compressed);
  assert.equal(textureReadinessFault(compressed, renderer), null, 'an uploaded compressed texture needs no mip leftovers');
  const plain = texture({ image: null });
  uploaded(renderer, plain);
  assert.equal(textureReadinessFault(plain, renderer), null, 'an uploaded plain texture needs no source image');
});

test('a decoded, uploaded texture is draw-ready; render targets and video are never gated', () => {
  const renderer = rendererWith();
  assert.equal(textureReadinessFault(uploaded(renderer, texture()), renderer), null);
  const compressed = texture({ isCompressedTexture: true, image: { width: 8, height: 8 }, mipmaps: [{ width: 8, height: 8, data: new Uint8Array(64) }] });
  assert.equal(textureReadinessFault(uploaded(renderer, compressed), renderer), null);
  assert.equal(textureReadinessFault(texture({ isRenderTargetTexture: true, image: null }), renderer), null);
  assert.equal(textureReadinessFault(texture({ isVideoTexture: true, image: null }), renderer), null);
  assert.equal(textureReadinessFault(texture({ isExternalTexture: true, image: null }), renderer), null);
  // A canvas map is painted by the app just before its draw and re-versions on every repaint.
  assert.equal(textureReadinessFault(texture({ isCanvasTexture: true, image: null }), renderer), null);
  // A DataTexture is a per-frame GPU parameter buffer (thruster ribbon rows), not an asset map:
  // it re-versions every update, so its stored proof is stale by construction and it must draw.
  assert.equal(textureReadinessFault(texture({ isDataTexture: true, image: { data: new Uint8Array(16), width: 4, height: 1 } }), renderer), null);
  assert.equal(textureReadinessFault(null, renderer), null);
  assert.equal(textureReadinessFault({}, renderer), null, 'a non-texture slot value is not a map');
});

test('a DataTexture is draw-ready: its bytes are in memory, and dynamic tables version every frame', () => {
  const renderer = rendererWith();
  // The player thruster ribbons' path/centre tables are DataTextures updated with needsUpdate
  // every frame. Their stored GPU version is stale by construction, so the draw guard used to
  // refuse those correct ribbons for the whole Adventure flight (2352 refusals, then fail-open).
  const dynamic = texture({ isDataTexture: true, image: { data: new Float32Array(16), width: 4, height: 1 }, version: 37 });
  assert.equal(textureReadinessFault(dynamic, renderer), null);
  const material = {
    isMaterial: true, name: 'SF_RibbonTrailBatch',
    uniforms: { uPathTex: { value: dynamic }, uCenterTex: { value: texture({ isDataTexture: true, image: { data: new Float32Array(8), width: 2, height: 1 } }) } },
  };
  assert.equal(materialTextureFault(material, renderer), null, 'a shader table surface is not late texture admission');
});

test('the material verdict names the first unready slot, base color first', () => {
  const renderer = rendererWith();
  const ready = uploaded(renderer, texture({ name: 'base' }));
  const pending = texture({ name: 'roughness' });
  const material = {
    isMaterial: true,
    name: 'Material_Hull',
    map: ready,
    normalMap: null,
    roughnessMap: pending,
    metalnessMap: pending,
  };
  const fault = materialTextureFault(material, renderer);
  assert.equal(fault.slot, 'roughnessMap');
  assert.equal(fault.reason, 'not-uploaded');
  assert.equal(fault.texture, pending, 'the exact texture is named so the upload lane can take it');

  const noBase = materialTextureFault({ isMaterial: true, map: texture({ name: 'albedo', image: null }) }, renderer);
  assert.deepEqual([noBase.slot, noBase.reason], ['map', 'no-image'], 'a missing base color is named as map, not as a later slot');

  assert.equal(materialTextureFault({ isMaterial: true, name: 'factor-only', map: null }, renderer), null,
    'a material that intentionally samples no map is ready');
});

test('shader uniform maps count as material maps', () => {
  const renderer = rendererWith();
  const map = uploaded(renderer, texture({ name: 'base' }));
  const stencil = texture({ name: 'stencil' });
  const material = {
    isMaterial: true, name: 'Hull_Illustrated', map,
    uniforms: { sfStencilMap: { value: stencil }, sfUnused: { value: null } },
  };
  const fault = materialTextureFault(material, renderer);
  assert.equal(fault.slot, 'uniform:sfStencilMap');
  assert.equal(fault.texture, stencil);
});

test('a packed ORM texture needs one live GPU proof per material draw', () => {
  const renderer = rendererWith();
  const base = uploaded(renderer, texture());
  const orm = uploaded(renderer, texture());
  const material = { isMaterial: true, version: 1, map: base, roughnessMap: orm, metalnessMap: orm, aoMap: orm };
  const get = renderer.properties.get;
  const reads = [];
  renderer.properties.get = (tex) => { reads.push(tex); return get(tex); };

  assert.equal(materialTextureFault(material, renderer), null);
  assert.deepEqual(reads, [base, orm]);
  assert.deepEqual(materialTextureSlots(material).map(({ slot }) => slot),
    ['map', 'roughnessMap', 'metalnessMap', 'aoMap']);

  // Recheck the live texture even when the material roster has not changed.
  orm.version++;
  assert.deepEqual(materialTextureFault(material, renderer),
    { slot: 'roughnessMap', texture: orm, reason: 'not-uploaded' });

  const nextOrm = uploaded(renderer, texture());
  material.roughnessMap = nextOrm;
  material.version++;
  assert.deepEqual(materialTextureFault(material, renderer),
    { slot: 'metalnessMap', texture: orm, reason: 'not-uploaded' });
});

test('the texture collector returns slots and uniforms once each', () => {
  const shared = texture({ name: 'shared' });
  const normal = texture({ name: 'normal' });
  const material = {
    isMaterial: true,
    map: shared,
    normalMap: normal,
    roughnessMap: shared,
    uniforms: { sfStencilMap: { value: shared }, sfOther: { value: texture({ name: 'other' }) } },
  };
  const out = collectMaterialTextures(material, []);
  assert.equal(out.length, 3, 'map+roughnessMap+uniform share one entry');
  assert.ok(out.includes(shared) && out.includes(normal));
  assert.equal(out.filter((t) => t === shared).length, 1);
});

test('every slot the collector checks is a real three material slot name', () => {
  // Keep the list honest: three's material dump has these; a typo here would silently skip a map.
  for (const slot of TEXTURE_DRAW_SLOTS) assert.match(slot, /^[a-z][A-Za-z]+Map$|^map$/, slot);
  assert.ok(TEXTURE_DRAW_SLOTS.includes('map'));
  assert.ok(TEXTURE_DRAW_SLOTS.includes('emissiveMap'));
  assert.ok(TEXTURE_DRAW_SLOTS.includes('metalnessMap'));
});
