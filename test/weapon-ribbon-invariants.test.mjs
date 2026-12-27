import assert from 'node:assert/strict';
import test from 'node:test';

// Actual pre-hoist buffers: preserve every Float32 attribute byte, topology and lifetime.
import { createHash } from 'node:crypto';
import { BufferAttribute } from 'three';
import { createBufferPublisher } from '../src/render/dynamicBufferRanges.js';
import { WeaponRibbonPool, RIBBON_PROFILE } from '../src/render/weapons/ribbonPool.js';

test('sparse ribbon order survives budget hiding, detached tails and slot reuse across 32-slot boundaries', (t) => {
  const pool = new WeaponRibbonPool(null, { capacity: 67, segments: 8 });
  t.after(() => pool.dispose());
  const spawn = (entityId, worldEpoch = 1) => pool.spawn({ entityId, worldEpoch, x: 0, y: 1, z: entityId, linger: 0.2 });
  for (let i = 0; i < pool.capacity; i++) spawn(i);
  pool.setBudgetActive(true);
  pool.update(0);
  assert.equal(pool.drawSlots[66], -1, 'the last history starts outside the admission budget');
  const survivors = [1, 31, 32, 63, 66];
  for (let i = 66; i >= 0; i--) if (!survivors.includes(i)) pool.release(i);
  pool.update(0.21);
  assert.equal(pool.live, survivors.length);
  assert.deepEqual(survivors.map(i => pool.drawSlots[i]), [0, 1, 2, 3, 4]);

  spawn(66, 2); // wrapped cursor, new epoch, old tail no longer in byEntity
  pool.update(0.05);
  assert.equal(pool.byEntity.get(66), 0);
  assert.equal(pool.drawSlots[0], 0);
  assert.equal(pool.drawSlots[66], 5);
  for (const id of survivors) pool.release(id);
  pool.update(0.21);
  assert.equal(pool.live, 0);
  assert.equal(pool.mesh.visible, false);
  spawn(90);
  pool.update(0);
  assert.equal(pool.live, 1);
  pool.clear();
  spawn(91);
  pool.update(0);
  assert.equal(pool.live, 1);
  assert.equal(pool.drawSlots[0], 0);
});

const views = [
  { name: 'near', camera: { x: 3, y: 4, z: -5 }, fov: 50, height: 1000 },
  { name: 'far-wide', camera: { x: -8000, y: 3000, z: 9000 }, fov: 113, height: 317 },
  { name: 'near-zero-fov', camera: { x: 0, y: 0, z: 0 }, fov: 0, height: 1 },
  { name: 'invalid-tuning', camera: { x: NaN, y: Infinity, z: undefined }, fov: NaN, height: NaN },
];

function ribbonWitness(profile, view) {
  const pool = new WeaponRibbonPool(null, { capacity: 4, segments: 24 });
  const hash = createHash('sha256');
  // Original witnesses include upload metadata alongside the vertex bytes.
  // Unpack into their original five arrays here to keep the goldens. The
  // real single-stream upload is checked in weapon-source-identity.
  const source = pool.geometry.attributes;
  const plane = { position: source.position, color: source.color, alpha: source.aAlpha,
    normal: source.aRibNormal, shape: source.aShape };
  const data = {};
  const attributes = Object.entries(plane).map(([key, attr]) => {
    data[key] = new Float32Array(attr.count * attr.itemSize);
    return new BufferAttribute(data[key], attr.itemSize);
  });
  const publishers = attributes.map(attr => createBufferPublisher(attr));
  let previousLive = 0;
  const record = () => {
    for (const [key, attr] of Object.entries(plane)) {
      const input = new Uint32Array(attr.data.array.buffer);
      const output = new Uint32Array(data[key].buffer);
      let j = 0;
      for (let i = attr.offset; i < input.length; i += attr.data.stride) {
        for (let k = 0; k < attr.itemSize; ++k) output[j++] = input[i + k];
      }
    }
    let uploadedBytes = 0;
    if (pool.live || previousLive) {
      for (const publish of publishers) uploadedBytes += publish(0, source.position.count);
    }
    previousLive = pool.live;
    for (const key of ['position', 'color', 'alpha', 'uv', 'normal', 'shape', 'hist', 'histLen',
      'age', 'phase', 'lingerAge', 'alive', 'entityIds', 'drawSlots']) {
      const array = data[key] ?? pool[key];
      hash.update(key);
      hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
    }
    const index = pool.geometry.index.array;
    hash.update(Buffer.from(index.buffer, index.byteOffset, index.byteLength));
    // The historical witness submitted the full final slot. Prove every
    // index omitted today references zero coverage before replaying that
    // submission count into the unchanged byte and topology witness.
    const full = pool.live * (pool.segments - 1) * (pool.sectionVertices - 1) * 6;
    const { start, count } = pool.geometry.drawRange;
    assert.equal(start, 0);
    assert.ok(count >= 0 && count <= full && count % 6 === 0);
    for (let i = count; i < full; i++) assert.equal(data.alpha[index[i]], 0);
    hash.update(JSON.stringify({ live: pool.live, visible: pool.mesh.visible,
      drawRange: { start, count: full }, modulation: pool.material.uniforms.uModulation.value,
      uploadedBytes, byEntity: [...pool.byEntity],
      attributes: attributes.map(attribute => ({ version: attribute.version, ranges: attribute.updateRanges })) }));
  };
  try {
    pool.setCamera({ fov: view.fov }, view.height);
    if (view.name === 'invalid-tuning') {
      pool._fovDeg = view.fov;
      pool._viewportHeight = view.height;
    }
    for (let i = 0; i < 4; i++) {
      pool.spawn({ entityId: 17 + i, x: i - 1, y: i * 0.3, z: -i,
        width: [0.18, 0.38, 0.57, 0.9][i], linger: 0.2 + i * 0.07,
        colorHead: '#18b4ef', colorTail: '#d53b21', profile });
    }
    pool.update(1 / 60, view.camera);
    record();
    // Partial and full histories include straight, curved, vertical and stationary paths.
    for (let s = 1; s < 29; s++) {
      pool.pushHead(17, s * 0.7, 0.3, -s * 0.2);
      pool.pushHead(18, 3 * Math.sin(s * 0.2), Math.cos(s * 0.17), s * 0.4);
      pool.pushHead(19, 1, s * 0.6, -2);
      pool.pushHead(20, 2, 0.9, -3);
      if (s === 8 || s === 28) { pool.update(1 / 30, view.camera); record(); }
    }
    pool.release(18);
    pool.update(0.031, view.camera, { id: 'reduced-motion' });
    record();
    pool.update(-0.01, null, { id: 'reduced-flash' });
    record();
    pool.update(NaN, { x: 1e8, y: -2e8, z: 3e8 }, { id: 'reduced-motion-and-flash' });
    record();
    pool.update(0.3, view.camera);
    record();
    for (const id of [17, 19, 20]) pool.release(id);
    pool.update(2, view.camera);
    record();
    pool.update(1 / 60, view.camera);
    record();
    return hash.digest('hex');
  } finally { pool.dispose(); }
}


