// LOOK-05D: the Foundry's shops are landmarks, so nothing stands on them. Every authored opening
// bank and every seeded ring rock keeps a clear apron around each pad, and every pad declares
// its own NOCTURNE light so it reads as a pool of light on a dark floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SWARM_FLOOR_APRON_WU, SWARM_FLOOR_CRATE_RADIUS, SWARM_FLOOR_FORGE_RADIUS, SWARM_FLOOR_PAD_KIND, SWARM_FLOOR_PLANS,
  swarmPadBody, swarmPadNocturne, swarmFloorKeepClear,
} from '../src/data/swarmFloor.js';
import { SWARM_FORTIFY_DEVICES } from '../src/data/swarmFortify.js';
import { planSwarmOpeningTerrain, swarmOpeningTerrainStage } from '../src/data/swarmOpeningTerrain.js';
import { FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { planSwarmDebris, withShopAprons } from '../src/systems/swarmArena.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import {
  OPENING_ANCHOR_DIST, OPENING_ANCHOR_SIZE, OPENING_CORRIDOR_HALF, segmentDistance, terrainAnchors,
} from '../src/systems/terrainAnchors.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { swarmArenaTierForRun, swarmArenaDebrisLayout } from '../src/data/swarmArenaLadder.js';
import { NOCTURNE_LIGHT_PROFILES } from '../src/data/nocturneLighting.js';
import { validateNocturneLightMetadata, validateNocturneMediumMetadata } from '../src/render/nocturne/content.js';

const plan = SWARM_FLOOR_PLANS.helios_core;
const pads = [
  ...plan.wallGuns.map((g) => ({ x: g.dx, z: g.dz, r: 12 })),
  ...plan.wallGuns.filter((g) => g.pedestal).map((g) => ({
    x: g.pedestal.dx, z: g.pedestal.dz, r: SWARM_FORTIFY_DEVICES.kinetic_turret.colliderRadius,
  })),
  ...plan.crateSpots.map((c) => ({ x: c.dx, z: c.dz, r: 14 })),
  { x: plan.forge.dx, z: plan.forge.dz, r: 16 },
  { x: plan.repair.dx, z: plan.repair.dz, r: 14 },
  ...plan.taps.map((t) => ({ x: t.dx, z: t.dz, r: 12 })),
];
const baseLayout = swarmArenaDebrisLayout(swarmArenaTierForRun({ wave: 1, ratingT: 0 }));
const layout = withShopAprons(baseLayout, 'helios_core');

test('authored opening banks leave every shop its apron', () => {
  for (const wave of [1, 2, 3]) {
    const stage = swarmOpeningTerrainStage({ arenaId: 'helios_core', wave, lineTier: 0 });
    // FOUNDRY-HALL-1: the court is laid out from the hall's start pocket; the pads from its centre.
    const spots = planSwarmOpeningTerrain({ stage, anchor: { ...FOUNDRY_HALL_START }, layout: baseLayout, want: 14 });
    assert.equal(spots.length, stage.count);
    for (const spot of spots) {
      for (const pad of pads) {
        const gap = Math.hypot(spot.x - pad.x, spot.z - pad.z) - spot.radius - pad.r;
        assert.ok(gap >= 8, `wave ${wave} bank at ${spot.x},${spot.z} sits on a pad at ${pad.x},${pad.z} (gap ${gap.toFixed(0)})`);
      }
    }
  }
});

