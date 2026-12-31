import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { FLIGHT_PASSAGES, PASSAGE_BY_SECTOR, passageFreight } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { chartZoneAt, chartZonesForSector, flightRouteZone, isFlightZone, withFlightApproach, zoneAt, zonesForSector } from '../src/data/sectorZones.js';
import { SECTORS } from '../src/data/sectors.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { scanner } from '../src/systems/scanner.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { routeFollower } from '../src/systems/routeFollower.js';
import { save } from '../src/save/saveSystem.js';
import { installDom, dispatch } from './helpers/mini-dom.mjs';
import { rankPlaces } from '../src/ui/chart/chartPlaces.js';
import { flightBrief } from '../src/ui/chart/flightBrief.js';
import { createUiInput } from '../src/ui/input.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { observePassage } from '../src/world/flightPassageRun.js';
import { configureRacingCorridorSession } from '../src/world/racingCorridor.js';

// The chart reads DOM availability once when its module is evaluated.
const dom = installDom();
const { buildSystemModel, chartScreen, getSearchTargets, mapSearchMatches, mapSearchTargetPriority,
  emitGalaxyMapPrimaryAction, resolveGalaxyMapPlotAction, resolveGalaxyMapPrimaryAction,
  resolveRouteEngageAction, systemZoneTarget } = await import('../src/ui/chart/chartScreen.js');
dom.restore();

const sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
const sites = [...FLIGHT_PASSAGES, ...WRECK_VAULTS];
const toGlobal = (site, point) => sectorLocalToGlobalForSector(point, site.sectorId);
const zoneId = site => 'zone_' + site.id;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function flight(state, site) {
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.world.currentSectorId = site.sectorId;
  state.world.sectors = sectors;
  state.world.discovery = { [site.sectorId]: { discovered: true, visitedCount: 1 } };
}

function systemPick(state, site) {
  const model = buildSystemModel(state, site.sectorId);
  const zone = model.zones.find(z => z.id === zoneId(site));
  assert.ok(zone, site.name + ' appears on the system map');
  return systemZoneTarget(zone, site.sectorId, state.entities.get(state.playerId)?.pos);
}

test('navigation markers leave the ambient district list and underlying danger intact', () => {
  for (const sector of SECTORS) {
    const ambient = zonesForSector(sector.id);
    const charted = chartZonesForSector(sector.id);
    const local = sites.filter(site => site.sectorId === sector.id);
    assert.deepEqual(charted.filter(zone => isFlightZone(zone.id)).map(zone => zone.id), local.map(zoneId));
    assert.deepEqual(charted.filter(zone => !isFlightZone(zone.id)), ambient);
    assert.equal(chartZonesForSector(sector.id, false), ambient);
    for (const site of local) {
      const { x, z } = site.entry;
      const district = zoneAt(sector.id, x, z);
      assert.equal(isFlightZone(district?.id), false);
      assert.equal(chartZoneAt(sector.id, x, z, false), district);
      assert.equal(chartZoneAt(sector.id, x, z)?.id, zoneId(site));
    }
  }
  assert.equal(isFlightZone('zone_passage_player_authored'), false);
});

test('local passages and vaults can be found by name or activity with overlays off, apart from the station directory', () => {
  for (const site of sites) {
    const state = createGameState(49);
    flight(state, site);
    const vault = site.id.startsWith('vault_');
    const terms = vault ? ['vault', 'maze'] : ['passage', 'dive'];
    const stem = vault ? 'zone_vault_' : 'zone_passage_';
    const pick = systemPick(state, site);
    assert.equal(pick.chartNote, site.reason);
    assert.deepEqual(pick.drawPos, site.entry);
    const action = resolveGalaxyMapPrimaryAction(state, pick);
    assert.equal(action.kind, 'waypoint');
    assert.equal(action.label, 'Fly to entrance');
    assert.deepEqual(action.coursePayload.pos, toGlobal(site, site.entry));
    assert.equal(action.coursePayload.arrivalRadius, 56);
    for (const level of ['local', 'system', 'galaxy']) {
      const targets = getSearchTargets(state, level, site.sectorId, null, null, false);
      const local = targets.filter(target => target.sectorId === site.sectorId && target.id?.startsWith?.(stem));
      assert.deepEqual(local, [pick], 'exactly one local site of that kind is listed');
      for (const query of [site.name, site.name.replaceAll('’', "'"), ...terms]) {
        assert.ok(mapSearchMatches(local[0], query), site.name + ' missing for ' + query);
      }
      assert.equal(rankPlaces(targets, '', 'repair', site.sectorId, null)
        .some(target => target.kind === 'zone'), false);
    }
    state.run = { kind: 'survival', phase: 'active' };
    assert.equal(getSearchTargets(state, 'system', site.sectorId).some(hit => hit.id === zoneId(site)), false);
  }
});

