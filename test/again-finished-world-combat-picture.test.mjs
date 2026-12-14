// Swarm Again launches the next run while the worker still holds the finished arena. The worker
// adopts the new admission on its next commit, so that commit portrays the finished world under the
// new run's admission: ids 1 and 340.. at their finished lives. The loading clock then holds every
// newer commit, and the opening waited on those rows until the stall watch failed it. This drives the
// real worker publisher (wholeSimBrowserWorker.js), the real main lane (simLaneMain.js) and the
// renderer's real readiness resolver (openingAuthoredRoot) through three Again launches; only the
// mirrored structural cast (what the newGameBoot reply applies) and the renderer's root owner are
// stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { openingAuthoredRoot } from '../src/render/renderer.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';

// Load the real worker publishers without starting a clock or a physics world.
async function workerFixture(t) {
  const previous = globalThis.self;
  globalThis.self = { postMessage() {} };
  t.after(() => { if (previous === undefined) delete globalThis.self; else globalThis.self = previous; });
  const url = new URL('../src/core/wholeSimBrowserWorker.js?again-finished-world', import.meta.url);
  const hook = registerHooks({ load(moduleUrl, context, next) {
    const loaded = next(moduleUrl, context);
    if (moduleUrl !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
export function connect(table, send) {
  localClock.enabled = true;
  localClock.stopped = false;
  localClock.lifecycleGeneration = 0;
  combatDrawTransport = 'shared';
  appendCombatActorRows = createRepresentativeCombatActorWriter();
  const transport = configureLeanTransport({ renderTable: table, eventRing: { spillOnly: true } });
  posePort = { postMessage: send };
  return { leanTransport: transport, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA };
}
export function publish(state, journal) {
  publishCombatDraw(state, { gameplay: state.tick, physics: state.tick, resolvedInputSequence: state.tick }, null, journal);
  onSimStep(state, journal);
}
// The clock control and command handlers both carry main's admission through this.
export const admit = acceptDrawAdmission;
` };
  } });
  try { return await import(url.href); } finally { hook.deregister(); }
}

// One Swarm arena as the worker holds it: the pilot at id 1 and three wasps at 340..342.
function arena(firstLife) {
  const player = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free',
      appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: firstLife, alive: true, vel: { x: 0, z: 0 },
  };
  const wasps = [340, 341, 342].map((id, i) => ({ ...makeSwarmStockVisualSpec('wasp_swarmer'), id,
    occupantGeneration: firstLife + 1 + i, alive: true, pos: { x: 40 + 10 * i, z: -20 }, vel: { x: 0, z: 0 } }));
  const entities = new Map([player, ...wasps].map(e => [e.id, e]));
  const state = { playerId: 1, tick: 1, simTime: 1 / 60, entities, player: {}, combat: { attachments: { byId: {} } },
    world: { currentSectorId: 'swarm_foundry', enterSerial: firstLife } };
  const journal = { activePoseEntities: () => entities.values(), getActiveGeneration: () => 1 };
  return { state, journal, cast: [player, ...wasps] };
}

test('Again judges each new cast as a first launch does, not by the finished arena\'s combat rows', async t => {
  const worker = await workerFixture(t);
  const posts = [];
  let receive;
  const view = { entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, run: { kind: 'survival' },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {} };
  const lane = createSimLaneRuntime({ state: view, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post: m => posts.push(m), onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, ...worker.connect(posts[0].renderTable, msg => receive(msg)) });
  const draw = () => lane.runner.prepareWithoutAdvance();
  const actors = () => view.render.combatActors;

  // The renderer's root owner: it records what the live ledger asks of it.
  const ensured = [];
  const retired = [];
  const owner = { state: view, _meshes: new Map(), _presentationWorld: null,
    _ensureRepresentativeActor(actor) { ensured.push(actor); },
    _retireRepresentativeActor(actor) { retired.push(actor); },
    _handBackRepresentativeActor(actor) { retired.push(actor); } };
  // What the newGameBoot reply leaves on main: the new run's structural cast, each with its own root.
  const mirror = (world) => {
    view.entities.clear();
    for (const entity of world.cast) {
      view.entities.set(entity.id, { id: entity.id, type: 'ship', alive: true, isPlayer: entity.isPlayer === true,
        occupantGeneration: entity.occupantGeneration, data: entity.data, mesh: { userData: { authoredAssetState: 'authored' } } });
    }
    return [...view.entities.values()];
  };

  let finished = arena(1);
  mirror(finished);
  worker.publish(finished.state, finished.journal);
  draw();
  assert.equal(actors().active, true, 'the first run draws from its combat picture');
  syncRepresentativeCombatActors(view, owner);

  for (const [cycle, firstLife] of [[1, 403], [2, 805], [3, 1207]]) {
    // Again: Launch takes a new admission; main retires the run's picture at once.
    view.render.admissionRunGeneration = cycle;
    draw();
    assert.equal(actors().active, false);
    // The worker adopts the admission on its next commit, still of the finished arena.
    worker.admit({ admissionGeneration: cycle });
    finished.state.tick++;
    worker.publish(finished.state, finished.journal);
    // Cycle 1 accepts that commit before the new world lands; the later cycles still hold it unread.
    if (cycle === 1) {
      draw();
      assert.equal(actors().active, true, 'the finished arena\'s commit passes as the new run\'s picture');
      assert.equal(actors().entities.get(1).occupantGeneration, 1);
      syncRepresentativeCombatActors(view, owner);
    }
    const next = arena(firstLife);
    const cast = mirror(next);
    if (cycle === 1) {
      for (const entity of cast) {
        assert.equal(openingAuthoredRoot(owner, entity), null,
          `without the handover ${entity.id} reads 'missing': the stall the release smoke hit`);
      }
    }

    // Launch boundary (main.js, after requireLaunchPublication).
    retired.length = 0;
    assert.equal(lane.runner.retireFinishedWorldCombatPicture(), true, `cycle ${cycle} retires the finished arena`);
    draw();
    assert.equal(actors().active, false, `cycle ${cycle}: no combat picture while the new cast loads`);
    syncRepresentativeCombatActors(view, owner);
    if (cycle === 1) {
      assert.deepEqual(retired.map(a => [a.id, a.occupantGeneration]), [[1, 1], [340, 2], [341, 3], [342, 4]],
        'the live ledger retires every finished-life root, so the new occupants build their own');
    }
    for (const entity of cast) {
      assert.equal(openingAuthoredRoot(owner, entity), entity.mesh,
        `cycle ${cycle}: ${entity.id} resolves its own structural root`);
    }

    // The finished arena commits once more before the worker builds the new world: still refused.
    finished.state.tick++;
    worker.publish(finished.state, finished.journal);
    draw();
    assert.equal(actors().active, false);

    // The new world's first commit lands above what was retired, and the fight draws again.
    worker.publish(next.state, next.journal);
    draw();
    assert.equal(actors().active, true, `cycle ${cycle}: the new run's first commit is accepted`);
    assert.equal(actors().entities.get(1).occupantGeneration, firstLife);
    assert.equal(actors().entities.get(340).occupantGeneration, firstLife + 1);
    assert.equal(lane.runner.retireFinishedWorldCombatPicture(), false, 'a picture of the current world is kept');
    assert.equal(actors().active, true);
    syncRepresentativeCombatActors(view, owner);
    finished = next;
  }
});
