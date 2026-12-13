// fh2-x-read-the-enemy-2: hostile engines burn hot. A team-1 hull's drive — plume core to vapor,
// its engine glow, ribbons, retros and control jets — takes its warm trim (light orange, medium amber, heavy red);
// the player and friendlies keep the authored cool drive exactly; the Quiet Ghost keeps its shimmer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { FamilyProductionFleet } from '../src/render/thruster/systems/familyFleet.js';
import { FLOW_FLIPBOOK_FRAGMENT, FLOW_FLIPBOOK_VERTEX } from '../src/render/thruster/materials/flowFlipbookMaterial.js';
import { paletteFor } from '../src/render/partsLibrary.js';
import { HOSTILE_TRIM, FACTION_PALETTES } from '../src/data/palettes.js';
import { THRUSTER_ROLES } from '../src/render/thruster/thrusterAllocator.js';

const rgbOf = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];

const wasp = (extra = {}) => ({
  id: 2, alive: true, type: 'ship', team: 1, pos: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 16,
  data: { lootTableId: 'wasp_swarmer', defId: 'ship_wasp' }, ...extra,
});

// The actual production fleet writer (vfx._updateEnergyPlume -> fleet -> continuous plume), with the
// real engine colour owner; only the scene plumbing around one procedural hull is stubbed.
function fleetHarness(npc) {
  const scene = new THREE.Scene();
  const fleet = new FamilyProductionFleet(THREE, { maxShips: 2, initialShips: 2 });
  fleet.attachToScene(scene);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  scene.add(mesh);
  npc.mesh = mesh;
  const system = Object.create(vfx);
  Object.assign(system, {
    state: { playerId: 1, entities: new Map([[npc.id, npc]]), settings: { video: {} }, render: { scene }, content: {} },
    _scene: scene, _energy: { fleet }, _productionThrusterA11y: {}, _fleetThrusterA11y: {},
    _factionRgbScratch: { r: 0, g: 0, b: 0, warmth: 0 },
    _trailCandidates: [npc], _productionOwnedIds: new Array(2),
    _productionPlumeSockets: [{}, {}], _productionPlumeSocketView: [], _spawnLocalXZ: {},
    _entityLocalXZ: {}, _frameMembrane: null,
    _extendedEngineTrailsEnabled: () => true, _refreshTrailCandidates: () => {},
    _trailContext: () => ({ state: {}, playerId: 1, playerX: 0, playerZ: 0, tableWu: 330 }),
    _trailScreenChecks: () => ({ remaining: 4 }), _engineProfileIdFor: () => 'engine_ion_small',
    _engineDriveFor: () => ({ drive: 1, throttle: 1, boost: 0 }),
    _trailSocketObjects: () => [], _trailSocketWorldPose: () => null,
    _syncPlayerPlumeEventLight: () => {}, _updateProductionRcs: () => {},
  });
  for (let i = 0; i < 30; i++) system._updateEnergyPlume(1 / 60);
  const plume = fleet.familyPlume('engine_ion_small');
  const slots = plume.pool.slots.slice(0, plume.pool.activeCount);
  return {
    system, plume, slots,
    dispose() { fleet.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); },
  };
}

test('a hostile drive burns its warm trim from core to vapor through the live fleet writer', () => {
  const h = fleetHarness(wasp());
  try {
    assert.ok(h.slots.length > 0, 'the hostile hull writes live plume slots');
    const [tr, , tb] = rgbOf(HOSTILE_TRIM.light);
    for (const slot of h.slots) {
      assert.equal(slot.warmth, 1, `${slot.layerRole} carries the hot drive`);
      assert.ok(slot.color[0] > slot.color[2] + 0.3,
        `${slot.layerRole} colour reads warm (${slot.color.map((c) => c.toFixed(2)).join(', ')})`);
    }
    const core = h.slots.find((slot) => slot.layerRole === 'core');
    assert.ok(core && Math.abs(core.color[2] - tb) < 0.35 && core.color[0] >= tr * 0.9,
      'even the core takes the trim instead of a 12% hint over the cool recipe');
    // The warmth reaches the GPU: one interleaved channel the shader reads per instance.
    const batch = h.plume.layerBatches.find((b) => b.writeCount > 0);
    assert.equal(batch.warmth[0], 1);
    assert.equal(batch.backing.array[20], 1, 'warmth rides the packed instance record');
    assert.equal(batch.mesh.geometry.getAttribute('instanceWarmth').itemSize, 1);
  } finally { h.dispose(); }
});

test('the player and friendlies keep the authored cool drive; the Quiet Ghost keeps its shimmer', () => {
  // The authored cool drive: a hull no warm rule touches (no team) through the same writer.
  const reference = fleetHarness(wasp({ team: undefined, data: { defId: 'ship_wasp' } }));
  const authored = reference.slots.map((slot) => [slot.layerRole, [...slot.color]]);
  reference.dispose();
  assert.ok(authored.length > 0);
  for (const npc of [
    wasp({ team: 0, data: { defId: 'ship_wasp' } }),
    wasp({ data: { lootTableId: 'wasp_swarmer', swarmCharacter: { silhouette: 'shimmer', tier: 'light' } } }),
  ]) {
    const h = fleetHarness(npc);
    try {
      assert.deepEqual(h.slots.map((slot) => slot.warmth), h.slots.map(() => 0), 'a cool drive stays cool');
      assert.deepEqual(h.slots.map((slot) => [slot.layerRole, [...slot.color]]), authored,
        'every layer keeps the authored colour exactly');
    } finally { h.dispose(); }
  }
});

