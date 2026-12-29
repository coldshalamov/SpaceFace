import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { createBus } from '../src/core/eventBus.js';
import { FLIGHT_PASSAGES, PASSAGE_BY_SECTOR } from '../src/data/flightPassages.js';
import { passageJobFor } from '../src/data/passageJobs.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { racingChaseTarget } from '../src/systems/racingSteer.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createHud, resolveFlightGuidance, resolveFlightObjectiveCommand } from '../src/ui/hud.js';
import { resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

test('ten entrances offer nine shifts, with both Nereid thresholds starting the same run', () => {
  const offered = [...FLIGHT_PASSAGES, ...WRECK_VAULTS].filter(passageJobFor);
  assert.deepEqual(offered.map(s => s.name).sort(), ['Broken Auger', 'Dead Letter Exchange',
    'Drowned Signal House', 'Garden Trellis', 'Lockjaw Quarry', 'Runner’s Elbow', 'Shadow Orrery',
    'The Bell Cradle', 'The Sunken Quay', 'Ward Nine']);
  assert.equal(new Set(offered.map(passageJobFor)).size, 9);
  assert.equal(passageJobFor(PASSAGE_BY_SECTOR.sector_nereid_shoal),
    passageJobFor(WRECK_VAULTS.find(s => s.sectorId === 'sector_nereid_shoal')));
  for (const site of offered) assert.ok(passageJobFor(site).prompt.length < 30);
});

// Mount the actual tracker and SVG arrow on the HUD test document. Project
// the worker's real ring through Three's camera, including a chase about-face.
function checkArrow(state, yaw, chase) {
  const pilot = state.entities.get(state.playerId);
  const camera = new THREE.PerspectiveCamera(50, 1280 / 720, 1, 5000);
  const pose = racingChaseTarget(pilot.pos, yaw, 0);
  const { x, z } = pilot.pos;
  if (chase) {
    camera.position.set(pose.eyeX, pose.eyeY, pose.eyeZ);
    camera.lookAt(pose.lookX, pose.lookY, pose.lookZ);
  } else {
    camera.position.set(x, 1100, z - 240);
    camera.lookAt(x, 0, z);
  }
  camera.updateMatrixWorld();
  state.camera = { obj: camera, zoomView: chase ? 'racing' : 'overhead' };
  const p = new THREE.Vector3();
  const worldToScreen = (pos, out = {}) => {
    p.set(pos.x, pos.y || 0, pos.z).project(camera);
    out.x = (1 + p.x) * 640;
    out.y = (1 - p.y) * 360;
    out.behind = p.z > 1;
    out.onScreen = !out.behind && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
    return out;
  };
  const dom = installDom();
  let hud;
  try {
    hud = createHud({ state, bus: createBus(), helpers: { worldToScreen } });
    for (let i = 0; i < 10; i++) { dom.advanceTime(50); hud.frame(0.05); }
    const { arrow } = hud.getWorldMarkerState().source;
    assert.notEqual(arrow.style.display, 'none');
    assert.match(arrow.getAttribute('aria-label'), /NIGHT DISPATCH/);
    assert.ok(arrow.classList.contains(chase ? 'sf-objarrow--edge' : 'sf-objarrow--onscreen'));
    assert.match(arrow.style.transform, /translate3d/);
  } finally {
    hud?.destroy();
    dom.restore();
  }
}

test('the shift crosses the worker, renders a gold ring and guides the pilot without replacing navigation', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, registry, runtime } = worker, main = page.state;
  const site = PASSAGE_BY_SECTOR.sector_nereid_shoal;
  const sector = SECTORS.find(s => s.id === site.sectorId);
  state.mode = main.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.ui.docked = false;
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const entry = sectorLocalToGlobalForSector(site.entry, site.sectorId);
  const ship = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { ...entry },
  }));
  state.playerId = ship.id;
  materializePassage(owner, sector, active);
  const original = state.nav.waypoint = { kind: 'zone', label: site.name, pos: { ...entry } };
  state.input.actions = { scanPulse: true };
  registry.get('scanner').update(1 / 60, state);
  const beacon = state.entityList.find(e => e.data?.passageShift);
  assert.ok(beacon, 'the production registry handles a real scanner pulse');
  await flush();
  const light = main.entities.get(beacon.id);
  assert.equal(light?.data?.passageShift, true, 'the worker delivered the light and its identity');
  const model = installVisualOverrides(createVisualFactory(), { releaseMode: true, directAuthoredMount: true }).build(light);
  const band = model.getObjectByName('circuit-zone');
  assert.ok(band?.visible && model.visible);
  assert.equal(band.geometry.parameters.outerRadius, 84);
  assert.ok(model.getObjectByName('RouteBuoy_optic'));
  const view = resolveFlightGuidance(main);
  assert.equal(view.waypoint?.presentationEntityId, light.id);
  assert.equal(resolveMinimapObjective(main, null, view).label, 'NIGHT DISPATCH');
  const player = main.entities.get(main.playerId);
  const away = Math.atan2(player.pos.z - light.pos.z, player.pos.x - light.pos.x);
  checkArrow(main, away, false);
  checkArrow(main, away, true);
  assert.equal(state.nav.waypoint, original);
  assert.equal(main.nav.waypoint.label, site.name);
  const read = () => resolveFlightObjectiveCommand(main);
  const manual = main.nav.waypoint = { kind: 'local', label: 'Custom course', pos: { ...entry } };
  assert.equal(read().waypoint, manual);
  main.missions.active = [{ id: 'mission', status: 'active' }];
  main.ui.trackedMissionId = 'mission';
  main.nav.waypoint = { ...original };
  assert.equal(read().waypoint?.kind, 'passage-shift', 'a chosen local detour still counts with a mission in the background');
  main.nav.waypoint = null;
  main.ui.corridorFirstDocked = true;
  assert.equal(read().owner, 'tracked-mission');
  main.ui.trackedMissionId = null;
  main.missions.active[0].type = 'race';
  assert.notEqual(read()?.waypoint?.kind, 'passage-shift');
  main.missions.active = [];
  assert.equal(read().waypoint.kind, 'passage-shift');
  worker.bus.emit('sector:exit', { sectorId: site.sectorId });
  await flush();
  assert.notEqual(read()?.waypoint?.kind, 'passage-shift');
});