test('Foundry opening encounter anchors leave room to reach the active Crate', () => {
  const at = { x: -1900, z: -2200 };
  const crate = plan.crateSpots[0];
  const admit = (seed, arenaId) => {
    const bus = createBus();
    const pilot = { id: 1, type: 'ship', alive: true, radius: 16, pos: at };
    const state = { run: { ruleset: 'swarm', arenaId, seed }, meta: { seed }, simTime: 0,
      playerId: pilot.id, entityList: [pilot], entities: new Map([[pilot.id, pilot]]) };
    const anchors = Object.create(terrainAnchors);
    anchors.init({ state, bus, helpers: {
      hash32, mulberry32,
      spawnEntity(spec) {
        const entity = { ...spec, id: state.entityList.length + 1, alive: true };
        state.entities.set(entity.id, entity);
        state.entityList.push(entity);
        return entity;
      },
    } });
    try {
      const room = Object.assign(Object.create(survivalArena), { state, bus });
      room._installCover(true, 1);
      return state.entityList.slice(1);
    } finally {
      anchors.destroy();
    }
  };
  for (const seed of [...Array.from({ length: 360 }, (_, index) => index + 1), 4242]) {
    const rocks = admit(seed, 'helios_core');
    const ordinary = admit(seed, 'ceres_belt');
    const physical = rock => [rock.radius, rock.physicsBody.radius, rock.mass, rock.vel, rock.angVel];
    assert.deepEqual(rocks.map(physical), ordinary.map(physical), `seed ${seed} keeps the same seeded rocks and spins`);
    const [opening, ...banks] = rocks;
    assert.equal(opening.radius, OPENING_ANCHOR_SIZE);
    assert.ok(Math.abs(Math.hypot(opening.pos.x - at.x, opening.pos.z - at.z) - OPENING_ANCHOR_DIST) < 1e-7);
    for (const rock of rocks) {
      const gap = Math.hypot(rock.pos.x - at.x - crate.dx, rock.pos.z - at.z - crate.dz)
        - rock.physicsBody.radius - SWARM_FLOOR_CRATE_RADIUS;
      assert.ok(gap >= SWARM_FLOOR_APRON_WU, `seed ${seed} puts an anchor in the Crate apron (gap ${gap.toFixed(1)})`);
    }
    for (const rock of banks) {
      assert.ok(segmentDistance(at.x, at.z, opening.pos.x, opening.pos.z, rock.pos.x, rock.pos.z)
        >= OPENING_CORRIDOR_HALF, `seed ${seed} leaves the throw anchor reachable`);
    }
    if (seed === 4242) assert.deepEqual(rocks.map(rock => rock.pos), ordinary.map(rock => rock.pos));
  }
});

test('the seeded ring keeps a clear apron around every shop', () => {
  assert.ok(Array.isArray(layout.keepClear) && layout.keepClear.length === pads.length);
  assert.deepEqual(swarmFloorKeepClear('helios_core').length, pads.length);
  for (const seed of [4242, 7, 99, 31337]) {
    let state = seed >>> 0;
    const rng = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    const spots = planSwarmDebris({ anchor: { x: 500, z: -300 }, want: 14, rng, layout });
    assert.ok(spots.length >= 8, `seed ${seed} placed only ${spots.length}`);
    for (const spot of spots) {
      for (const pad of pads) {
        const gap = Math.hypot(spot.x - 500 - pad.x, spot.z + 300 - pad.z) - spot.radius - pad.r;
        assert.ok(gap >= 24, `seed ${seed}: rock r${Math.round(spot.radius)} is ${gap.toFixed(0)} from a pad`);
      }
    }
  }
});

test('every pad kind declares a valid NOCTURNE light, and only a few carry haze', () => {
  let hazy = 0;
  for (const kind of ['wall_gun', 'crate', 'forge', 'tap']) {
    const meta = swarmPadNocturne(kind);
    assert.ok(meta && ['industrial', 'dock'].includes(meta.profile) && meta.lights.length >= 1, kind);
    for (const light of meta.lights) {
      assert.deepEqual(validateNocturneLightMetadata(light), [], kind);
      assert.ok(NOCTURNE_LIGHT_PROFILES[light.profile], kind);
    }
    if (meta.medium) { hazy++; assert.deepEqual(validateNocturneMediumMetadata(meta.medium), [], kind); }
  }
  // Two wall guns + the Forge share the pool of four haze volumes with the furnace.
  assert.ok(hazy <= 2, 'at most the wall gun and the forge kinds carry haze');
});