// Rebaked for the deliberate ribbon changes after the Oct-15 hoist: 1373316a71 (changed-range
// uploads), 46bc6ab65d FX-36 wake signatures, c04186cea8 (streamed sections, uncleared retired
// tails) and 10595151ad (endcap stop). The witness invariants above (zero alpha beyond the
// submitted range, lifecycle) still gate every record; frame-truth passes on the same pool.
const EXPECTED = {
  "CORD/near": "b312a13cc5f5f9d6c1eeedb912048fcc7bb355055a9edc9e5b42f3fb9694ff9c",
  "CORD/far-wide": "dbb9b683cd71da418b78f19c6390de834453d3c9b3af7c432171796406438ca0",
  "CORD/near-zero-fov": "2de4654f4132c9d03af4bb1c8abb09fdd96a8f14270518b2618ab62bfdc2349c",
  "CORD/invalid-tuning": "288087543348080917afea98da2ee7d755b38c3467e97e6fbbaa3b772a693505",
  "BRAID/near": "1f2669e79476b80b2de2edaa840f25484a6e68d774a8249456a1ab6549bdfc3c",
  "BRAID/far-wide": "361a7013dead3318cdef80cc30bf8cefac18ecd14363856e6d210518af9a4622",
  "BRAID/near-zero-fov": "c88b2c8e4e1eaca5405ed139be28de5ac7d5780abdbf9df12c4aab982979d8c5",
  "BRAID/invalid-tuning": "8824bd5bce9ffb88f23f64489c4ef8cc393b4b22c7d6a8e0e757998be6f01b9f",
  "FORK/near": "c377b7ce9f6291fcee72d791784de602231f6f54b6e95acc7d7b45f80ca357a9",
  "FORK/far-wide": "26657305774d3be40f32377533fada96225cd3e94cc9a0d33722e90063ad7f47",
  "FORK/near-zero-fov": "164a06d4cb7860d9f2739ccc6c5c7c7494a1008686300b18823282161c659f0d",
  "FORK/invalid-tuning": "ae45bbbe40a241d9a2d7f8a3f011e4add468ac1f4562aba441a4b61c569f295a",
  "SHEET/near": "59ded86027c7821bc8bf6e9afecedcae40684021033cd7ee49c9f2b53385ad52",
  "SHEET/far-wide": "ab6a5178a4ad324f78bc2c01c605003b16a3b0088b8c687603466627ce2ba398",
  "SHEET/near-zero-fov": "40272368776751aa303da0cfecd8f356a6229743b06f17db46b723947c86ae03",
  "SHEET/invalid-tuning": "8fa5b6037554f6e659466595e7e08c45b36d172207284a4726e732d0f585b7c7",
  "FILAMENT/near": "6f3d482410240ab32fe7abaead33686884b4151d37b7863a0a2c7af05df16aeb",
  "FILAMENT/far-wide": "eeb33b2f1bd9f43bde8c256f5284655d21e8a1333adb52fd1d59b76513ad75aa",
  "FILAMENT/near-zero-fov": "6b89299dacf53730d195e4625939c78912a5bdd217593b409495efbf8bb42028",
  "FILAMENT/invalid-tuning": "9eb5020f505bf0ba3c2868c29575d5dc7da533c912c2307e83b043fa160a63e8"
};

for (const [name, profile] of Object.entries(RIBBON_PROFILE)) {
  for (const view of views) {
    test(`ribbon buffers preserve authored ${name} geometry and lifecycle at ${view.name}`, () => {
      assert.equal(ribbonWitness(profile, view), EXPECTED[`${name}/${view.name}`]);
    });
  }
}
