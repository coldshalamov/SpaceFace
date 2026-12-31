import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// uiRoot's real DOM command handler is module-private. This test-only loader exposes
// that unchanged function, without patching game source or reproducing its behavior.
// register is supported by the repository's Node >=22.12 engine floor.
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  const result = await next(url, context);
  if (url.endsWith('/src/ui/uiRoot.js')) return { ...result,
    source: String(result.source) + '\\nexport { cycleTargetComponent as orchardRouteCycleComponent };\\n' };
  return result;
}`), import.meta.url);
const { orchardRouteCycleComponent } = await import('../src/ui/uiRoot.js');
const { shiftTab } = await import('./helpers/tabSelect.mjs');
const { createSimulation } = await import('../src/core/sim.js');
const { physics } = await import('../src/core/physics.js');
const { input, applyFlightKeyEvent } = await import('../src/systems/input.js');
const { mining } = await import('../src/systems/mining.js');
const { cargo } = await import('../src/systems/cargo.js');
const { asteroidSites } = await import('../src/systems/asteroidSites.js');
const { makeShipEntitySpec } = await import('../src/systems/ships.js');
const { save } = await import('../src/save/saveSystem.js');
const { fields } = await import('../src/systems/fields.js');
const { planetRuntime } = await import('../src/systems/planetRuntime.js');
const { traffic } = await import('../src/systems/traffic.js');
const { flightV3 } = await import('../src/systems/flightV3.js');
const { environmentalMachinery } = await import('../src/systems/environmentalMachinery.js');
const { PLANET_SITE } = await import('../src/data/planets.js');
const {} = await import('../src/data/fields.js');
const { world } = await import('../src/systems/world.js');

// Focused owner composition, not a complete production-manifest or browser proof.
// The route starts at Anvil's worker berth. Its normal worker, flight, input, planet,
// physics, mining, cargo and save owners execute. Continue uses the real world
// restoration entry; ambient world ticks and rendering remain outside this fixture.
// spawnBudget/crowded admission and the full production Continue finalizer are omitted.
const worldRecords = { ...world, update() {} };
const trafficWork = { ...traffic, update(dt, state) { this._stepAnvilWork(dt, state); } };

test('raw input harvests an Orchard lot and Continue preserves worker hardware and closes its socket', async () => {

  const sim = createSimulation({ seed: 424214, systems: [worldRecords, trafficWork,
    asteroidSites, input, flightV3, fields, planetRuntime, physics, environmentalMachinery, cargo, mining, save] });
  try {
    const state = sim.state;
    state.mode = 'flight'; state.world.currentSectorId = PLANET_SITE.sectorId;
    // G18-02: the contextual site beam and full stop moved to the Q context wheel — no
    // default keys. Saved custom bindings keep the old routes for this ordinary-input fixture.
    state.settings.controls.bindings = { ...(state.settings.controls.bindings || {}),
      siteBeam: ['KeyB'], brake: ['Digit0'] };
    state.settings.gameplay.physicsBackend = 'rapier-dynamic'; sim.step();
    let frame = state.entities.get(state.planet.orchardFrameId);
    assert.ok(frame);
    const collector = state.entities.get(state.planet.witnessId);
    const receiver = state.entityList.find(e => e.alive !== false
      && e.data?.itinerary?.kind === 'anvil_work' && e.data.itinerary.role === 'receiver');
    assert.ok(receiver);
    const workerRecordIds = { collector: collector.data.worldRecordId, receiver: receiver.data.worldRecordId };
    let player = sim.spawn({ ...makeShipEntitySpec('ship_kestrel', {
      pos: { x: collector.pos.x, z: collector.pos.z - 100 }, rot: Math.PI }), isPlayer: true });
    state.playerId = player.id;
    const facade = sim.registry.get('physics'), keys = sim.registry.get('input');
    assert.equal(await facade.prepareBackend(state), true);
    const assertRestoredWorkers = () => {
      const canonical = makeShipEntitySpec('ship_mule');
      const workers = {}, nativeAdmission = {};
      for (const [role, recordId] of Object.entries(workerRecordIds)) {
        const matches = state.entityList.filter(e => e.alive !== false && e.data?.worldRecordId === recordId);
        assert.equal(matches.length, 1, `${role} has exactly one live body for its durable ID`);
        const worker = workers[role] = matches[0];
        assert.equal(state.entities.get(worker.id), worker);
        assert.equal(worker.mass, canonical.mass);
        assert.equal(worker.radius, canonical.radius);
        assert.deepEqual(worker.propulsion, canonical.propulsion);
        assert.deepEqual(worker.data.weapons, []);
        assert.deepEqual(worker.data.fittings, canonical.data.fittings);
        assert.ok(worker.data.fittings.every(slot => slot === null));
        const record = facade._sg02.records.get(worker.id);
        nativeAdmission[role] = !!record;
        if (role === 'collector') assert.ok(record, 'the restored producer has actual native admission');
        if (record) {
          assert.equal(record.entity, worker);
          assert.equal(worker.physicsBody.mass, canonical.mass);
          assert.ok(Math.abs(record.body.mass() - canonical.mass) < 1e-4);
        }
      }
      console.log(JSON.stringify({ route: 'focused-worker-admission', tick: state.tick,
        livePerDurableId: { collector: 1, receiver: 1 }, nativeAdmission }));
      return workers;
    };
    sim.bus.on('ui:cycleComponent', ({ dir }) => orchardRouteCycleComponent(state, dir, sim.bus));
    let pickupEvents = 0;
    sim.bus.on('pickup:collected', () => { pickupEvents++; });
    let goal = { x: frame.pos.x + 170, z: frame.pos.z };
    const press = (code, pressed) => applyFlightKeyEvent(keys, { code, pressed });
    // A bounded feedback pilot emits keyboard transitions only. It never edits a
    // live pose/velocity or calls a native/machinery/collection mutation method.
    const pilot = (stop = 30) => {
      const dx = goal.x - player.pos.x, dz = goal.z - player.pos.z;
      const distance = Math.hypot(dx, dz), speed = Math.hypot(player.vel.x, player.vel.z);
      const error = Math.atan2(Math.sin(Math.atan2(dz, dx) - player.rot),
        Math.cos(Math.atan2(dz, dx) - player.rot));
      const turn = error - player.angVel * 0.4;
      press('ArrowLeft', turn < -0.035); press('ArrowRight', turn > 0.035);
      const brake = distance < stop || speed > 65 || Math.abs(error) > 0.5
        || speed * speed / 90 > distance - stop;
      press('Digit0', brake); press('KeyW', !brake && distance > stop);
    };
    const brake = () => {
      for (const code of ['ArrowLeft', 'ArrowRight', 'KeyW']) press(code, false);
      press('Digit0', true);
    };
    // Fetching the pod can carry the Mule back through the storm, which skims into the next empty
    // socket. That is ordinary work, so check the finite source as a whole: the delivered lot keeps
    // its four, any other lot is still aboard in its own socket, and no unit is made or lost.
    const sourceBalances = (lotId) => {
      const { lots, sourceRemaining } = state.sites.anvilOrchard;
      const own = lots.find(l => l.id === lotId);
      assert.deepEqual([own.units, own.outcome], [4, 'delivered']);
      for (const other of lots) if (other !== own) {
        assert.equal(other.outcome, 'retained');
        assert.notEqual(other.socket, own.socket);
      }
      assert.equal(sourceRemaining + lots.reduce((sum, l) => sum + l.units, 0), 48);
    };
    const selectSocket = (socket) => {
      // Tab selection is a sim edge now (no ui:cycleTarget bus command); the helper delivers that edge.
      for (let i = 0; i < state.entityList.length && state.player.targetId !== frame.id; i++)
        shiftTab(state);
      assert.equal(state.player.targetId, frame.id);
      for (let i = 0; i < 4 && (state.ui.componentSelection?.targetId !== frame.id
        || state.ui.componentSelection?.componentId !== `orchard_socket_${socket}`); i++)
        sim.bus.emit('ui:cycleComponent', { dir: 1 });
      assert.equal(state.ui.componentSelection?.targetId, frame.id);
      assert.equal(state.ui.componentSelection?.componentId, `orchard_socket_${socket}`);
    };
    // The rebalanced Mule sweeps the band more slowly than the pre-rebalance hull, so one
    // four-unit lot takes two passes into the same stowed socket rather than one. The loop
    // bound measures the ordinary route, not a speed promise.
    for (let i = 0; i < 14400 && !state.sites.anvilOrchard.lots.some(l => l.units === 4); i++) {
      pilot(); sim.step();
    }
    brake();
    const lot = state.sites.anvilOrchard.lots.find(l => l.units === 4);
    assert.ok(lot, 'the ordinary flown worker must fill a four-unit finite lot');
    const lotId = lot.id, socket = lot.socket, harvestTick = state.tick;
    assert.equal(state.sites.anvilOrchard.sourceRemaining, 44);
    assert.equal(state.sites.anvilOrchard.sockets[socket].status, 'stowed');
    selectSocket(socket); press('KeyB', true);
    for (let i = 0; i < 10; i++) sim.step();
    const savedSlot = structuredClone(state.sites.anvilOrchard.sockets[socket]);
    const savedLot = structuredClone(state.sites.anvilOrchard.lots.find(l => l.id === lotId));
    assert.equal(savedSlot.progress, 9);
    assert.equal(savedSlot.status, 'releasing');
    let admission, finalizerCalls = 0;
    // Focused replacement: native cold preparation plus flight-mode entry only.
    // Production renderer readiness and the complete UI finalizer are not exercised.
    sim.helpers.finalizeLoadedGame = () => {
      finalizerCalls++;
      assert.equal(state.mode, 'loading');
      admission = facade.prepareBackend(state).then(ok => {
        assert.equal(ok, true); state.mode = 'flight';
      });
      return admission;
    };
    const saves = sim.registry.get('save');
    assert.equal(saves.loadEnvelope(JSON.parse(JSON.stringify(saves.serialize('orchard-input-opening')))), true);
    assert.equal(finalizerCalls, 1); assert.ok(admission); await admission;
    assert.equal(state.mode, 'flight');
    assertRestoredWorkers();
    assert.deepEqual(state.sites.anvilOrchard.sockets[socket], savedSlot);
    assert.deepEqual(state.sites.anvilOrchard.lots.find(l => l.id === lotId), savedLot);
    player = state.entities.get(state.playerId);
    frame = state.entityList.find(e => e.alive !== false && e.data?.orchardKind === 'frame');
    assert.equal(state.entities.get(frame.id), frame);
    assert.ok(facade.readOrchardFramePose(frame), 'finalizer preparation preserves the exact authored root');
    selectSocket(socket); press('KeyB', false); press('KeyB', true);
    for (let i = 0; i < 1100 && state.sites.anvilOrchard.sockets[socket].status !== 'drifting'; i++) sim.step();
    press('KeyB', false); sim.step();
    assert.equal(state.sites.anvilOrchard.sockets[socket].status, 'drifting');
    const releaseTick = state.tick;
    const pod = state.entityList.find(e => e.alive !== false && e.data?.worldRecordId === lotId);
    assert.ok(pod); assert.equal(pod.data.amount, 4);
    assert.equal(pod._physicsPartition, 2, 'ordinary next-tick classification retains the released dynamic body');
    assert.ok(facade.readOrchardPodReady(pod));
    const before = state.player.cargo.items.cmdty_gas_hydrogen || 0;
    goal = pod.pos;
    for (let i = 0; i < 3600 && pod.alive !== false; i++) { pilot(4); sim.step(); }
    brake();
    assert.equal(pod.alive, false, 'ordinary proximity collection consumes the released body');
    assert.equal(pickupEvents, 1);
    assert.equal(state.sites.anvilOrchard.lots.find(l => l.id === lotId).outcome, 'delivered');
    assert.equal(state.player.cargo.items.cmdty_gas_hydrogen, before + 4);
    sourceBalances(lotId);
    const collectedTick = state.tick;
    admission = null;
    assert.equal(saves.loadEnvelope(JSON.parse(JSON.stringify(saves.serialize('orchard-input-collected')))), true);
    assert.equal(finalizerCalls, 2); assert.ok(admission); await admission;
    assert.equal(state.mode, 'flight');
    const restoredCollector = assertRestoredWorkers().collector;
    assert.equal(state.player.cargo.items.cmdty_gas_hydrogen, before + 4);
    assert.equal(state.entityList.some(e => e.alive !== false && e.data?.worldRecordId === lotId), false);
    assert.equal(state.sites.anvilOrchard.lots.find(l => l.id === lotId).outcome, 'delivered');
    console.log(JSON.stringify({ route: 'focused-ordinary-input', seed: 424214, harvestTick,
      savedProgress: savedSlot.progress, releaseTick, collectedTick, lotId,
      cargo: state.player.cargo.items.cmdty_gas_hydrogen, sourceRemaining: state.sites.anvilOrchard.sourceRemaining,
      finalizerCalls, pickupEvents }));

    // The delivered socket re-arms only through ordinary service after Continue.
    // Bound the wait to one weather cycle plus the native closing work.
    player = state.entities.get(state.playerId);
    frame = state.entityList.find(e => e.alive !== false && e.data?.orchardKind === 'frame');
    goal = { x: frame.pos.x + 170, z: frame.pos.z };
    for (let i = 0; i < 1200 && state.sites.anvilOrchard.sockets[socket].operation !== 'closed'; i++) {
      pilot(); sim.step();
    }
    brake();
    assert.equal(state.sites.anvilOrchard.sockets[socket].operation, 'closed');
    assert.equal(state.sites.anvilOrchard.sockets[socket].progress, 0);
    assert.equal(facade.readOrchardFramePose(frame).progress[socket], 0);
    sourceBalances(lotId);
    assert.equal(state.player.cargo.items.cmdty_gas_hydrogen, before + 4);
    assert.equal(pickupEvents, 1);
    console.log(JSON.stringify({ route: 'focused-Continue-native-service', closeTick: state.tick,
      workerId: restoredCollector.id, workerMass: restoredCollector.mass, workerRadius: restoredCollector.radius,
      sourceRemaining: state.sites.anvilOrchard.sourceRemaining, pickupEvents }));
  } finally {
    sim.dispose();
  }
});
