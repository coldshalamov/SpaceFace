// LOOK-1-red-band — the WANTED search boundary is a painted line, not a wall.
//
// The ring that draws the search zone on the flight plane used to take its rim width as a
// SHARE of the radius (0.0075 of it). The heat radius runs 1,200-3,700 wu, so the drawn band
// was 18-55 wu thick — seen from the chase camera near the line it filled the horizon as an
// opaque red bar (the stills in .devshots/accept-1213/.../12-release-1s.png and the ROPE-B2
// look set). The line's world weight is now fixed, so the boundary reads the same at every
// heat level and never thickens into a wall.
//
// Through the live producer: the zone comes from the heat system (the only heat writer), not
// from a hand-set radius.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { heat, heatLevelFor, heatRadiusForLevel } from '../src/systems/heat.js';
import { vfx } from '../src/render/vfx.js';
import { WANTED_RING_LINE_HALF_WU, wantedRingRimHalfWidth } from '../src/render/vfx/handlers/shared.js';

const PLAYER_ID = 1;

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 10, flags: {},
  };
  const state = {
    playerId: PLAYER_ID,
    mode: 'flight',
    simTime: 0,
    tick: 0,
    entities: new Map([[PLAYER_ID, player]]),
    entityList: [player],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, projectiles: [], ships: [player] },
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 }, currentSectorId: 'sector_helios_prime', activeSector: { hazards: [] } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(),
      viewport: { height: 720 },
      interpolationAlpha: 1,
    },
    player: {
      heat: 0,
      flags: {},
      heatZone: { active: false, center: { x: 0, z: 0 }, radius: 0, level: 0, untilS: 0, clearAfterS: 0 },
      nav: { autopilot: { active: false, target: null }, waypoint: null },
      tether: { phase: 'idle', targetId: null, active: false },
      masslineTelemetry: { payloadReleaseGhost: null },
    },
    lawSecurity: { customsWeir: null },
    fields: { active: [] },
    combat: { entities: {}, statusNextPendingSeq: 0 },
  };
  const bus = createBus();
  const heatSystem = Object.create(heat);
  heatSystem.init({ state, bus });
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  return { system, heatSystem, state, player };
}

/** The one mesh the search ring owns: the scene's child whose material carries uRim. */
function ringMesh(scene) {
  for (const child of scene.children) {
    if (child?.material?.uniforms?.uRim) return child;
  }
  return null;
}

test('the search boundary draws the same world-width line at every heat level', () => {
  const { system, heatSystem, state } = makeHarness();
  const widths = [];
  for (const value of [0.2, 0.45, 1.0]) {
    state.player.heat = value;
    heatSystem.update(0.1, state);
    const level = heatLevelFor(state.player.heat);
    assert.ok(level >= 1, `heat ${value} must be WANTED`);
    assert.equal(state.player.heatZone.level, level);
    const radius = heatRadiusForLevel(level);
    assert.equal(state.player.heatZone.radius, radius);

    system._updateWantedSearchRing();
    const mesh = ringMesh(state.render.scene);
    assert.ok(mesh && mesh.visible, 'the boundary ring must draw while the zone is live');
    assert.equal(mesh.scale.x, radius);
    const halfShare = mesh.material.uniforms.uRim.value;
    const worldHalf = halfShare * radius;
    widths.push(worldHalf);
    // The drawn line stays the authored world weight (was 18 wu at level 1 and 55 wu at
    // level 5 when the half-width was the old 0.0075 share of the radius).
    assert.ok(Math.abs(worldHalf - WANTED_RING_LINE_HALF_WU) < 1e-6,
      `rim half-width ${worldHalf} wu at radius ${radius}`);
    // The rim must sit inside the coverage band (0.98-1.005 around 0.9925) so the mesh edge
    // never becomes the silhouette.
    assert.ok(0.9925 - halfShare >= 0.98);
    assert.ok(0.9925 + halfShare <= 1.005);
  }
  assert.equal(new Set(widths.map((w) => w.toFixed(4))).size, 1, `one line weight, got ${widths}`);
});

test('the rim share shrinks as the zone grows, never past the coverage margin', () => {
  assert.ok(Math.abs(wantedRingRimHalfWidth(1200) * 1200 - WANTED_RING_LINE_HALF_WU) < 1e-9);
  assert.ok(Math.abs(wantedRingRimHalfWidth(3700) * 3700 - WANTED_RING_LINE_HALF_WU) < 1e-9);
  assert.ok(wantedRingRimHalfWidth(3700) < wantedRingRimHalfWidth(1200));
});

test('a zone that closes hides the ring', () => {
  const { system, heatSystem, state } = makeHarness();
  state.player.heat = 0.2;
  heatSystem.update(0.1, state);
  system._updateWantedSearchRing();
  const mesh = ringMesh(state.render.scene);
  assert.ok(mesh.visible);
  state.player.heat = 0;
  heatSystem.update(0.1, state);
  system._updateWantedSearchRing();
  assert.equal(mesh.visible, false);
});