test('from Helios, each known flight site adds its local entrance to the plotted jumps without steering', () => {
  const state = createGameState(49);
  const home = PASSAGE_BY_SECTOR.sector_helios_prime;
  flight(state, home);
  const matches = q => rankPlaces(getSearchTargets(state, 'galaxy', home.sectorId), q, '', home.sectorId,
    null, t => mapSearchTargetPriority(state, t));
  assert.equal(matches('dive')[0].id, zoneId(home), 'local flight comes first');
  assert.equal(matches('maze Orcus').length, 0);
  assert.equal(matches('Shadow Orrery').length, 0, 'the fog still hides a remote maze');
  const [quarry] = matches('maze Pallas');
  assert.equal(quarry.name, 'Lockjaw Quarry');
  assert.match(flightBrief(state, quarry), /Pallas Drift.*Plot Course, then Engage Route/);
  assert.doesNotMatch(flightBrief(state, quarry), /Lapidary hopper/);
  for (const site of sites.filter(s => s.sectorId !== home.sectorId)) {
    state.world.discovery[site.sectorId] = { discovered:true, visitedCount:1 };
    const found = matches(site.name).filter(t => t.id === zoneId(site));
    assert.equal(found.length, 1, site.name);
    const [remote] = found;
    if (site.crest) assert.ok(mapSearchMatches(remote, 'green hoops'), site.name);
    if (site.bank) assert.ok(mapSearchMatches(remote, 'pink bank'), site.name);
    if (site.id === 'passage_phoebe_echo') assert.ok(mapSearchMatches(remote, 'Sound Check'));
    const action = resolveGalaxyMapPrimaryAction(state, remote);
    assert.equal(action.kind, 'route');
    assert.deepEqual(action.coursePayload, { type:'sector', sectorId:site.sectorId, path:null,
      label:site.name, flightZoneId:zoneId(site) });
    assert.deepEqual(resolveGalaxyMapPlotAction(state, remote).coursePayload, action.coursePayload);
    const jump = { from:home.sectorId, to:site.sectorId, fuel:17 };
    const route = { legs:[jump], totalHops:1, totalFuel:17 };
    const trip = withFlightApproach(route, zoneId(site));
    assert.equal(trip.totalHops, 1);
    assert.equal(trip.totalFuel, 17);
    assert.equal(trip.legs.length, 2);
    assert.equal(route.legs.length, 1);
    assert.equal(flightRouteZone(trip.legs[1])?.id, zoneId(site));
    assert.equal(withFlightApproach(route, zoneId(home)), route);
    assert.equal(withFlightApproach(route, 'zone_vault_unknown'), route);
    const arrived = createGameState(49);
    flight(arrived, site);
    assert.doesNotMatch(flightBrief(arrived, remote), /Engage Route/);
    const local = resolveGalaxyMapPrimaryAction(arrived, remote);
    assert.equal(local.label, 'Fly to entrance');
    assert.deepEqual(local.coursePayload.pos, toGlobal(site, site.entry));
    assert.deepEqual(trip.legs[1].target, local.coursePayload.pos);
    assert.equal(trip.legs[1].arrivalRadius, local.coursePayload.arrivalRadius);
  }
  state.run = { kind:'survival', phase:'active' };
  assert.deepEqual(matches('Lockjaw Quarry'), []);
});

