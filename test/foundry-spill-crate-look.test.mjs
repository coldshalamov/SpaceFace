import assert from 'node:assert/strict';
import test from 'node:test';
import { SRGBColorSpace, Texture, Vector3, Raycaster } from 'three';
import { planFoundryFurniture } from '../src/data/foundryArenaPlan.js';
import { foundryHallFieldSpot, planFoundryHall } from '../src/data/foundryHall.js';
import { SHIPS } from '../src/data/ships.js';
import { STEEL, publishSteelSheet, steelSheetUv } from '../src/render/arenaSets/foundrySteelSheet.js';
import { FOUNDRY_OPENING_LANES } from '../src/systems/foundryGate.js';
import { lineBodyMassT, linePlayerMassT, lineWeightWord } from '../src/core/flight/lineRelation.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';
import { stubCanvas } from './helpers/canvasStub.mjs';

globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? stubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

const { buildFoundryBillet, buildFoundrySpillCrate, createVisualFactory } =
  await import('../src/render/visualFactory.js');

test('Kiln lifting shoes stand clear of the post and the lid catches stay inside the rim', () => {
  const [steel] = buildFoundrySpillCrate({ radius: 18 }).children;
  const reach = (origin, direction) =>
    new Raycaster(origin.multiplyScalar(18), direction.normalize()).intersectObject(steel)[0].distance / 18;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const corner = y => reach(new Vector3(x,y,z), new Vector3(-x,0,-z));
    assert.ok(corner(0) > Math.max(corner(-.4), corner(.4)) + .05);
    const height = 1 - reach(new Vector3(x*.32,1,z*.48), new Vector3(0,-1,0));
    assert.ok(height > .56 && height < .61);
  }
});

test('Kiln freight shares one lifting cage and one paint draw across crates', () => {
  const crate = buildFoundrySpillCrate({ radius: 18 });
  const other = buildFoundrySpillCrate({ radius: 18 });
  assert.ok(crate.isGroup);
  assert.equal(crate.userData.kind, 'prop');
  assert.equal(crate.userData.roomToy, 'spill_crate');
  assert.equal(crate.children.length, 2);
  assert.ok(crate.children.every(child => child.isMesh));
  const [body, paint] = crate.children;
  assert.ok(body.castShadow && body.receiveShadow);
  assert.ok(body.geometry === other.children[0].geometry, 'plate geometry should be shared');
  assert.ok(body.material === other.children[0].material, 'plate material should be shared');
  const waiting = body.material.map;
  assert.ok(waiting?.isTexture, 'grey plate until the hall sheet lands: the program never changes');
  const sheet = new Texture();
  const retire = publishSteelSheet(sheet);
  assert.equal(body.material.map, sheet, 'the hall sheet reaches a crate built before it landed');
  retire();
  assert.equal(body.material.map, waiting, 'a hall that has gone takes its sheet with it');
  const inside = (island, u, v) => {
    const [left, top] = steelSheetUv(island, 0, 0), [right, bottom] = steelSheetUv(island, 1, 1);
    return u >= left - 1e-6 && u <= right + 1e-6 && v >= bottom - 1e-6 && v <= top + 1e-6;
  };
  const uv = body.geometry.attributes.uv;
  const on = new Set();
  const islands = ['tooth', 'toothOchre', 'column', 'rail', 'flange', 'strap', 'foot', 'spoke', 'shutter'];
  for (let i = 0; i < uv.count; i++) {
    const island = islands.find(name => inside(STEEL[name], uv.getX(i), uv.getY(i)));
    assert.ok(island, 'every corner lands inside a painted plate');
    on.add(island);
  }
  assert.deepEqual(on, new Set(islands));
  assert.ok(paint.geometry === other.children[1].geometry && paint.material === other.children[1].material);
  assert.ok(paint.material.map === paint.material.emissiveMap, 'one texture supplies paint and emission');
  assert.equal(paint.material.map.colorSpace, SRGBColorSpace);
  assert.equal(paint.material.alphaTest, 0.5);
  body.geometry.computeBoundingBox();
  assert.ok(body.geometry.boundingBox.max.distanceTo(new Vector3(.82, .61, .82).multiplyScalar(18)) < 1e-5);
  assert.ok(body.geometry.boundingBox.min.distanceTo(new Vector3(-.82, -.61, -.82).multiplyScalar(18)) < 1e-5);
  for (const axis of [[0,1,0], [0,0,1], [0,0,-1], [1,0,0], [-1,0,0]]) {
    const direction = new Vector3(...axis);
    const start = direction.clone().multiplyScalar(36);
    if (axis[0]) start.y = .084 * 18;
    const ray = new Raycaster(start, direction.negate());
    const steel = ray.intersectObject(body)[0], ink = ray.intersectObject(paint)[0];
    assert.ok(steel && ink, 'the stencil and its stamped panel face the pilot');
    assert.ok(Math.abs(steel.distance - ink.distance - .004 * 18) < 1e-5);
  }

  const billet = buildFoundryBillet({ radius: 40 });
  assert.equal(billet.userData.roomToy, 'billet');
});

