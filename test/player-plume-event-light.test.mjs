import { EVENT_LIGHT_GAIN } from '../src/render/vfxColorLightDirector.js';
import { DynamicLightPool, EVENT_LIGHT_BUDGET } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene, sceneLightPool } from '../src/render/nocturne/bridge.js';
import { eventPass } from './fixtures/foundryEventPass.mjs';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { KESTREL_MAIN_PLUME_RECIPE } from '../src/render/thruster/recipes/kestrelRecipes.js';
import { EventLightPool } from '../src/render/thruster/systems/eventLight.js';
import { resolveVfxAccessibilityProfile } from '../src/render/vfxAccessibility.js';

const DT = 1 / 60;
const PLAYER_ID = 11;
const NPC_ID = 22;
const PLAYER_PLUME_KEY = 'player-plume';

function near(actual, expected, epsilon = 1e-6, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon,
    `${message || 'values differ'}: ${actual} vs ${expected}`);
}

function ship(id, {
  x = 0,
  z = 0,
  rot = 0,
  throttle = 0,
  boosting = false,
  isPlayer = false,
} = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot,
    radius: 4,
    maxSpeed: 120,
    flags: { boosting },
    data: { defId: 'ship_kestrel' },
    _flightFrame: { throttle, maxSpeed: 120 },
    ...(isPlayer ? { presentation: {} } : null),
  };
}