test('Engage, manual interruption and Continue keep the selected quarry distinct from the ring in Pallas', () => {
  const state = createGameState(49), bus = createBus();
  const home = PASSAGE_BY_SECTOR.sector_helios_prime, site = WRECK_VAULTS[0];
  flight(state, home);
  state.world.discovery.sector_ceres_belt = {discovered:true};
  state.playerId = 1;
  state.entities.set(1, {id:1, alive:true, pos:{x:200,z:0}, vel:{x:0,z:0}, rot:0, radius:7});
  const follower = Object.create(routeFollower);
  follower.init({state, bus});
  const step = () => { bus.flush(); follower.update(SIM_DT, state); bus.flush(); };
  const owner = Object.assign(Object.create(world), {state,bus});
  bus.on('ui:setCourse', p => owner._onSetCourse(p));
  const pick = zone => getSearchTargets(state, 'system', home.sectorId).find(row => row.id === zoneId(zone));
  const remote = pick(site);
  const plot = target => { emitGalaxyMapPrimaryAction(bus, resolveGalaxyMapPrimaryAction(state, target)); step(); };
  plot(remote);
  const nav = () => state.nav;
  assert.equal(nav().autopilot.active, false);
  assert.equal(nav().route.totalHops, 2);
  assert.equal(nav().route.legs.length, 3);
  assert.match(resolveRouteEngageAction(state, remote).reason, /Lockjaw Quarry entrance/);
  follower.engage();
  step();
  plot(pick(PASSAGE_BY_SECTOR[site.sectorId]));
  assert.equal(nav().executor.engaged, false);
  assert.equal(resolveRouteEngageAction(state).label, 'Engage Route');
  follower.engage();
  assert.equal(nav().executor.legs.at(-1).label, 'Broken Stone Ring');
  plot(remote);
  follower.engage();
  step();
  for (const sectorId of ['sector_ceres_belt',site.sectorId]) {
    state.world.currentSectorId = sectorId;
    bus.emit('sector:enter', {sectorId});
    step();
  }
  assert.equal(nav().executor.legIndex, 2);
  assert.equal(nav().autopilot.label, site.name);
  nav().autopilot.active = false;
  bus.emit('nav:autopilot', {status:'manual'});
  step();
  const file = Object.assign(Object.create(save), {state,bus});
  const saved = file._serializeNav();
  state.nav = {};
  file._restoreNav(saved);
  bus.emit('save:loaded', {});
  step();
  assert.equal(nav().executor.engaged, false);
  assert.equal(nav().autopilot.active, false);
  follower.engage();
  step();
  assert.deepEqual(nav().autopilot.target, toGlobal(site, site.entry));
  assert.equal(nav().autopilot.arrivalRadius, 56);
  bus.emit('nav:autopilot', {status:'arrived'});
  step();
  assert.equal(nav().executor.status, 'arrived');
  assert.equal(nav().route, null);
  assert.equal(nav().autopilot.active, false);
  assert.deepEqual(nav().waypoint, { kind:'zone', label:site.name, reason:site.name, pos:toGlobal(site,site.entry) });
});

test('temporary circuit sessions never advertise absent passages or vaults', t => {
  const state = createGameState(49);
  const site = WRECK_VAULTS[0];
  flight(state, site);
  state.world.sectors = structuredClone(sectors);
  configureRacingCorridorSession(state, true);
  t.after(() => configureRacingCorridorSession(state, false));
  const targets = getSearchTargets(state, 'system', site.sectorId);
  assert.equal(targets.some(hit => /^zone_(passage|vault)_/.test(hit.id)), false);
  configureRacingCorridorSession(state, false);
  assert.ok(systemPick(state, site));
});