test('engine glow, ribbons and flares take the same warm trim by weight class', () => {
  const system = Object.create(vfx);
  system.state = { content: {} };
  assert.equal(system._engineColor(wasp()), '#ff6a2a', 'a light hull burns orange');
  assert.equal(system._engineColor(wasp({ radius: 30, mass: 60, data: {} })), '#ffb02e', 'a medium hull burns amber');
  assert.equal(system._engineColor(wasp({ team: 0 })), '#88AAFF', 'a friendly keeps the cool drive');
  const rgb = { r: 0, g: 0, b: 0, warmth: 0 };
  system._factionThrusterRgbInto(wasp(), rgb);
  assert.deepEqual([rgb.r, rgb.g, rgb.b], rgbOf(HOSTILE_TRIM.light));
  assert.equal(rgb.warmth, 1);
  system._factionThrusterRgbInto(wasp({ team: 0 }), rgb);
  assert.equal(rgb.warmth, 0);
});

test('a hostile hull is built with hot engines; the pilot keeps the authored glow', () => {
  assert.equal(paletteFor(wasp()).thruster, '#ff6a2a');
  assert.equal(paletteFor(wasp({ radius: 30, mass: 60, data: {} })).thruster, '#ffb02e');
  const pilot = { id: 1, type: 'ship', team: 0, isPlayer: true, radius: 10, data: { defId: 'ship_kestrel' } };
  assert.equal(paletteFor(pilot).thruster, FACTION_PALETTES.faction_free.thruster);
});

test('the plume shader swaps its cool temperature zones for the warm ramp only when warm', () => {
  assert.match(FLOW_FLIPBOOK_VERTEX, /attribute float instanceWarmth;/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /vec3 coreTail = mix\(vec3\(0\.67, 0\.87, 1\.0\), mix\(vColor, hot, 0\.45\), vWarmth\);/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /mix\(vec3\(0\.30, 0\.82, 1\.0\), vColor, vWarmth\)/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /mix\(vec3\(0\.055, 0\.09, 0\.34\), vec3\(0\.24, 0\.05, 0\.035\), vWarmth\)/);
});

// The enemy thruster pass (CX-086) fires a turning hostile's corner control jets into the family's
// shared RCS system; those jets burn the hull's warm trim too, while the pilot's own jets stay cold gas.
test('a hostile turning fires warm control jets; the shared RCS keeps cold gas for everyone else', () => {
  for (const [npc, warm] of [[wasp(), true], [wasp({ team: 0 }), false]]) {
    const scene = new THREE.Scene();
    const fleet = new FamilyProductionFleet(THREE, { maxShips: 2, initialShips: 2 });
    fleet.attachToScene(scene);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    scene.add(mesh);
    npc.mesh = mesh;
    const system = Object.create(vfx);
    Object.assign(system, {
      state: { playerId: 1, entities: new Map([[npc.id, npc]]), settings: { video: {} }, render: { scene }, content: {} },
      _scene: scene, _energy: { fleet }, _factionRgbScratch: { r: 0, g: 0, b: 0, warmth: 0 },
      _trailCandidates: [npc], _spawnLocalXZ: {}, _frameMembrane: null,
      _rcsOrigins: [[0, 0, 0], [0, 0, 0]], _rcsAxes: [[1, 0, 0], [-1, 0, 0]],
      _trailContext: () => ({ state: {}, playerId: 1, playerX: 0, playerZ: 0, tableWu: 330 }),
      _trailScreenChecks: () => ({ remaining: 4 }), _resolveTrailTier: () => 1,
      _engineProfileIdFor: () => 'engine_ion_small',
      // One turn: the allocator lights two corner quads (its own math is covered elsewhere).
      _allocateShipThrusters: () => ({ litCount: 2, rcsPeak: 0.8, retroPortActivation: 0, retroStarboardActivation: 0,
        firings: [
          { role: THRUSTER_ROLES.RCS_BOW_PORT, intensity: 0.8, activation: 0.8, x: 4, z: 2, dirX: 1, dirZ: 0 },
          { role: THRUSTER_ROLES.RCS_STERN_STARBOARD, intensity: 0.8, activation: 0.8, x: -4, z: -2, dirX: -1, dirZ: 0 },
        ] }),
      _queryBodySockets: () => [],
    });
    try {
      system._updateEnemyAllocatedThrusters(null, 1 / 60, {}, false);
      const rcs = fleet.familyRcs('engine_ion_small');
      rcs.update(1 / 60, {});
      const slots = rcs.pool.slots.slice(0, rcs.pool.activeSlotCount);
      assert.ok(slots.length > 0, 'the turn fires live control jets');
      for (const slot of slots) {
        assert.equal(slot.warmth, warm ? 1 : 0);
        if (warm) {
          assert.deepEqual(slot.color, rgbOf(HOSTILE_TRIM.light), `${slot.layerRole} burns the warm trim`);
        } else {
          const li = slot.layerIndex;
          assert.deepEqual(slot.color, [...rcs.pool._layerColor.slice(li * 3, li * 3 + 3)], `${slot.layerRole} keeps cold gas`);
        }
      }
      const batch = rcs.layerBatches.find((b) => b.writeCount > 0);
      assert.equal(batch.warmth[0], warm ? 1 : 0, 'the warmth reaches the jet the GPU draws');
      assert.equal(batch.mesh.geometry.getAttribute('instanceWarmth').itemSize, 1);
    } finally { fleet.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); }
  }
});