test('the forge casts from the drill crown and keeps the chase sightline clear', () => {
  const { lights: [lamp], medium } = swarmPadNocturne('forge');
  const height = swarmPadBody('forge').radius;
  assert.deepEqual(lamp.offset, [0, height, 0], 'the crown tops the fitted vertical envelope');
  const [x, y, z] = medium.radii.map(scale => scale * SWARM_FLOOR_FORGE_RADIUS);
  assert.ok(height < y && lamp.range <= Math.min(x, z), 'horizontal light dies before the haze boundary');
  // Beer-Lambert bound on a full equatorial crossing, even without edge and dust falloff.
  const transmission = Math.exp(-2 * Math.max(x, z) * medium.density * medium.extinction);
  assert.ok(transmission > 0.95, 'keep the wreck behind the shop legible');
  const peer = swarmPadNocturne('crate').lights[0];
  const relative = (lamp.intensity / height ** 2) / (peer.intensity / peer.offset[1] ** 2);
  assert.ok(relative >= 0.5 && relative <= 2, 'shop light stays within a stop of the other amber guide');
});

test('the amber crown and worn finish belong only to the shop instance of the drill platform', async () => {
  const THREE = await import('three');
  const { installVisualOverrides } = await import('../src/render/visualOverrides.js');
  const body = swarmPadBody('forge');
  const factory = installVisualOverrides({ build: () => new THREE.Group() }, { releaseMode: true, directAuthoredMount: true });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const map = new THREE.Texture();
  const originals = ['Material_Hull', 'Material_Emissive_NavRed', 'Material_Emissive_Amber']
    .map(name => new THREE.MeshStandardMaterial({ name, map }));
  const primitives = originals.map(material => ({ material, geometry, name: material.name }));
  const root = factory.build({
    id: 113, type: 'pickup', alive: true, radius: SWARM_FLOOR_FORGE_RADIUS, pos: { x: 0, z: 0 },
    data: { kind: SWARM_FLOOR_PAD_KIND, swarmFloorPad: { kind: 'forge' },
      packagedPropFile: body.file, packagedPropSlot: body.slot, packagedPropRadius: body.radius },
  });
  const scene = new THREE.Scene();
  scene.add(root);
  assert.equal(await root.userData.requestAuthoredUpgrade({}, scene, { loadAuthoredPart: async () => ({ primitives }) }), true);
  const [paint, crown, rails] = originals.map(source => root.getObjectByName(source.name).material);
  assert.equal(paint.map, map, 'use the existing surface map');
  assert.ok(paint.color.r > paint.color.g && paint.color.r < 0.2);
  assert.ok(crown.emissive.r > crown.emissive.g && crown.emissive.g > crown.emissive.b);
  assert.ok(crown.emissiveIntensity > rails.emissiveIntensity * 4, 'one beacon dominates the trim');
  assert.equal(originals[0].color.getHex(), 0xffffff, 'other drill platforms keep their paint');
  assert.equal(originals[1].emissive.getHex(), 0, 'the original signal is untouched');
  for (const mat of originals) mat.dispose();
  map.dispose();
  geometry.dispose();
});

// FOUNDRY-HALL-1: the twelve-plate rim (with gaps, re-anchored on the pilot every round) became
// one closed hall. Every shop stands inside it with its apron, and its doors stay clear.
test('the Foundry hall: every shop stands inside the closed wall line, clear of the doors', async () => {
  const { planFoundryHall, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z } = await import('../src/data/foundryHall.js');
  const at = { x: 1000, z: -500 };
  const hall = planFoundryHall({ at });
  assert.deepEqual(hall, planFoundryHall({ at }), 'authored, no RNG');
  for (const pad of pads) {
    assert.ok(Math.abs(pad.x) + pad.r + 24 <= FOUNDRY_HALL_HALF_X
      && Math.abs(pad.z) + pad.r + 24 <= FOUNDRY_HALL_HALF_Z, `shop at ${pad.x},${pad.z} stands inside the hall`);
    for (const door of hall.doors) {
      const dx = at.x + pad.x - door.pos.x;
      const dz = at.z + pad.z - door.pos.z;
      const across = Math.abs(dx * door.along.x + dz * door.along.z);
      const depth = dx * door.normal.x + dz * door.normal.z;
      // Clear sideways, clear in front of the mouth, or on the far side of the door's wall (depth < 0: a partition face looks the other way).
      assert.ok(across > door.halfWidth + pad.r + 8 || depth > 110 || depth < 0,
        `shop at ${pad.x},${pad.z} stands clear of ${door.id}'s mouth`);
    }
  }
});