test('N, / and Enter frame a local passage without replacing the tracked job until the pilot commits', t => {
  const env = installDom();
  const doc = env.document, oldWindow = globalThis.window;
  const originalDraw = chartScreen._draw;
  const keys = [];
  doc.addEventListener = (type, fn) => { if (type === 'keydown') keys.push(fn); };
  doc.removeEventListener = () => {};
  doc.activeElement = doc.body;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1366, innerHeight: 768, devicePixelRatio: 1 };
  t.after(() => {
    chartScreen._draw = originalDraw;
    if (chartScreen._visible) chartScreen.onHide();
    env.restore();
    globalThis.window = oldWindow;
  });
  const state = createGameState(49), bus = createBus();
  const site = PASSAGE_BY_SECTOR.sector_ceres_belt;
  flight(state, site);
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: toGlobal(site, { x: 0, z: 0 }), vel: { x: 0, z: 0 } };
  state.entities.set(1, player);
  state.playerId = player.id;
  state.ui.trackedMissionId = 'job';
  state.missions.active = [{ id: 'job', title: 'Bring back ore', destSectorId: site.sectorId }];
  const original = state.nav.waypoint = {
    kind: 'mission', missionId: 'job', label: 'Bring back ore', sectorId: site.sectorId, pos: { ...player.pos },
  };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  const select = root.querySelector.bind(root);
  root.querySelector = selector => {
    const el = select(selector);
    if (selector === 'canvas') el.getContext = () => null;
    if (selector === '.gm-search-input' && !el.select) { el.select = () => {}; el.value = ''; }
    return el;
  };
  const courses = [];
  bus.on('ui:setCourse', course => courses.push(course));
  let top = null;
  const manager = { isOpen: () => !!top, top: () => top,
    pushScreen(id) { top = id; chartScreen.onShow(ctx); return true; },
    popScreen() { top = null; chartScreen.onHide(); },
  };
  const ctx = { state, bus, registry: { get: () => null }, screenManager: manager };
  // Exercise the shipped markup, place finder, search handler and course button.
  // Only the canvas painter is outside this controller test.
  chartScreen._draw = () => {};
  chartScreen.mount(root, ctx);
  const controls = createUiInput(ctx, manager);
  t.after(() => controls.dispose());
  const key = (key, target) => ({ key, target, preventDefault() {}, stopPropagation() {} });
  const open = { ...key('n', doc.body), code: 'KeyN' };
  for (const listener of keys) listener(open);
  assert.equal(top, 'galaxyMap');
  assert.equal(chartScreen._activeLevel(), 'system');
  assert.match(root.textContent, /\/ · Ctrl K/);
  const search = root.querySelector('.gm-search-input');
  assert.equal(chartScreen.onKey({ ...key('/', root), code: 'Slash' }, ctx), true);
  assert.ok(doc.activeElement === search, 'slash moves focus to search');
  dispatch(search, 'focus');
  const menu = root.querySelector('#gm-place-results');
  assert.match(menu.textContent, /Flight passage/);
  assert.match(menu.textContent, /Goal/);
  assert.ok(menu.textContent.indexOf('Goal') < menu.textContent.indexOf(site.name));
  search.value = 'dive copper';
  dispatch(search, 'input');
  assert.match(menu.textContent, /Drill Gallery/);
  // mini-dom implements closest() for one selector at a time.
  for (const el of [search, root.querySelector('#gm-set-course-btn')]) {
    const closest = el.closest.bind(el);
    el.closest = list => list.split(',').map(s => closest(s.trim())).find(Boolean) || null;
  }
  assert.equal(chartScreen.onKey(key('n', search), ctx), false, 'the chart leaves typed letters to the field');
  for (const listener of search.listeners.keydown) listener(key('Enter', search));
  assert.equal(chartScreen._selectedTarget.id, zoneId(site));
  assert.ok(distance(chartScreen._camera.focusGlobal, toGlobal(site, site.entry)) < 1e-4);
  assert.match(root.querySelector('.gm-inspector-details').textContent, /Round the rock shoulder/);
  const primary = root.querySelector('#gm-set-course-btn');
  assert.equal(primary.textContent, 'Fly to entrance');
  assert.ok(doc.activeElement === primary, 'selecting a result moves focus to its primary action');
  assert.equal(courses.length, 0);
  assert.equal(state.nav.waypoint, original);
  assert.equal(chartScreen.onKey(key('Enter', primary), ctx), false, 'native button owns Enter');
  primary.click();
  assert.equal(courses.length, 1);
  assert.deepEqual(courses[0].pos, toGlobal(site, site.entry));
  assert.equal(courses[0].autopilot, true);
  assert.equal(state.ui.trackedMissionId, 'job');
  assert.equal(top, null);

  // In a sector with a side vault the pilot can also pick its name directly.
  const vault = WRECK_VAULTS[0];
  flight(state, vault);
  player.pos = toGlobal(vault, { x: 0, z: 0 });
  manager.pushScreen('galaxyMap');
  assert.equal(chartScreen.onKey({ ...key('/', root), code: 'Slash' }, ctx), true);
  dispatch(search, 'focus');
  const row = [...menu.querySelectorAll('[data-pal]')].find(el => el.textContent.includes(vault.name));
  assert.ok(row, vault.name + ' in local suggestions');
  row.click();
  assert.equal(chartScreen._selectedTarget.id, zoneId(vault));
  assert.ok(distance(chartScreen._camera.focusGlobal, toGlobal(vault, vault.entry)) < 1e-4);
  assert.equal(courses.length, 1, 'browsing a second site issues no course');

  // Start from Browse without having to know a site's name. A result goes
  // through the same selector as a typed query, with no commitment to fly.
  state.story.flags.passage_pallas_drift_flank_cs = 270;
  const browse = root.querySelector('.gm-places-btn');
  const filters = [...root.querySelectorAll('[data-place-service]')];
  const flightSites = filters.find(el => el.dataset.placeService === 'flight');
  const stations = filters.find(el => el.dataset.placeService === '');
  assert.equal(flightSites.textContent.trim(), 'Flight sites');
  browse.click();
  assert.doesNotMatch(menu.textContent, /Lockjaw Quarry/);
  flightSites.click();
  const displayed = chartScreen._searchResultsList;
  const near = PASSAGE_BY_SECTOR[vault.sectorId];
  assert.deepEqual(displayed.slice(0, 2).map(item => item.id), [zoneId(near), zoneId(vault)]);
  assert.equal(displayed.length, sites.filter(s => sectors[s.sectorId].charted || s.sectorId === vault.sectorId).length);
  assert.match(menu.textContent, /Here · Flight passage · 1\/2 flown/);
  assert.match(menu.textContent, /Freight Lift Apron/);
  assert.doesNotMatch(menu.textContent, /Shadow Orrery|Lapidary hopper/);
  stations.click();
  assert.ok(chartScreen._searchResultsList.length);
  assert.ok(chartScreen._searchResultsList.every(item => item.kind === 'station'));
  flightSites.click();
  menu.querySelector('.gm-search-item').click();
  assert.equal(chartScreen._selectedTarget.id, zoneId(near));
  assert.equal(primary.textContent, 'Fly to entrance');
  assert.equal(courses.length, 1);
  assert.equal(state.ui.trackedMissionId, 'job');
});