test('the prop factory builds arena crates and billets and keeps unrelated props on fallback', () => {
  const factory = createVisualFactory();
  const prop = (propRole, roomOwner = 'survival-arena', roomToyId = null) => factory.build({
    type: 'prop', radius: 18, data: { propRole, roomOwner, roomToyId },
  });
  const crate = prop('spill_crate');
  assert.equal(crate.userData.roomToy, 'spill_crate');
  assert.equal(crate.userData.generatedVisualProducer, 'visual-factory-procedural');
  assert.equal(prop('billet').userData.roomToy, 'billet');
  // Carried out of its round on the Rope it belongs to no room (test/haul-carries-over.test.mjs).
  assert.equal(prop('spill_crate', undefined, 'foundry_spill_crate').userData.roomToy, 'spill_crate');
  assert.equal(prop('spill_crate', 'other').userData.visualBuildFailed, true);
  assert.equal(prop('unknown').userData.visualBuildFailed, true);
});

test('the crate is spilled on the way to the gate in round one only, clear of everything round it', () => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const crates = (wave) => planFoundryFurniture({ hall, wave }).filter((toy) => toy.id === 'foundry_spill_crate');
  assert.equal(crates(1).length, 1);
  assert.equal(crates(2).length + crates(3).length, 0);
  const { pos, radius, mass } = crates(1)[0];
  const off = (a, b) => Math.atan2(a.z - hall.start.z, a.x - hall.start.x) - Math.atan2(b.z - hall.start.z, b.x - hall.start.x);
  const turn = Math.abs(Math.atan2(Math.sin(off(pos, hall.gateDoor.pos)), Math.cos(off(pos, hall.gateDoor.pos))));
  assert.ok(turn < Math.PI / 18, 'on the line from the start to the door');
  for (const rock of hall.openingRocks) {
    assert.ok(Math.hypot(rock.x - pos.x, rock.z - pos.z) - rock.radiusWu - radius >= 40, `clear of the rock at ${rock.x},${rock.z}`);
  }
  assert.ok(foundryHallFieldSpot(hall, pos.x, pos.z, radius), 'on open floor');
  assert.ok(mass <= Math.min(...SHIPS.filter((ship) => ship.starter || ship.id === 'ship_wasp').map((ship) => ship.mass)));
  for (const lane of FOUNDRY_OPENING_LANES) {
    const at = { x: hall.start.x + lane.x, z: hall.start.z + lane.z };
    assert.ok(Math.hypot(at.x - pos.x, at.z - pos.z) > radius + 12, 'no Wasp waits inside the crate');
    assert.ok(Math.hypot(lane.x, lane.z) > 60 && Math.hypot(lane.x, lane.z) < 113, 'inside the first swing');
  }
});

test('a live round one has the crate, and the Rope takes it as a light tow', { timeout: 120_000 }, async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1 });
  t.after(() => runtime.dispose());
  const crates = state.entityList.filter((e) => e.alive !== false && e.data?.propRole === 'spill_crate');
  assert.equal(crates.length, 1);
  const crate = crates[0];
  assert.ok(Math.hypot(crate.pos.x - player.pos.x + 95, crate.pos.z - player.pos.z + 12) < 2, 'on its mark beside the pilot');
  assert.equal(lineWeightWord(lineBodyMassT(crate), linePlayerMassT(state)), 'Light');
  runtime.step(DT);
  const lines = runtime.getSystem('combat').kernel.attachments;
  const made = lines.create({ ownerId: player.id, targetId: crate.id, defId: 'tether_standard',
    sourceWorld: player.pos, targetWorld: crate.pos });
  assert.equal(made.ok, true, made.reason);
});
