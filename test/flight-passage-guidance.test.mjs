import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { FLIGHT_PASSAGES, PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { TARE } from '../src/data/tare.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { mining } from '../src/systems/mining.js';
import { salvageActions } from '../src/systems/salvageActions.js';
import { scanner } from '../src/systems/scanner.js';
import { tare } from '../src/systems/tare.js';
import { world } from '../src/systems/world.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { commodityDisplayName } from '../src/ui/commodityNames.js';
import { passageLoadRead } from '../src/ui/passageLoadGuidance.js';
import { objectInfoLine, targetDisplayName, targetInteractionClass } from '../src/ui/targetPanel.js';
import { rankPlaces } from '../src/ui/chart/chartPlaces.js';
import { installDom } from './helpers/mini-dom.mjs';

const dom = installDom();
const { buildLocalModel, chartScreen, getSearchTargets, reconcileMapSelection,
  resolveCourseTarget, resolveGalaxyMapPlotAction, resolveGalaxyMapPrimaryAction } =
  await import('../src/ui/chart/chartScreen.js');
dom.restore();

const sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
function rig(site) {
  const sim = createSimulation({ seed: 4242, systems: [world, scanner, mining, salvageActions, tare], updateOrder: [] });
  const { state, registry } = sim;
  const sector = sectors[site.sectorId], owner = registry.get('world');
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.world.currentSectorId = sector.id;
  state.world.sectors = sectors;
  state.world.discovery = { [sector.id]: { discovered: true, visitedCount: 1 } };
  const active = state.world.activeSector = owner._emptySectorBag();
  const near = passagePoint(site, site.load[1] + 50, site.load[2]);
  const player = sim.spawn({ type: 'ship', pos: sectorLocalToGlobalForSector(near, sector.id),
    team: 0, hull: 100, hullMax: 100, data: { miningBeam: { range: 180 } } });
  state.playerId = player.id;
  materializePassage(owner, sector, active);
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  if (sector.id === TARE.sectorId) registry.get('tare')._sync();
  sim.bus.flush();
  const scan = () => {
    state.input.actions = { scanPulse: true };
    registry.get('scanner').update(1 / 60, state);
    sim.bus.flush();
  };
  const contact = () => buildLocalModel(state).contacts.find(c => c.entityId === load.id);
  const search = (query = site.load[4]) => rankPlaces(getSearchTargets(state, 'local', sector.id), query,
    '', sector.id, player.pos, () => 0).find(c => c.entityId === load.id);
  return { sim, state, player, load, scan, contact, search };
}

function inspect(state, target) {
  let html;
  const screen = Object.assign(Object.create(chartScreen), {
    _ctx: { state }, _root: { querySelector: () => null }, _selectedTarget: target,
    _inspectorDetails: {}, _setCourseButton: {}, _activeTab: 'place',
    _syncPublicIdentity() {}, _updateEngageControl() {}, _updatePlotControl() {},
    _renderTabs() {}, _renderPlaceActions() {}, _renderNoteSlot() {},
    _paintInspectorBody(_state, _details, _button, rendered) { html = rendered; },
  });
  screen._updateInspector();
  return html;
}

test('a real pulse earns each moving load on Local and search without granting a course into cover', () => {
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const { sim, state, load, scan, contact, search } = rig(site);
    try {
      assert.equal(contact(), undefined, site.name);
      assert.equal(search(), undefined, site.name);
      assert.equal(targetDisplayName(load, { state }), 'Derelict');
      assert.equal(targetInteractionClass(load, state), '');
      assert.equal(objectInfoLine(load, state), 'C · Scan to identify');
      scan();
      assert.equal(load.data.scanned, true, site.name);
      const mark = contact();
      assert.equal(mark?.kind, 'cargo', site.name);
      assert.equal(mark.stable.key, 'record:' + load.data.worldRecordId);
      assert.equal(mark.name, site.load[4]);
      assert.equal(targetDisplayName(load, { state }), mark.name);
      assert.equal(targetDisplayName(load, { state, concealWreck: true }), 'Derelict');
      assert.equal(targetInteractionClass(load, state), mark.objectClass);
      assert.equal(objectInfoLine(load, state), mark.chartNote);
      assert.equal(mark.objectClass, site.load[3] + ' t load');
      assert.ok(mark.chartNote.includes(commodityDisplayName(site.load[5]) + ' ×' + site.load[6]));
      assert.equal(search()?.kind, 'cargo', site.name);
      // The canvas click target retains kind and stable identity, but not optional flags.
      const click = { kind: mark.kind, stable: mark.stable, entityId: load.id, x: mark.x, z: mark.z };
      for (const target of [mark, search(), click]) {
        assert.equal(resolveCourseTarget(target), null);
        assert.equal(resolveGalaxyMapPrimaryAction(state, target), null);
        assert.equal(resolveGalaxyMapPlotAction(state, target).available, false);
      }
      load.pos.x += 125;
      load.pos.z -= 67;
      assert.equal(contact()?.x, load.pos.x);
      assert.equal(search()?.z, load.pos.z);
      assert.equal(reconcileMapSelection(state, mark)?.x, load.pos.x);
      const index = state.entityIndex;
      state.entityIndex = null;
      assert.equal(contact()?.x, load.pos.x, 'worker facade without an index');
      state.entityIndex = index;
      state.world.currentSectorId = 'sector_elsewhere';
      assert.equal(contact(), undefined);
      assert.equal(reconcileMapSelection(state, mark), null);
    } finally { sim.dispose(); }
  }
});