// Focus on the charted departure corridor and the real solid site. Keep ambient
// encounters, traffic and unrelated sector spawns out of this repeatable run.
// Where to swap pitch keys, measured along the deck from the charted entrance.
// These are pilot inputs for a stock Kestrel. The course does not steer them.
const turnOver = {
  sector_veil_nebula: 239, sector_ashfall_reach: 210, sector_haumea_rift: 172,
  sector_proteus_well: 20, sector_triton_wake: 142, sector_sedna_dark: 166,
};
for (const site of sites) flyTo(site);
const home = PASSAGE_BY_SECTOR.sector_helios_prime;
const { x, z, heading:rot } = sectors[home.sectorId].openingSeat;
const launch = { x, z, rot };
flyTo(home, launch, 'New Game', 'dive');
flyTo(home, launch, 'New Game with a loaded Line', 'tow');
for (const id of ['sector_helios_prime', 'sector_ceres_belt', 'sector_the_bolus']) {
  const site = PASSAGE_BY_SECTOR[id];
  const station = sectors[id].stations[0];
  const scale = 200 / distance(site.entry, station.pos);
  const x = station.pos.x + (site.entry.x - station.pos.x) * scale;
  const z = station.pos.z + (site.entry.z - station.pos.z) * scale;
  flyTo(site, { x, z }, 'near ' + station.name);
}

