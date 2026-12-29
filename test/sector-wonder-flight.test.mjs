import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor, selectedWorldSiteTarget } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { SECTOR_WONDER_MANIFESTS } from '../src/data/sectorWonders.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { actions } from '../src/systems/actions.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { combat } from '../src/systems/combat.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { mining } from '../src/systems/mining.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { createWorldObjectPicker } from '../src/render/worldObjectPicking.js';
import { installWorldSitePresentation } from '../src/render/worldSitePresentation.js';
import { rankPlaces } from '../src/ui/chart/chartPlaces.js';
import { contextWheelSlices } from '../src/ui/contextWheel.js';
import { worldSiteTargetInfoLine } from '../src/ui/targetPanel.js';
import { worldSiteMapMarkers } from '../src/ui/worldSiteMapLayer.js';
import { installDom } from './helpers/mini-dom.mjs';

const dom = installDom();
const { chartScreen, getSearchTargets, mapSearchTargetPriority } = await import('../src/ui/chart/chartScreen.js');
dom.restore();
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// The dial lives on the hull, often far from the work sensor it picks.
// Exercise the actual mesh ray and the carrier's current lifetime through
// the precision edge that Shift+Tab supplies to flight.
function aimAtBeacon(t, state, owner) {
  const root = new THREE.Group(), socket = new THREE.Group();
  socket.name = 'SOCKET_Emissive';
  socket.userData.spacefaceSocket = true;
  root.add(socket);
  const controller = installWorldSitePresentation(root, owner);
  t.after(() => controller.dispose());
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  camera.position.set(0, 90, 2);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const meshes = new Map([[owner.id, root]]);
  const picker = createWorldObjectPicker({ state, getCamera: () => camera, getMeshes: () => meshes,
    getViewport: () => ({ width: 500, height: 500 }) });
  return () => {
    controller.update(owner, state.simTime);
    root.updateMatrixWorld(true);
    return picker.pick(250, 250)?.entity;
  };
}

async function approach(t, manifest) {
  const play = [input, autoTargetAssist, actions, flightV3, physics, combat, tetherGameplay, masslineThrow,
    mining, asteroidSites, environmentalMachinery];
  const sim = createSimulation({ seed: 4242, systems: [...play, world], updateOrder: play });
  const { state, registry, bus } = sim;
  const denied = new Set();
  bus.on('beam:denied', e => denied.add(e.reason));
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const { sectorId, placement: { pos: hub } } = manifest;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.world.currentSectorId = sectorId;
  state.world.sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const start = manifest.mapAnnotation.coursePos;
  const p = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, team: 0, player: state.player,
    pos: { ...start }, rot: 0,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()) }));
  state.playerId = p.id;
  registry.get('world').enterSector(sectorId);
  bus.flush();
  const initial = Math.round(distance(p.pos, start));
  const site = registry.get('asteroidSites');
  const record = () => site.getWorldSite(manifest.id);
  const bodies = () => state.entityList.filter(e => e.alive && e.data?.worldSiteId === manifest.id);
  const part = id => bodies().find(e => e.data.worldSiteComponentId === id);
  const item = id => bodies().find(e => e.data.worldSitePayloadId === id);
  const places = getSearchTargets(state, 'system', sectorId);
  const hits = rankPlaces(places, manifest.name, '', sectorId, p.pos, target => mapSearchTargetPriority(state, target));
  assert.equal(hits[0]?.id, manifest.id);
  assert.deepEqual(hits[0].coursePos, start);
  assert.match(hits[0].statusLine, /Shift\+Tab.*Q → Site Beam/);
  assert.ok(await registry.get('physics').prepareBackend(state, { reset: true }));
  let inspector;
  const screen = Object.assign(Object.create(chartScreen), {
    _ctx: { state, bus }, _root: { querySelector: () => null }, _selectedTarget: hits[0],
    _inspectorDetails: {}, _setCourseButton: {}, _activeTab: 'place',
    _syncPublicIdentity() {}, _updateEngageControl() {}, _updatePlotControl() {},
    _renderTabs() {}, _renderPlaceActions() {}, _renderNoteSlot() {},
    _paintInspectorBody(_state, _details, _button, body) { inspector = this._tabHtml(state, body); },
  });
  screen._updateInspector();
  assert.match(inspector, /Shift\+Tab.*Q → Site Beam/);
  const rebound = { ...state, settings: { controls: { bindings: { siteBeam: ['KeyZ'] } } } };
  assert.match(worldSiteMapMarkers(rebound, sectorId).find(s => s.id === manifest.id).statusLine, /Hold Z/);
  screen._activateSelectedCourse();
  assert.equal(state.nav.autopilot.active, true);
  let arrival = -1;
  for (let i = 0; i < 1080; i++) {
    sim.step();
    if (state.nav.autopilot.status === 'arrived' && arrival < 0) arrival = i;
    if (arrival >= 0 && i - arrival >= 60) break;
  }
  const snap = e => [Math.round(e.pos.x - hub.x), Math.round(e.pos.z - hub.z)];
  const range = target => Math.round(distance(target.pos, p.pos));
  assert.ok(initial > 250, 'the real sector entrance is outside beam range');
  assert.ok(arrival >= 0, state.nav.autopilot.status);
  t.diagnostic(`${initial} m flight, ${range(part(manifest.operations[0].componentId))} m to first work`);
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  const mountLamp = () => aimAtBeacon(t, state, bodies().find(e => e.data.role === 'world_site_root'));
  const lamp = mountLamp();
  const toggle = () => {
    const slice = contextWheelSlices(state).find(item => item.label === 'Site Beam');
    assert.ok(slice, 'the Q wheel offers the selected work');
    send({ type: 'wheelVerb', action: slice.action, phase: slice.phase });
  };
  function key(code, target, shiftKey = false, pick = null) {
    const point = { x: target.pos.x, z: target.pos.z, screenX: 800, screenY: 370, active: true };
    if (pick) Object.assign(point, hub, { pickId: pick.id, pickGeneration: pick.occupantGeneration });
    send({ type: 'pointermove', clientX: 800, clientY: 370 });
    send({ type: 'cursorProjection', ...target.pos, tetherPointer: point });
    sim.step();
    send(flightKeyDownDescriptor(state, { code, shiftKey }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code, shiftKey }));
    sim.step();
  }
  const select = target => {
    const pick = lamp();
    assert.equal(pick?.id, target.id, 'the next ring gap points at ' + target.data.worldSiteComponentId);
    key('Tab', target, true, pick);
    const got = state.entities.get(state.player.targetId);
    assert.equal(got?.id, target.id, JSON.stringify([target.data.worldSiteComponentId, got?.data?.worldSiteComponentId, got?.type]));
    assert.equal(selectedWorldSiteTarget(state)?.id, target.id);
  };
  const held = new Set();
  function hold(code, on) {
    if (held.has(code) === on) return;
    if (on) held.add(code); else held.delete(code);
    send(on ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  }
  function steer(goal, speed) {
    const dx = goal.x - p.pos.x, dz = goal.z - p.pos.z;
    const rate = Math.min(2.2, speed / Math.max(1, Math.hypot(dx, dz)));
    const x = dx * rate - p.vel.x, z = dz * rate - p.vel.z;
    const forward = x * Math.cos(p.rot) + z * Math.sin(p.rot);
    const side = z * Math.cos(p.rot) - x * Math.sin(p.rot);
    hold('KeyW', forward > 4);
    hold('KeyS', forward < -4);
    hold('Period', side > 4);
    hold('Comma', side < -4);
    sim.step();
  }
  function stop() {
    for (const code of held) hold(code, false);
    hold('KeyX', true);
    sim.runTicks(24);
    hold('KeyX', false);
  }
  function fly(goal, limit = 360) {
    for (let i = 0; i < limit && distance(p.pos, goal) > 7; i++) steer(goal, 75);
    stop();
  }
  function tow(load, pad) {
    const len = distance(load.pos, pad.pos);
    const dx = (pad.pos.x - load.pos.x) / len, dz = (pad.pos.z - load.pos.z) / len;
    const beyond = n => ({ x: pad.pos.x + dx * n, z: pad.pos.z + dz * n });
    fly(beyond(45));
    const trace = [['start', len, snap(load), snap(p), snap(pad)]];
    key('KeyF', load);
    assert.equal(state.player.tether.targetId, load.id, 'latch ' + JSON.stringify(trace));
    for (let i = 0; i < 840 && distance(load.pos, pad.pos) > load.radius + pad.radius - 11; i++) {
      steer(beyond(len + 60), 33);
      if (i % 90 === 0) trace.push([i, snap(load), snap(p), Math.round(state.player.tether.restLength)]);
    }
    for (const code of held) hold(code, false);
    key('KeyF', load);
    trace.push(['release', snap(load), snap(p), Math.round(distance(load.pos, pad.pos))]);
    // Time for the pilot to check the pad and switch to the beam.
    sim.runTicks(32);
    assert.ok(distance(load.pos, pad.pos) < load.radius + pad.radius, JSON.stringify(trace));
  }
  return { sim, state, p, record, part, item, toggle, select, mountLamp, range, fly, tow, hub, denied };
}

