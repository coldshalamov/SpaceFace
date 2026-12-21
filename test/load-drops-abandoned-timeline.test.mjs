import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { fnv1a } from '../src/save/checksum.js';
import { save } from '../src/save/saveSystem.js';
import { automation } from '../src/systems/automation.js';
import { intervention } from '../src/systems/intervention.js';
import { world } from '../src/systems/world.js';
import { createMarketNews } from '../src/ui/marketNews.js';
import { wreckEcologyMarkers } from '../src/ui/wreckEcologyMarkers.js';

const HOME = 'sector_helios_prime';
const AWAY = 'sector_tethys_junction';

function flight(t, systems = []) {
  const sim = createSimulation({ seed: 4242, systems: [...systems, save] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HOME;
  registry.get('world')?.enterSector(HOME);
  state.playerId = sim.spawn({
    type: 'ship', defId: 'ship_kestrel', team: 0,
    pos: { x: 120, z: -80 }, hull: 140, hullMax: 140, radius: 6,
  }).id;
  return { ...sim, writer: registry.get('save') };
}

function rememberNews({ bus, state }) {
  bus.emit('site:courierLost', {
    siteId: 'lime', cargo: { cmdty_ore_iron: 2 }, stationId: 'st_helios_prime', receipt: null,
  });
  bus.emit('news:publish', {
    id: 'legend:rescues', eventId: 'legend:rescues', source: 'chronicler',
    sourceRef: 'legend:rescues:a3', kind: 'chronicler-legend',
    text: 'A Hand in the Dark — Three crews came home.', headline: 'A Hand in the Dark',
    formedAt: state.simTime, evidence: [],
  });
  assert.ok(state.worldNews.markers.some(m => m.kind === 'courier_lost'));
  assert.equal(state.worldNews.legendDay, Math.floor(state.simTime / 600));
}

test('loading replaces chart pins and headline keys, including saves from before worldNews', (t) => {
  const sim = flight(t);
  const { state, writer } = sim;
  const news = createMarketNews(sim.registry.ctx);
  t.after(() => news.destroy());
  const env = JSON.parse(JSON.stringify(writer.serialize('quick')));
  // A partial section and an older envelope with no section exercise the two
  // historic shapes through validation, migration, and the full restore.
  for (const section of [{ lastDigest: 42, sectorSnap: null, legendDay: null }, undefined]) {
    rememberNews(sim);
    const readNews = writer._saveCapturePlan().find(([key]) => key === 'worldNews')[1];
    assert.equal(readNews().markers.length, 1);
    if (section) env.data.worldNews = section;
    else delete env.data.worldNews;
    env.checksum = fnv1a(JSON.stringify(env.data));
    assert.equal(writer.loadEnvelope(env, 'quick'), true);
    assert.deepEqual(state.worldNews, section ? { lastDigest: 42 } : {});
    assert.deepEqual(wreckEcologyMarkers(state, HOME), []);
    const next = writer.serialize('quick').data.worldNews;
    assert.deepEqual(readNews(), next, 'even a pre-load capture reader sees the new bag');
    assert.deepEqual(next.markers, []);
    assert.equal(next.legendDay, null);
  }
});

test('New Game clears the chart and allows the first legend of the new campaign', (t) => {
  const sim = flight(t);
  const news = createMarketNews(sim.registry.ctx);
  t.after(() => news.destroy());
  rememberNews(sim);
  sim.bus.emit('game:newGame', { seed: sim.state.meta.seed });
  assert.deepEqual(sim.state.worldNews, {});
  rememberNews(sim);
  assert.ok(news.getLog().some(row => row.kind === 'chronicler-legend'));
});

test('the page chart adopts only the worker’s committed news, including an empty restore', (t) => {
  const sim = flight(t);
  const page = { state: createGameState(4242), bus: createBus(), helpers: {} };
  page.registry = createPresentationRegistry(page);
  const news = createMarketNews(page);
  t.after(() => news.destroy());
  for (const type of ['save:restoring', 'save:worldNewsRestored', 'save:restoreCommitted']) {
    sim.bus.on(type, payload => page.bus.emit(type, projectBridgeEvent(type, payload).flat));
  }
  const env = JSON.parse(JSON.stringify(sim.writer.serialize('quick')));
  const pin = { id: 'wreck:hulk', kind: 'wreck_ecology', name: 'Cold Hulk', sectorId: HOME,
    x: 120, z: -40, sourceRef: 'wreckEcology:hulk' };
  for (const section of [{ markers: [pin], claimLegs: { 'dock:body:3': true } }, null]) {
    rememberNews(page);
    env.data.worldNews = section;
    env.checksum = fnv1a(JSON.stringify(env.data));
    assert.equal(sim.writer.loadEnvelope(env, 'quick'), true);
    assert.deepEqual(page.state.worldNews, section || {});
    assert.deepEqual(wreckEcologyMarkers(page.state, HOME), section?.markers || []);
  }
});

async function bootNewGame(host, opts, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('New Game also drops the worker copy before another campaign can save it', async (t) => {
  const host = await createSimTestHost({ seed: 4242 });
  t.after(() => host.dispose());
  const { state } = host;
  const writer = host.registry.get('save');
  const env = JSON.parse(JSON.stringify(writer.serialize('quick')));
  env.data.worldNews = { legendDay: 5, claimLegs: { 'dock:body:3': true } };
  env.checksum = fnv1a(JSON.stringify(env.data));
  assert.equal(writer.loadEnvelope(env, 'quick'), true);
  assert.equal(state.worldNews.legendDay, 5);
  await bootNewGame(host, { seed: 47 }, 'load-drops-new-game');
  assert.deepEqual(state.worldNews, {});
  const next = writer.serialize('quick').data.worldNews;
  assert.equal(next.legendDay, null);
  assert.equal(next.claimLegs, null);
});

function checkRemoteLoss(t, lostSector) {
  const { registry, state, writer, bus } = flight(t, [world, automation, intervention]);
  const sites = registry.get('intervention');
  sites.newGame();
  const seed = state.interventionMeta.rngSeed;
  const env = JSON.parse(JSON.stringify(writer.serialize('quick')));
  const sectors = registry.get('world');
  if (lostSector === HOME) sectors.enterSector(AWAY);
  const arrivals = [];
  bus.on('intervention:available', rec => arrivals.push(rec));
  registry.get('automation')._loseAsset('drone', { id: 'drone-1' }, 450, lostSector);
  assert.equal(sites.pending()[0]?.sectorId, lostSector);
  assert.equal(writer.loadEnvelope(env, 'quick'), true);
  assert.equal(state.world.currentSectorId, HOME);
  if (lostSector !== HOME) sectors.enterSector(lostSector);
  assert.equal(state.world.currentSectorId, lostSector);
  sites.update(SIM_DT, state);
  assert.deepEqual(arrivals, []);
  assert.deepEqual(sites.pending(), []);
  assert.deepEqual(sites.active(), []);
  assert.equal(state.entityList.some(e => e.type === 'wreck' && e.data?.interventionId != null), false);
  assert.equal(state.interventionMeta.rngSeed, seed, 'discarding pending sites leaves the RNG stream alone');
}

test('a remote automation loss cannot spawn a recovery wreck on a later visit after load',
  t => checkRemoteLoss(t, AWAY));
test('a remote automation loss cannot spawn a recovery wreck during the load itself',
  t => checkRemoteLoss(t, HOME));