function flyTo(site, origin = { x: 0, z: 0 }, from = 'the sector origin', run = '') {
  const sid = site.sectorId;
  test('fly to ' + site.name + ' from ' + from, async t => {
    const tow = run === 'tow';
    const zoneWorld = { ...world, update(_dt, state) {
      this._tickZoneLabel(state);
      observePassage(state, this.bus);
    } };
    const systems = site.walls || tow ? [zoneWorld, input, actions, flightV3, physics, combat, tetherGameplay, scanner]
      : [zoneWorld, input, flightV3, physics];
    const sim = createSimulation({ seed: 543, systems });
    t.after(() => sim.dispose());
    const { state, bus } = sim;
    flight(state, site);
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const start = toGlobal(site, origin);
    const entry = toGlobal(site, site.entry);
    const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, player: state.player, pos: start, rot: origin.rot || 0,
      ...(site.walls || tow ? { fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules.slice()) } : {}),
    }));
    state.playerId = player.id;
    const owner = sim.registry.get('world');
    const active = state.world.activeSector = owner._emptySectorBag();
    materializePassage(owner, sectors[sid], active);
    assert.equal(active.dressing.filter(row => row.passageId === site.id).length, site.bars.length);
    assert.equal(await sim.registry.get('physics').prepareBackend(state, { reset: true }), true);
    const entered = [], hits = [], credit = [];
    bus.on('world:zoneEntered', row => entered.push(row));
    bus.on('flight:passage', row => credit.push(row));
    bus.on('physics:impact', e => { if (e.aId === player.id || e.bId === player.id) hits.push([e.tick,
      e.preSolveClosingSpeed, e.aId === player.id ? e.bId : e.aId]); });
    const places = getSearchTargets(state, 'system', sid);
    const hitsByName = rankPlaces(places, site.name, '', sid, player.pos, target => mapSearchTargetPriority(state, target));
    assert.equal(hitsByName[0]?.id, zoneId(site));
    const screen = Object.assign(Object.create(chartScreen), { _ctx: { state, bus }, _selectedTarget: hitsByName[0] });
    screen._activateSelectedCourse();
    assert.equal(state.nav.autopilot.active, true);
    let arrival = -1, atArrival = 0;
    for (let i = 0; i < 1500; i++) {
      sim.step(SIM_DT);
      if (state.nav.autopilot.status === 'arrived' && arrival < 0) {
        arrival = i;
        atArrival = distance(player.pos, entry);
      }
      if (arrival >= 0 && i - arrival >= 90) break;
    }
    const remaining = distance(player.pos, entry);
    assert.ok(arrival >= 0, 'autopilot status ' + state.nav.autopilot.status);
    assert.equal(state.nav.autopilot.active, false, 'the pilot has control again');
    assert.ok(atArrival >= 30 && atArrival <= 60, 'handed back at ' + atArrival + ' WU');
    assert.ok(remaining < 72, 'coasted outside the entrance to ' + remaining + ' WU');
    const angle = player.rot - site.rot - Math.PI / 2;
    assert.ok(Math.cos(angle) > 0.999, 'facing away from the dive by ' + Math.acos(Math.cos(angle)) * 180 / Math.PI);
    const lateral = (player.pos.x - entry.x) * site.cos + (player.pos.z - entry.z) * site.sin;
    const behind = (player.pos.x - entry.x) * site.sin - (player.pos.z - entry.z) * site.cos;
    assert.ok(Math.abs(lateral) <= 8 && behind >= 25 && behind < 55, 'missed the run-in ' + [lateral, behind]);
    assert.ok(Math.hypot(player.vel.x, player.vel.z) < 12, 'ship settled after handback');
    assert.ok(entered.some(row => row.zoneId === zoneId(site) && row.reason === site.reason));
    assert.equal(state.world.currentZone?.name, site.name);
    assert.deepEqual(hits, []);
    assert.equal(credit.length, 0);
    if (run || site.crest || site.walls) {
      Object.assign(state.settings.gameplay, { steeringView:tow ? 'overhead' : 'racing', steeringViewChosen:true, controlScheme:'pilot' });
      const keys = sim.registry.get('input');
      const hold = code => keys.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }));
      const release = code => keys.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
      const progress = () => (player.pos.z - entry.z) * site.cos - (player.pos.x - entry.x) * site.sin;
      function latch(prize) {
        const point = { ...prize.pos, active:true, screenX:940, screenY:432 };
        keys.ingestLaneDomEvent({ type:'pointermove', clientX:940, clientY:432 });
        keys.ingestLaneDomEvent({ type:'cursorProjection', ...prize.pos, tetherPointer:point });
        sim.step();
        keys.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code:'KeyF' }, () => point));
        sim.step();
        release('KeyF'); sim.step();
        assert.equal(state.player.tether.targetId, prize.id, 'latch from ' + distance(player.pos, prize.pos));
        assert.equal(state.player.tether.active, true);
      }
      if (tow) {
        const tub = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
        latch(tub);
        assert.equal(state.passageLampView?.load?.beams, 0, 'both bodies in the white lights');
        assert.equal(toggleSteeringView(state, bus), true);
        sim.step();
        hold('KeyW'); hold('ShiftLeft');
        let energy, lowest = Infinity;
        bus.on('flight:passage', () => { energy = player.boost.energy; });
        for (let i = 0; i < 300 && !passageFreight(state, site, 'dive'); i++) {
          sim.step();
          lowest = Math.min(lowest, player.boost.energy);
        }
        assert.equal(passageFreight(state, site, 'dive')?.tons, 24);
        assert.ok(lowest < .65 * player.boost.max);
        assert.equal(energy, player.boost.max);
        assert.equal(state.player.tether.targetId, tub.id);
        assert.deepEqual(credit.map(c => c.route), ['dive']);
        assert.deepEqual(hits, []);
        return;
      }
      if (site.walls) {
        hold('KeyC'); sim.step();
        release('KeyC'); sim.step();
      }
      const dip = site.crest?.[0][1] < 0;
      if (site.vents) {
        hold('KeyW');
        for (let i = 0; i < 210 && progress() < 78; i++) sim.step(SIM_DT);
        release('KeyW');
        assert.ok(player.pos.y < -38, 'dive into the intake before pulling up');
      } else if (site.crest) {
        hold(dip ? 'KeyW' : 'KeyS');
        for (let i = 0; i < 300 && progress() < turnOver[sid]; i++) sim.step(SIM_DT);
        release(dip ? 'KeyW' : 'KeyS');
      }
      const pitch = dip || site.vents ? 'KeyS' : 'KeyW';
      hold(pitch);
      for (let i = 0; i < 600 && !credit.length; i++) {
        sim.step(SIM_DT);
        if (site.walls) {
          const speed = Math.hypot(player.vel.x, player.vel.z);
          if (progress() >= 260 + site.load[2] - speed * speed / 240 - 10) break;
        }
      }
      release(pitch);
      if (site.walls) {
        hold('KeyX');
        sim.runTicks(125);
        release('KeyX');
        const prize = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
        assert.ok(prize.data.scanned);
        if (site.vents) assert.ok(player.pos.y > 36, 'remain above the lip while braking');
        else assert.ok(player.pos.y < -25, 'stay underneath the deck after letting go');
        latch(prize);
        assert.deepEqual(credit, [], 'a side vault never spends the main refill');
      } else {
        assert.deepEqual(credit.map(c => [c.id, c.route]), [[site.id, site.crest ? 'crest' : 'dive']],
          'manual pitch from the helm handoff should clear ' + site.name);
      }
      assert.deepEqual(hits, []);
    }
  });
}