function makeHarness({
  playerThrottle = 0.62,
  playerBoost = false,
  npcThrottle = 1,
  npcBoost = true,
  motionReduce = false,
  flashReduce = false,
} = {}) {
  const scene = new THREE.Scene();
  const player = ship(PLAYER_ID, {
    x: 120,
    z: -45,
    rot: 0.35,
    throttle: playerThrottle,
    boosting: playerBoost,
    isPlayer: true,
  });
  const npc = ship(NPC_ID, {
    x: -360,
    z: 215,
    rot: -1.1,
    throttle: npcThrottle,
    boosting: npcBoost,
  });
  const entities = new Map([[PLAYER_ID, player], [NPC_ID, npc]]);
  // npcPropulsionVisible: a live NPC's propulsion must belong to a hull presented in the
  // live scene — the fixture mounts the NPC's mesh the way the real renderer does.
  npc.mesh = new THREE.Group();
  npc.mesh.visible = true;
  scene.add(npc.mesh);
  const state = {
    playerId: PLAYER_ID,
    player: { cruise: { phase: 'idle' } },
    entities,
    entityList: [player, npc],
    input: { moveZ: playerThrottle, turnIntent: 0 },
    settings: {
      video: {
        particleQuality: 'medium',
        engineTrails: true,
        energyMaterials: false,
        motionReduce,
        bloom: false,
      },
      accessibility: { flashReduce },
    },
    // NPC sits ~546 WU from the player; the table draw radius at the default
    // 144 zoom is ~363 WU, so pin the harness to max-zoom to keep it admitted.
    camera: { zoom: 330 },
    render: { scene },
    combat: { attachments: { byId: {} } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  system.init({ state, bus, helpers: {} });
  system._initEnergy();
  return { system, state, bus, player, npc, scene };
}

function playerPlumeSlot(system) {
  return system.effectSources().find((slot) => slot.effectRole === PLAYER_PLUME_KEY) || null;
}

// The player hero light is driven by the plasma stream's own eventLightSource(),
// not the family plume's shared lights[0] (aggregate writes land there last).
// Mirrors the single application in vfx._syncPlayerPlasmaStreamLight.
function plasmaLightExpectation(src, system) {
  const a11y = resolveVfxAccessibilityProfile(system.state && system.state.settings);
  const peakScale = a11y && Number.isFinite(a11y.eventLightPeakScale)
    ? a11y.eventLightPeakScale : 1;
  const drive = Math.max(0, Math.min(1.4, src.drive || 0));
  const norm = Math.max(0, Math.min(1, (drive - 0.06) / 0.94));
  const boost = Math.max(0, Math.min(1, src.boost || 0));
  const lightRamp = Number.isFinite(src.ramp) ? Math.max(0, Math.min(1, src.ramp)) : 1;
  return {
    intensity: Math.min(2.6,
      2.6 * (0.24 + 0.76 * norm) * (1 + boost * 0.28) * lightRamp) * peakScale * EVENT_LIGHT_GAIN,
    range: 10.5 * (0.5 + 0.5 * norm),
  };
}

function warmPlayerPlume(harness, frames = 90) {
  for (let i = 0; i < frames; i++) harness.system._updateEnergyPlume(DT);
  return playerPlumeSlot(harness.system);
}

test('a weak plume keeps the light closer to the bell than boost', t => {
  const reach = (playerThrottle, playerBoost) => {
    const h = makeHarness({ playerThrottle, playerBoost });
    t.after(() => h.system._disposeEnergy());
    const source = warmPlayerPlume(h);
    const pool = sceneLightPool(h.scene);
    pool.update(DT);
    const gpu = pool.director.slots.find(slot => slot.source === source)?.light;
    assert.ok(gpu?.intensity > 0);
    return gpu.position.distanceTo(source.jet.nozzles[0]);
  };
  const weak = reach(.22, false), boost = reach(1, true);
  assert.ok(weak > 0 && weak < boost, `weak ${weak}, boost ${boost}`);
});

test('the flown jet lights the deck downstream of the throat and releases the field on reset', t => {
  const h = makeHarness({ playerThrottle: 1, playerBoost: true });
  h.state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID };
  const field = eventPass();
  t.after(() => { field.dispose(); h.system._disposeEnergy(); });
  const source = warmPlayerPlume(h);
  const pool = sceneLightPool(h.scene);
  const { registry } = pool;
  assert.ok(source.jet?.spine.live);
  const p = source.jet.spine;
  const k = Math.round((p.centerCount - 1) * 0.47) * 4;
  const x = p.centerData[k], z = p.centerData[k + 2];
  const camera = { position: { x, z } };
  const update = () => field.update(DT, registry, camera, null);
  pool.update(DT);
  const gpu = pool.director.slots.find(slot => slot.source === source)?.light;
  assert.ok(gpu?.intensity > 0);
  const bell = source.jet.nozzles[0];
  const offset = gpu.position.clone().sub(bell);
  const axis = new THREE.Vector3(bell.aftX, bell.aftY, bell.aftZ);
  assert.ok(offset.dot(axis) > 0 && offset.length() <= p.jetLength);
  assert.ok(offset.cross(axis).length() < 1e-5, 'throat light follows the actual exhaust');
  assert.ok(update().active > 0);
  const [r, , b] = field.sample(x, z);
  assert.ok(b > r && b > 0, 'blue drive response');
  assert.deepEqual(field.sample(x + 75, z), [0, 0, 0]);
  source.gain *= .5;
  update();
  near(field.sample(x, z)[2], b * .5);
  h.system._energy.plasmaStream.reset();
  registry.tick(DT);
  assert.equal(update().active, 0);
  assert.equal(source.jet, null);
  assert.deepEqual(field.sample(x, z), [0, 0, 0]);
});

test('main EventLightPool preserves bounded ordinary-to-boost headroom', () => {
  const pool = new EventLightPool(KESTREL_MAIN_PLUME_RECIPE, { maxLights: 4 });
  const nozzle = { x: 3, y: 1.5, z: -7 };
  const allocationCount = pool.allocationCount;

  const ordinaryResult = pool.updateMain(1, nozzle, 1, 0);
  const ordinary = { ...ordinaryResult.lights[0] };
  const boostedResult = pool.updateMain(1, nozzle, 1, 1);
  const boosted = { ...boostedResult.lights[0] };
  const reducedResult = pool.updateMain(1, nozzle, 0.25, 1);
  const reduced = { ...reducedResult.lights[0] };

  const maxIntensity = KESTREL_MAIN_PLUME_RECIPE.eventLight.maxIntensity;
  const maxRange = KESTREL_MAIN_PLUME_RECIPE.eventLight.maxRange;
  near(ordinary.intensity, maxIntensity / 1.35, 1e-9, 'ordinary headroom');
  near(boosted.intensity, maxIntensity, 1e-9, 'boost reaches authored cap');
  near(reduced.intensity, maxIntensity * 0.25, 1e-9, 'reduced flash applies once');
  assert.ok(ordinary.intensity < boosted.intensity);
  assert.ok(reduced.intensity < ordinary.intensity);
  assert.equal(ordinary.range, boosted.range, 'boost cannot enlarge the light radius');
  assert.ok(boosted.intensity <= maxIntensity && boosted.range <= maxRange);
  assert.ok(reduced.intensity <= maxIntensity && reduced.range <= maxRange);
  assert.equal(pool.allocationCount, allocationCount);
  assert.equal(pool.frameAllocations, 0);
});

test('live bridge samples only the retained exact player after the fleet frame', () => {
  const harness = makeHarness();
  const { system, player, npc, scene } = harness;
  const slot = warmPlayerPlume(harness);

  assert.ok(slot, 'active exact-player plume claims one sustained PointLight');
  assert.equal(scene.children.filter((child) => child.isPointLight).length, 2, 'event lights are logical; the shared pool owns the GPU set');
  assert.equal(system.activeEffectLights(), 1);

  const fleet = system._energy.fleet;
  const playerRecord = fleet.findShip(player.id);
  const npcRecord = fleet.findShip(npc.id);
  assert.ok(playerRecord?.alive && playerRecord.isPlayer);
  assert.ok(npcRecord?.alive && !npcRecord.isPlayer);
  assert.ok(npcRecord.driveState.boostBlend > playerRecord.driveState.boostBlend + 0.5,
    'same-family NPC is deliberately the hotter aggregate contributor');

  // Player hero exhaust runs the unified plasma stream: its fleet record keeps zero continuous
  // sockets (RCS ownership only), so the light's source of truth is stream.eventLightSource().
  // The family plume's shared lights[0] carries the last aggregate write — the hotter NPC's.
  const src = system._energy.plasmaStream.eventLightSource();
  assert.ok(src && src.on === true, 'exact-player plasma source publishes a live light frame');
  assert.ok(npcRecord.socketCount >= 1, 'admitted NPC wrote real sockets into the family aggregate');
  const expected = plasmaLightExpectation(src, system);
  near(slot.position.x, src.x, 1e-6, 'exact player nozzle x');
  near(slot.position.y, src.y + 1.0, 1e-6, 'exact player nozzle y lifted to the hull deck');
  near(slot.position.z, src.z, 1e-6, 'exact player nozzle z');
  near(slot.intensity, expected.intensity, 1e-9, 'pre-scaled source intensity copied once');
  near(slot.range, expected.range, 1e-9, 'bounded source range copied once');
  assert.ok(Math.abs(slot.position.x - npcRecord.sockets[0].x) > 100,
    'NPC/family fallback nozzle cannot contaminate the player resident');

  for (let i = 0; i < 240; i++) system._updateEnergyPlume(DT);
  const updated = playerPlumeSlot(system);
  assert.equal(updated, slot);
  assert.equal(system.activeEffectLights(), 1);
  assert.equal(system._energy.fleetDiag.frameAllocations, 0);

  system._disposeEnergy();
});

test('keyed plume resident shares the fixed six-light pool without transient eviction', () => {
  const harness = makeHarness();
  const { system, player } = harness;
  const plume = warmPlayerPlume(harness);
  assert.ok(plume);

  for (let i = 0; i < EVENT_LIGHT_BUDGET - 1; i++) {
    assert.equal(system._flashLight(
      { x: player.pos.x + i, z: player.pos.z }, '#ffffff', 2, 8, 80, 0.1,
    ), true);
  }
  assert.equal(system.activeEffectLights(), EVENT_LIGHT_BUDGET);
  assert.equal(system._flashLight(player.pos, '#ff8844', 8, 8, 120, 0.95), true,
    'hero transient may evict a weaker transient');
  assert.equal(playerPlumeSlot(system), plume);
  system._decayEventLights(plume.ttl / 2);
  assert.ok(plume.gain > 0 && plume.gain < 1);
  system._decayEventLights(plume.ttl / 2);
  assert.equal(playerPlumeSlot(system), null);
  assert.equal(system.activeEffectLights(), EVENT_LIGHT_BUDGET - 1);
  assert.equal(system._flashLight(player.pos, '#ffffff', 3, 8, 90, 0.2), true);
  assert.equal(system.activeEffectLights(), EVENT_LIGHT_BUDGET);

  system._disposeEnergy();
});

test('accessibility and all presentation boundaries release or retain the steady cue truthfully', () => {
  const normal = makeHarness({ playerThrottle: 1, playerBoost: true });
  const normalSlot = warmPlayerPlume(normal);
  const normalIntensity = normalSlot.intensity;

  const reducedFlash = makeHarness({ playerThrottle: 1, playerBoost: true, flashReduce: true });
  const reducedFlashSlot = warmPlayerPlume(reducedFlash);
  assert.ok(reducedFlashSlot.intensity < normalIntensity * 0.4,
    'reduced-flash recipe remains materially dimmer without a second VFX scale');
  near(reducedFlashSlot.intensity,
    plasmaLightExpectation(
      reducedFlash.system._energy.plasmaStream.eventLightSource(),
      reducedFlash.system,
    ).intensity,
    1e-9, 'reduced source copied exactly once');

  const reducedMotion = makeHarness({ playerThrottle: 1, playerBoost: true, motionReduce: true });
  const reducedMotionSlot = warmPlayerPlume(reducedMotion);
  assert.ok(reducedMotionSlot && reducedMotionSlot.intensity > 0,
    'reduced motion retains the steady directional propulsion light');

  const boundaries = [
    ['sector:enter', {}],
    ['save:loaded', {}],
    ['game:newGame', {}],
  ];
  for (const [event, payload] of boundaries) {
    const harness = makeHarness({ playerThrottle: 1 });
    assert.ok(warmPlayerPlume(harness));
    harness.bus.emit(event, payload);
    assert.equal(playerPlumeSlot(harness.system), null, `${event} clears the resident`);
    assert.equal(harness.system.activeEffectLights(), 0);
    harness.system._disposeEnergy();
  }

  const inactive = makeHarness({ playerThrottle: 1 });
  assert.ok(warmPlayerPlume(inactive));
  inactive.player.alive = false;
  inactive.system._updateEnergyPlume(DT);
  inactive.system._decayEventLights(0.12);
  assert.equal(playerPlumeSlot(inactive.system), null, 'player loss stops refresh');
  inactive.system._disposeEnergy();

  normal.system._disposeEnergy();
  reducedFlash.system._disposeEnergy();
  reducedMotion.system._disposeEnergy();
  for (const h of [normal, reducedFlash, reducedMotion]) h.system._decayEventLights(0.12);
  assert.equal(playerPlumeSlot(normal.system), null);
  assert.equal(playerPlumeSlot(reducedFlash.system), null);
  assert.equal(playerPlumeSlot(reducedMotion.system), null);
});