for (const m of SECTOR_WONDER_MANIFESTS) test(m.name + ' from its chart approach', async t => {
  const { sim, state, p, record, part, toggle, select, mountLamp, range, item, tow, fly, hub, denied } = await approach(t, m);
  for (const op of m.operations) {
    const target = part(op.componentId);
    assert.ok(target);
    if (op.verb === 'transfer') {
      select(target);
      const hint = worldSiteTargetInfoLine(target, state, p, range(target));
      assert.match(hint, /F tow .*m to socket/, hint);
      assert.match(worldSiteMapMarkers(state, m.sectorId).find(s => s.id === m.id).statusLine, /F tow to/);
      tow(item(op.payloadId), target);
    }
    if (op.componentId === 'high_chord') fly({ x: hub.x + 114, z: hub.z - 150 });
    if (op.verb !== 'transfer') select(target);
    assert.equal(selectedWorldSiteTarget(state)?.id, target.id);
    const hint = worldSiteTargetInfoLine(target, state, p, range(target));
    assert.match(hint, /Q → Site Beam/, hint);
    toggle();
    let i = 0;
    for (; i < 250 && !record().completedOperations[op.id]; i++) sim.step();
    const info = [op.id, target.id, range(target), state.input.actions.siteBeam, state.player.miningTargetId, i, state.ui.beamMode, [...denied]];
    if (selectedWorldSiteTarget(state)) toggle();
    sim.runTicks(18);
    assert.ok(record().completedOperations[op.id], JSON.stringify(info));
  }
  const machineId = m.consequences[0].intents[0].payload.machineId;
  assert.equal(record().stageId, 'secured');
  assert.equal(state.world.discovery[m.sectorId].machineShutdowns?.[machineId]?.cause, 'player_shutdown');
  const pin = worldSiteMapMarkers(state, m.sectorId).find(s => s.id === m.id);
  assert.match(pin.statusLine, /Secured/);
  // A change of stage remounts the site. The finished green dial
  // belongs to the new hull and no longer offers a work operation.
  const green = mountLamp();
  assert.equal(green()?.data.role, 'world_site_root');
});