test('the inspector rereads the binding and closes on recovery, forged records and stale occupants', () => {
  const { sim, state, player, load, scan, contact, search } = rig(WRECK_VAULTS[2]);
  try {
    state.settings.controls.bindings = { scanPulse: ['KeyB'] };
    assert.equal(objectInfoLine(load, state), 'B · Scan to identify');
    assert.equal(search('Stolen Goods'), undefined);
    scan();
    const mark = contact();
    assert.equal(search('77 t Stolen Goods')?.entityId, load.id);
    state.settings.controls.bindings = { tether: ['KeyJ'], mine: ['KeyK'] };
    assert.match(inspect(state, mark), /J latch.*Hold K to dismantle.*Stolen Goods.*Contraband/);
    state.player.tether = { active: true, targetId: load.id, targetGeneration: load.occupantGeneration };
    assert.match(objectInfoLine(load, state), /J cut loose/);
    state.player.tether.targetGeneration++;
    assert.match(objectInfoLine(load, state), /J release current load first/);
    state.player.tether.active = false;
    state.settings.controls.bindings = { tether: [], mine: [] };
    assert.match(inspect(state, mark), /Bind Line in Settings.*Bind mining beam in Settings/);
    const pose = Object.create(load);
    assert.ok(passageLoadRead(state, pose));
    pose.occupantGeneration = load.occupantGeneration + 1;
    assert.equal(passageLoadRead(state, pose), null);
    const record = load.data.worldRecordId;
    load.data.worldRecordId = 'forged';
    assert.equal(contact(), undefined);
    load.data.worldRecordId = record;
    const original = state.entities.get(load.id);
    state.entities.set(load.id, { ...load, occupantGeneration: load.occupantGeneration + 1, data: {} });
    assert.equal(passageLoadRead(state, load), null);
    assert.equal(reconcileMapSelection(state, mark), null);
    state.entities.set(load.id, original);
    state.player.targetId = load.id;
    sim.registry.get('mining')._runPlayerBeam(player, { dps: 18, range: 180 }, 7, state);
    assert.equal(load.alive, false);
    assert.equal(contact(), undefined);
    assert.equal(reconcileMapSelection(state, mark), null);
  } finally { sim.dispose(); }
});

test('Dione guidance follows the working scale and its real receipt, with no payment for a flyby', () => {
  const { sim, state, load, scan } = rig(PASSAGE_BY_SECTOR[TARE.sectorId]);
  try {
    scan();
    const scale = sim.registry.get('tare'), flags = state.story.flags;
    const advice = () => passageLoadRead(state, load)?.note || '';
    flags[TARE.stepFlag] = 1;
    assert.doesNotMatch(advice(), /TARE/);
    flags[TARE.stepFlag] = 2;
    flags[TARE.goneFlag] = true;
    assert.doesNotMatch(advice(), /TARE/);
    delete flags[TARE.goneFlag];
    assert.match(advice(), /TARE.*1.2 km NW.*160 m.*6 m\/s or less/);
    const robot = state.entityList.find(e => e.data?.tare);
    robot.alive = false;
    assert.doesNotMatch(advice(), /TARE/);
    robot.alive = true;
    load.pos = { x: TARE.post.x + TARE.deckRadius, z: TARE.post.z };
    load.vel = { x: TARE.settleSpeed + 0.01, z: 0 };
    assert.match(advice(), /slow the load/);
    scale.update(1, state);
    assert.equal(flags[TARE.stepFlag], 2);
    load.vel.x = TARE.settleSpeed;
    assert.match(advice(), /hold steady/);
    assert.equal(flags[TARE.stepFlag], 2, 'guidance never settles the step');
    scale.update(1, state);
    assert.equal(flags[TARE.stepFlag], 3);
    assert.equal(load.data.weighedBy, robot.id);
    assert.equal(load.data.weighedMass, 90);
    assert.doesNotMatch(advice(), /TARE/);
    scale.update(1, state);
    assert.equal(state.entityList.filter(e => e.data?.tareFragment).length, 1);
    assert.equal(flags[TARE.paidFlag], 1);
  } finally { sim.dispose(); }
});
