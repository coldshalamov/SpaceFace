import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { createRenderTableReader } from '../src/core/renderTable.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';

// Load the real worker publishers without starting a clock or a physics world.
async function workerFixture(t) {
  const previous = globalThis.self;
  globalThis.self = { postMessage() {} };
  t.after(() => { if (previous === undefined) delete globalThis.self; else globalThis.self = previous; });
  const url = new URL('../src/core/wholeSimBrowserWorker.js?rtb2', import.meta.url);
  const hook = registerHooks({ load(moduleUrl, context, next) {
    const loaded = next(moduleUrl, context);
    if (moduleUrl !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
export function connect(table, eventRing, send) {
  // The publisher normally connects after lane creation. This fixture has no physics host.
  simulation = { host: { tableVitals: null, pendingEvents: [] } };
  localClock.enabled = true;
  localClock.stopped = false;
  localClock.lifecycleGeneration = 0;
  combatDrawTransport = true;
  appendCombatActorRows = createRepresentativeCombatActorWriter();
  const transport = configureLeanTransport({ renderTable: table, eventRing });
  posePort = { postMessage: send };
  return { leanTransport: transport, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA };
}
export function connectLane(init, send) {
  workerIncarnation = init.incarnation ?? null;
  workerAttemptId = init.attemptId ?? init.seq;
  return connect(init.renderTable, init.eventRing, send);
}
export function onLaneMessage(m) {
  if (m.kind === 'renderTableExpansionReady') acceptRenderTableExpansion(m);
  if (m.kind === 'renderTableExpansionFailed') failRenderTableExpansion(m);
  if (m.kind === 'renderTableExpansionActivated') activateRenderTableExpansion(m);
}
export function publish(state, journal, restore) {
  const sequence = publishCombatDraw(state, {
    gameplay: restore ? 0 : state.tick, physics: restore ? 0 : state.tick, resolvedInputSequence: state.tick,
  }, null, journal, restore);
  if (!restore) onSimStep(state, journal);
  return { sequence, ...renderTableWriter.getStats() };
}
` };
  } });
  try { return await import(url.href); } finally { hook.deregister(); }
}

test('one worker publication replaces actor, pose and rope on id reuse', async t => {
  const worker = await workerFixture(t);
  const posts = [];
  let receive;
  const view = { entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {} };
  const lane = createSimLaneRuntime({ state: view, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post: m => posts.push(m), onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  const table = posts[0].renderTable;
  const ready = worker.connect(table, posts[0].eventRing, msg => receive(msg));
  receive({ kind: 'ready', seq: posts[0].seq, ...ready });
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free',
      appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true, vel: { x: 3, z: 0 },
  };
  const target = { ...makeSwarmStockVisualSpec('wasp_swarmer'), id: 2, occupantGeneration: 42,
    alive: true, pos: { x: 17, z: -2 }, vel: { x: -4, z: 1 } };
  const link = { id: 'att_000123', state: 'active', ownerId: 1, ownerGeneration: 41, targetId: 2, targetGeneration: 42,
    sourceAnchorLocal: { x: 0, z: 0 }, targetAnchorLocal: { x: 0, z: 0 } };
  const state = { playerId: 1, tick: 3, simTime: 3 / 60, entities: new Map([[1, player], [2, target]]),
    player: { tether: { active: true, targetId: 2, attachmentId: link.id } },
    combat: { attachments: { byId: { [link.id]: link } } } };
  let lookups = 0;
  const journal = { activePoseEntities: () => state.entities.values(), getActiveGeneration() { lookups++; return 1; } };
  const publish = (draw = true) => {
    const stats = worker.publish(state, journal);
    if (draw) lane.runner.prepareWithoutAdvance();
    assert.equal(stats.sequence, stats.writes);
    assert.equal(lookups, 2 * stats.writes, 'the render roster is walked once per commit');
    return stats;
  };
  assert.equal(publish().writes, 1);
  const first = view.render.combatActors.entities.get(2);
  assert.equal(first.occupantGeneration, 42);
  assert.equal(first.latestPos.x, 17);
  assert.equal(view.render.combatLine.tether.targetGeneration, 42);
  assert.equal(view.render.combatActors.entities.get(1).isPlayer, true);

  const replacement = { ...target, occupantGeneration: 43, pos: { x: -200, z: 0 }, hull: 3,
    data: { ...target.data, boss: { kind: 'commander' } } };
  state.entities.set(2, replacement);
  state.tick++;
  state.simTime = state.tick / 60;
  assert.equal(publish().writes, 2);
  const next = view.render.combatActors.entities.get(2);
  assert.notEqual(next, first);
  assert.equal(next.occupantGeneration, 43);
  assert.equal(next.prevPos.x, -200);
  assert.equal(next.hull, 3);
  assert.equal(next.data.boss.kind, 'commander');
  assert.equal(view.render.combatLine.tether, null);
  assert.equal(view.render.combatActors.removedAt(2, 42).generation, 42);

  // The display misses one frame. The table must still feed the actor its
  // adjacent pose, even though nobody drew that publication.
  for (const x of [-198, -195]) {
    state.tick++;
    state.simTime = state.tick / 60;
    replacement.pos.x = x;
    publish(x === -195);
  }
  assert.equal(next.canInterpolate, true);
  assert.equal(next.prevPos.x, -198);
  assert.equal(next.latestPos.x, -195);

  const receipt = { tick: state.tick, playerId: 1, playerGeneration: 41 };
  journal.needsRebuild = () => true;
  journal.activePoseEntities = () => [target];
  const held = worker.publish(state, journal, receipt);
  assert.equal(held.writes, 5);
  const reader = createRenderTableReader(table);
  const snap = reader.read().snapshot;
  assert.ok(reader.matchesRestore(snap, receipt));
  assert.equal(snap.combat.gameplayCommit, 0);
  assert.equal(snap.combat.sequence, held.sequence);
  assert.equal(snap.combat.rows, snap.rows, 'no parallel actor transform table');
});

test('combat render-table expansion activates and adopts the candidate pair immediately', async t => {
  const worker = await workerFixture(t);
  const posts = [];
  let receive;
  const view = { entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {} };
  const lane = createSimLaneRuntime({ state: view, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({
      simInitParts: buildSimInitParts({ renderTableCapacity: 4 }),
      post: m => { posts.push(m); worker.onLaneMessage(m); },
      onMessage(h) { receive = h; }, terminate() {},
    }),
  });
  t.after(() => lane.close());
  const ready = worker.connectLane(posts[0], msg => receive(msg));
  receive({ kind: 'ready', seq: posts[0].seq, ...ready });
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free',
      appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 1, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 },
  };
  const mkHostile = (id, x) => ({
    ...makeSwarmStockVisualSpec('wasp_swarmer'),
    id, occupantGeneration: 1, alive: true, pos: { x, y: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 },
  });
  const simState = { playerId: 1, tick: 0, simTime: 0,
    entities: new Map([[1, player], [2, mkHostile(2, 10)]]), player: {}, combat: {} };
  const journal = { activePoseEntities: () => simState.entities.values(), getActiveGeneration: () => 1 };
  const step = (draw = true) => {
    simState.tick++; simState.simTime = simState.tick / 60;
    for (const e of simState.entities.values()) e.pos.x += 1;
    worker.publish(simState, journal);
    if (draw) lane.runner.prepareWithoutAdvance();
  };
  step(true);
  step(true);
  for (let id = 3; id <= 6; id++) simState.entities.set(id, mkHostile(id, id * 10));
  step(true);  // tick 3: overflow -> Request -> Ready -> candidate allocated
  step(false); // tick 4: first candidate combat slot -> Candidate ack
  step(true);  // tick 5: second adjacent slot -> activation frame

  const diag = lane.getDiagnostics();
  assert.equal(diag.lean.renderTableExpansion.activations, 1);
  assert.equal(posts.filter(m => m.kind === 'renderTableExpansionActivated').length, 1);
  assert.equal(diag.poseTable.tick, 5);
  assert.equal(diag.combatDrawPackets?.tick, 5);
  assert.equal(view.render.combatActors.entities.size, 6);
  assert.equal(view.render.combatActors.entities.get(6).canInterpolate, true);
});
