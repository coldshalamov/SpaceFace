import assert from 'node:assert/strict';
import test from 'node:test';
import { SRGBColorSpace } from 'three';

function stubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 },
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    getImageData(_x, _y, width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    putImageData() {},
    measureText() { return { width: 10 }; },
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    lineWidth: 1,
    globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}

globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? stubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

const { buildFoundryBillet, buildFoundrySpillCrate, createVisualFactory } =
  await import('../src/render/visualFactory.js');

test('Kiln freight shares its plate, merged straps and three faces of paint across crates', () => {
  const crate = buildFoundrySpillCrate({ radius: 18 });
  const other = buildFoundrySpillCrate({ radius: 18 });
  assert.ok(crate.isGroup);
  assert.equal(crate.userData.kind, 'prop');
  assert.equal(crate.userData.roomToy, 'spill_crate');
  assert.equal(crate.children.length, 5);
  assert.ok(crate.children.every(child => child.isMesh));
  const [body, straps, lid, front, back] = crate.children;
  assert.ok(body.castShadow && body.receiveShadow);
  assert.equal(body.material.color.getHex(), 0x3f4a3a);
  assert.equal(straps.material.color.getHex(), 0xd9a23a);
  assert.ok(body.geometry === other.children[0].geometry, 'plate geometry should be shared');
  assert.ok(body.material === other.children[0].material, 'plate material should be shared');
  assert.ok(straps.geometry === other.children[1].geometry, 'merged straps should be shared');
  assert.ok([lid, front, back].every(face => face.geometry.type === 'PlaneGeometry'));
  assert.ok(front.geometry === back.geometry, 'sides should share one plane');
  assert.ok([front, back, other.children[2]].every(face => face.material === lid.material),
    'all faces and crates should share one decal material');
  assert.ok(lid.material.map === lid.material.emissiveMap, 'one texture supplies paint and emission');
  assert.equal(lid.material.map.colorSpace, SRGBColorSpace);
  assert.equal(lid.material.alphaTest, 0.5);

  const billet = buildFoundryBillet({ radius: 40 });
  assert.equal(billet.userData.roomToy, 'billet');
  assert.ok(body.geometry === billet.children[0].geometry, 'reuse the machined billet box');
});

test('the prop factory builds arena crates and billets and keeps unrelated props on fallback', () => {
  const factory = createVisualFactory();
  const prop = (propRole, roomOwner = 'survival-arena') => factory.build({
    type: 'prop', radius: 18, data: { propRole, roomOwner },
  });
  const crate = prop('spill_crate');
  assert.equal(crate.userData.roomToy, 'spill_crate');
  assert.equal(crate.userData.generatedVisualProducer, 'visual-factory-procedural');
  assert.equal(prop('billet').userData.roomToy, 'billet');
  assert.equal(prop('spill_crate', 'other').userData.visualBuildFailed, true);
  assert.equal(prop('unknown').userData.visualBuildFailed, true);
});
