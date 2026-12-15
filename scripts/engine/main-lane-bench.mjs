// Headless main-lane bench (fh2-perf-main-lane-bench, perf stage 1).
//
// Sizes the main-thread slice that publication and apply own, with no GL and no game boot:
// the real worker step runs through leanWorkerHarness, the real simLaneMain consumes its
// replies, and per frame the real presentationPublisher + active display sample consume the
// lane's completed-tick journal range exactly as presentationRunner/renderer do in flight
// (publisher.consume(frame, { atomic: true }) is renderer's LIVE_POSE_PUBLICATION).
// Poses and the display fence read the production shared RTB2 render table
// (buildSimInitParts -> createRenderTableReader); no separate picture port is involved.
//
//   node --expose-gc scripts/engine/main-lane-bench.mjs --scene=swarm6 [--steps=600] [--warm=240] [--out=<file>]
//
// Per measured frame it prints mean/p50/p95 ms for:
//   workerStep     createSimHost tick (sim step + reply pack) — context, not main-lane cost
//   workerPublish  leanH.publish (durable build + ring record writes, worker side)
//   mainApply      lane delivery + prepareWithoutAdvance drain (reply fold, reconcile,
//                  event replay inside simLaneMain/leanTransport)
//   publisher      consumeLatestCompletedTick + presentationPublisher.consume
//   poseFeed       presentationWorld.applySharedPoseTable (accepted RTB2 snapshot rows)
//   fence          bind the accepted display pair and select its time
//   mainLaneTotal  mainApply + publisher + poseFeed + fence
// plus bytes allocated per frame (60-tick heap windows after a forced GC; needs
// --expose-gc, otherwise the raw heap delta over the measured span).
// The last line is `MAIN_LANE_BENCH_JSON <json>`; the same object goes to --out.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
if (argv.help === true) {
  console.log('Usage: node --expose-gc scripts/engine/main-lane-bench.mjs [--scene=swarm6] [--steps=600] [--warm=240] [--out=<file>]');
  process.exit(0);
}
const SCENE = String(argv.scene || 'swarm6');
const match = SCENE.match(/^swarm(\d+)$/);
if (!match) throw new Error(`main-lane bench scene must be swarm<N>, got ${SCENE}`);
const ROUND = Number(match[1]);
const STEPS = Number(argv.steps || 600);
const WARM = Number(argv.warm || 240);
if (!(STEPS > 0) || !(WARM >= 0)) throw new Error('--steps must be > 0 and --warm >= 0');
const OUT = typeof argv.out === 'string' ? resolve(ROOT, argv.out)
  : join(ROOT, '.devshots/main-lane-bench', `${SCENE}.json`);
const now = () => performance.now();
const r3 = (v) => Math.round(v * 1000) / 1000;
const stats = (arr) => {
  if (!arr.length) return { mean: null, p50: null, p95: null, n: 0 };
  const sorted = arr.slice().sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
  return { mean: r3(arr.reduce((a, b) => a + b, 0) / arr.length), p50: r3(pick(0.5)), p95: r3(pick(0.95)), n: arr.length };
};

const { createSimHost } = await import('../lib/simWorkerHost.mjs');
const { createGameState } = await import('../../src/core/gameState.js');
const { createBus } = await import('../../src/core/eventBus.js');
const { createSimLaneRuntime } = await import('../../src/core/simLaneMain.js');
const { laneRpc, laneSetMode, laneBusEmit, laneDomEvent } = await import('../../src/core/simLaneCommands.js');
const { createLeanWorkerHarness } = await import('../test-kit/leanWorkerHarness.mjs');
const { createPresentationWorld } = await import('../../src/render/presentationWorld.js');
const { createPresentationPublisher } = await import('../../src/render/presentationPublisher.js');
const { createDisplaySample } = await import('../../src/render/snapshotFence.js');
const { buildSimInitParts } = await import('../../src/runtime/simWorkerChannel.js');
const { createRenderTableReader } = await import('../../src/core/renderTable.js');
const { SWARM_RULESET } = await import('../../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } =
  await import('../../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await import('../../src/data/swarmLadder.js');

const scenarioContract = JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
const seed = swarmArcadeSeedFor(CRUCIBLE_ARENA_ID) || 73311;
const optsBus = createBus();
let swarmOpts = null;
optsBus.on('game:new', (payload) => { swarmOpts = structuredClone(payload); });
{
  const start = swarmStartAtRound(String(ROUND));
  const setup = crucibleSetupFor({
    starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed, startWave: start.startWave,
  });
  if (!setup?.ok || !requestCrucibleRun(optsBus, setup, SWARM_RULESET) || !swarmOpts) {
    throw new Error('swarm setup refused');
  }
}

// Production init parts: the shared RTB2 render table + event ring. The lane
// adopts these exact parts and posts the init payload built by
// buildSimInitPayload; the bench reads the same render table descriptor through
// its own accepted reader. No separate picture/liveness port is minted.
const initParts = buildSimInitParts();
if (!initParts.renderTableDescriptor) {
  throw new Error('main-lane bench requires a shared RTB2 render table (SharedArrayBuffer unavailable)');
}

// --- real worker host behind the lean harness, consumed by the real lane (the
// sim-worker-presentation-vitals / d210 fixture shape, with delivery queued so
// publish time and main-apply time stay separately timed).
const stepHook = { fn: null };
const worker = createSimHost({ onStep: (state, journal, stepPhase) => stepHook.fn?.(state, journal, stepPhase) });
const bus = createBus();
const mainState = createGameState(seed);
let leanH = null;
let lane = null;
let deliver = null;
let initPosted = null;
const queuedMessages = [];
let pendingWorkerOps = 0;
const opWaiters = [];
const publishMsSamples = [];
let lastWorkerStepMs = null;

function noteOpDone() {
  pendingWorkerOps--;
  if (pendingWorkerOps <= 0) {
    pendingWorkerOps = 0;
    for (const resolveOp of opWaiters.splice(0)) resolveOp();
  }
}
function waitWorkerIdle() {
  return pendingWorkerOps > 0
    ? new Promise((resolveOp) => opWaiters.push(resolveOp))
    : Promise.resolve();
}
function deliverQueued() {
  for (const message of queuedMessages.splice(0)) deliver?.(message);
}

const channelFactory = () => ({
  simInitParts: initParts,
  onMessage(fn) { deliver = fn; },
  terminate() { worker.shutdown(); },
  post(message) {
    if (message.kind === 'shutdown' || message.kind === 'laneHeartbeat') return;
    const msg = structuredClone(message);
    const isInit = msg.kind === 'init';
    if (isInit) {
      initPosted = msg;
      leanH = createLeanWorkerHarness({ init: msg, host: worker.host });
      stepHook.fn = leanH.onStep;
    }
    const postedAt = now();
    pendingWorkerOps++;
    const operation = isInit
      ? worker.init({ ...msg, scenarioContract })
      : worker.tick({ ...msg, kind: 'tick' });
    Promise.resolve(operation).then((reply) => {
      try {
        if (isInit) {
          deliver?.({ kind: 'ready', seq: msg.seq, ...structuredClone(reply), leanTransport: leanH.ready });
          return;
        }
        lastWorkerStepMs = now() - postedAt;
        reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0;
        const p0 = now();
        leanH.publish(reply, { deliver: (m) => queuedMessages.push(m) });
        publishMsSamples.push(now() - p0);
      } finally {
        noteOpDone();
      }
    }, (error) => {
      noteOpDone();
      deliver?.({ kind: 'error', seq: msg.seq, message: String(error?.message || error) });
    });
  },
});

lane = createSimLaneRuntime({
  state: mainState, registry: {}, bus,
  flags: { lane: 'worker', warnings: [], sab: false }, channelFactory,
});
if (!lane) throw new Error('sim lane runtime refused (worker lane required)');
await lane.readyPromise;
if (!initPosted?.renderTable) {
  throw new Error('main-lane bench init did not carry the shared render table');
}
if (leanH?.ready?.renderRoster !== true) {
  throw new Error('lean worker harness did not bind the shared render roster');
}

// Presentation consumers, wired as renderer/presentationRunner wire them.
const world = createPresentationWorld();
const publisher = createPresentationPublisher(world, mainState, { journal: lane.journal });
const fence = createDisplaySample();
const tableReader = createRenderTableReader(initParts.renderTableDescriptor);
let fenceEpoch = 0;
let pendingJournalStart = 0;
let pendingJournalEnd = 0;
let hasPendingJournal = false;
let pendingFullRebuild = false;
let pendingRebuildGeneration = 0;
let ackedJournalSequence = 0;
let lastPoseRetireWrites = -1;
const completedRec = {};
const truthScratch = {};
const presentDebug = { frames: 0, completedFrames: 0, appliedTotal: 0, poseFeedActiveFrames: 0, lastCompleted: 0, lastRange: null, lastPublication: null };

function presentFrame() {
  // Mirrors presentationRunner: consume the lane's completed ticks, merge their
  // journal range, consume it in the publisher, ack what was applied.
  const p0 = now();
  const completed = lane.runner.consumeLatestCompletedTick(completedRec);
  if (completed > 0 && Number.isSafeInteger(completedRec.journalStart)) {
    if (completedRec.fullRebuild === true) {
      hasPendingJournal = false;
      pendingFullRebuild = false;
      pendingJournalStart = ackedJournalSequence;
      pendingJournalEnd = ackedJournalSequence;
    }
    if (!hasPendingJournal) {
      pendingJournalStart = completedRec.journalStart;
      pendingJournalEnd = completedRec.journalEnd;
      hasPendingJournal = true;
    } else {
      pendingJournalStart = Math.min(pendingJournalStart, completedRec.journalStart);
      pendingJournalEnd = Math.max(pendingJournalEnd, completedRec.journalEnd);
    }
    if (completedRec.fullRebuild === true) pendingFullRebuild = true;
    pendingRebuildGeneration = Math.max(pendingRebuildGeneration, completedRec.rebuildGeneration || 0);
  }
  const frame = {
    journal: lane.journal,
    journalStart: hasPendingJournal ? pendingJournalStart : ackedJournalSequence,
    journalEnd: hasPendingJournal ? pendingJournalEnd : ackedJournalSequence,
    journalValid: lane.journal.needsRebuild?.() !== true,
    journalFullRebuild: pendingFullRebuild,
    journalRebuildGeneration: pendingRebuildGeneration,
    completedTickCount: completed,
    lifecycleGeneration: Number.isSafeInteger(completedRec.lifecycleGeneration)
      ? completedRec.lifecycleGeneration : 0,
  };
  const dbgCompleted = completed;
  const dbgRange = [frame.journalStart, frame.journalEnd, frame.journalValid, frame.journalFullRebuild];
  const publication = publisher.consume(frame, { atomic: true });
  const publisherMs = now() - p0;
  presentDebug.frames++;
  if (dbgCompleted > 0) presentDebug.completedFrames++;
  presentDebug.lastCompleted = dbgCompleted;
  presentDebug.lastRange = dbgRange;
  presentDebug.appliedTotal += publication?.applied || 0;
  presentDebug.lastPublication = publication ? {
    applied: publication.applied, rebuilt: publication.rebuilt, valid: publication.valid,
    error: publication.error, remapped: publication.remapped,
  } : null;
  if (publication?.remapped === true) fenceEpoch++;
  if (hasPendingJournal && frame.journalValid) {
    const appliedSeq = publisher.getLastAppliedSequence?.() ?? pendingJournalEnd;
    const ackEnd = Math.max(pendingJournalStart, Math.min(pendingJournalEnd, appliedSeq));
    lane.journal.discardThrough?.(ackEnd);
    ackedJournalSequence = ackEnd;
    if (ackEnd >= pendingJournalEnd) {
      hasPendingJournal = false;
      pendingFullRebuild = false;
      pendingJournalStart = ackEnd;
      pendingJournalEnd = ackEnd;
    } else {
      pendingJournalStart = ackEnd;
    }
  }
  let poseMs = 0;
  let poseApplied = 0;
  const snapshot = tableReader.read(now()).snapshot;
  const poseFeedActive = snapshot.valid === true;
  const simTime = poseFeedActive && Number.isFinite(snapshot.simTime)
    ? snapshot.simTime : Number(mainState.simTime) || 0;
  if (poseFeedActive) {
    presentDebug.poseFeedActiveFrames++;
    const q0 = now();
    const retire = snapshot.writes !== lastPoseRetireWrites;
    poseApplied = world.applySharedPoseTable(snapshot, retire, tableReader) || 0;
    if (retire) lastPoseRetireWrites = snapshot.writes;
    poseMs = now() - q0;
  }
  const feed = { active: poseFeedActive, snapshot, tableReader, displayTimeS: simTime };
  const f0 = now();
  const packed = fence.publish(world, simTime, fenceEpoch, feed);
  fence.sample(feed.displayTimeS);
  const fenceMs = now() - f0;
  return { publisherMs, poseMs, fenceMs, poseApplied, packed, publication };
}

async function drainLane() {
  // prepareWithoutAdvance is the lane's frame pump (the drain pumpLane loops).
  // Drained = a full pump pass wrote no new journal records, the worker is
  // idle and nothing is queued for delivery. (getDiagnostics would answer
  // directly but builds a large object graph per call — inside the timed
  // apply it would measure itself, so the journal watermark is the probe.)
  const a0 = now();
  let seqPrev = lane.journal.getWriteSequence?.() ?? -1;
  for (let i = 0; i < 64; i++) {
    lane.runner.prepareWithoutAdvance();
    deliverQueued();
    if (pendingWorkerOps > 0) await waitWorkerIdle();
    deliverQueued();
    const seqNow = lane.journal.getWriteSequence?.() ?? -1;
    if (seqNow === seqPrev && pendingWorkerOps === 0 && queuedMessages.length === 0) break;
    seqPrev = seqNow;
    if (i === 63) throw new Error('main lane did not drain within 64 pumps');
  }
  return now() - a0;
}

async function stepFrame() {
  lane.runner.stepOnce();
  await waitWorkerIdle();
  return drainLane();
}

async function pumpUntil(promise) {
  // Boot rpcs resolve only when the lane applies their ack, and delivery is
  // queued here to keep publish/apply timing separate — so boot phases pump
  // until the promise settles instead of awaiting it bare.
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  while (!settled) {
    deliverQueued();
    await drainLane();
    if (!settled) await new Promise((ok) => setImmediate(ok));
  }
  return promise;
}

const rows = { workerStep: [], mainApply: [], publisher: [], poseFeed: [], fence: [], mainLaneTotal: [] };
const truthRows = { workerWorkMs: [], workerStepsMs: [], workerPackMs: [], applyMs: [],
  applyFoldMs: [], applyReconcileMs: [], applyEventsMs: [] };
const postStep = (ms) => { if (lastWorkerStepMs != null) rows.workerStep.push(lastWorkerStepMs); lastWorkerStepMs = null; return ms; };

try {
  laneSetMode(mainState, bus, 'loading');
  const ack = await pumpUntil(laneRpc('newGameBoot', { opts: swarmOpts }));
  if (ack?.ok !== true) throw new Error(`newGameBoot refused: ${JSON.stringify(ack).slice(0, 300)}`);
  deliverQueued();
  await stepFrame();
  laneBusEmit('run:draftPickRequested', { offerId: null });
  laneSetMode(mainState, bus, 'flight');
  await stepFrame();
  // Let the physics authority finish starting, then step until the run is active.
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await stepFrame(); presentFrame(); }
  for (let i = 0; i < 960 && mainState.run?.phase !== 'active'; i++) {
    await stepFrame();
    presentFrame();
  }
  if (mainState.run?.phase !== 'active') throw new Error(`swarm run never activated (phase=${mainState.run?.phase})`);

  // Deterministic hand on the live input owner: thrust + fire held for the fight.
  laneDomEvent({ type: 'keydown', code: 'KeyW', key: 'w', repeat: false });
  laneDomEvent({ type: 'mousedown', button: 0, clientX: 640, clientY: 400 });

  const hasGc = typeof globalThis.gc === 'function';
  const byteWindows = [];
  let heapWindowStart = 0;
  let measuredPublisherApplies = 0;
  const total = WARM + STEPS;
  for (let i = 0; i < total; i++) {
    const measured = i >= WARM;
    if (measured && i === WARM) {
      publishMsSamples.length = 0;
      if (hasGc) { globalThis.gc(); heapWindowStart = process.memoryUsage().heapUsed; }
    }
    const player = worker.host.state.entities.get(worker.host.state.playerId);
    keepAlive(player); // keep the fight alive for the measured span (bench-sim-fight's hand)
    const applyMs = await stepFrame();
    postStep(applyMs);
    const present = presentFrame();
    if (measured) {
      rows.mainApply.push(applyMs);
      rows.publisher.push(present.publisherMs);
      rows.poseFeed.push(present.poseMs);
      rows.fence.push(present.fenceMs);
      rows.mainLaneTotal.push(applyMs + present.publisherMs + present.poseMs + present.fenceMs);
      if ((present.publication?.applied || 0) > 0 || present.publication?.rebuilt) measuredPublisherApplies++;
      lane.runner.getFrameTruthSample?.(truthScratch);
      for (const key of Object.keys(truthRows)) {
        if (Number.isFinite(truthScratch[key])) truthRows[key].push(truthScratch[key]);
      }
      if (hasGc && (i - WARM) % 60 === 59) {
        globalThis.gc();
        const delta = process.memoryUsage().heapUsed - heapWindowStart;
        if (delta > 0) byteWindows.push(delta / 60);
        heapWindowStart = process.memoryUsage().heapUsed;
      }
    }
  }
  // Steady flight journals structural records only (poses ride the accepted
  // RTB2 snapshot feed), so a measured span can legitimately apply zero
  // records on quiet frames; the bar is that the publisher applied the run's
  // records at all and the render table actually produced an accepted snapshot.
  if (publisher.getDiagnostics().appliedRecords === 0 && world.getDiagnostics?.().active === 0) {
    throw new Error('publisher never applied a journal record: '
      + JSON.stringify({ presentDebug, publisher: publisher.getDiagnostics(),
        journalSeq: lane.journal.getWriteSequence?.(), world: world.getDiagnostics?.() }));
  }
  if (presentDebug.poseFeedActiveFrames === 0) {
    throw new Error('render table reader never produced an accepted RTB2 snapshot');
  }

  const gcNote = hasGc ? 'forced-gc 60-tick windows' : 'no --expose-gc: heap delta over measured span';
  const bytesPerFrame = hasGc && byteWindows.length
    ? Math.round(byteWindows.reduce((a, b) => a + b, 0) / byteWindows.length)
    : null;
  const result = {
    schema: 'spaceface.main-lane-bench.v1',
    scene: SCENE,
    seed,
    steps: STEPS,
    warm: WARM,
    gc: gcNote,
    bytesAllocatedPerFrame: bytesPerFrame,
    byteWindows: byteWindows.length,
    workerPublish: stats(publishMsSamples),
    workerStep: stats(rows.workerStep),
    mainApply: stats(rows.mainApply),
    publisher: stats(rows.publisher),
    poseFeed: stats(rows.poseFeed),
    fence: stats(rows.fence),
    mainLaneTotal: stats(rows.mainLaneTotal),
    laneTruth: Object.fromEntries(Object.entries(truthRows).map(([k, v]) => [k, stats(v)])),
    presentation: presentDebug,
    poseFeedNote: 'RTB2 accepted snapshot feed (shared renderTableDescriptor, no separate picture port): poseFeed applies the newest accepted render-table snapshot via presentationWorld.applySharedPoseTable; fence binds that snapshot with the shared reader at snapshot.simTime',
    poseTable: (() => { const p = lane.getDiagnostics?.().poseTable; return p ? {
      active: p.active, frames: p.frames, rows: p.rows, facadeRows: p.facadeRows,
      transferArrivals: p.transferArrivals, workerUnacked: p.workerUnacked,
    } : null; })(),
    publisherDiagnostics: publisher.getDiagnostics(),
    worldActive: world.getDiagnostics?.().active ?? null,
    fencePacked: fence.newestSnapshot()?.pair?.slotB?.count ?? null,
    mainEntities: mainState.entities?.size ?? null,
    head: process.env.SPACEFACE_BENCH_HEAD || null,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
  console.log(`main-lane bench ${SCENE} seed=${seed} steps=${STEPS} warm=${WARM} gc=${gcNote}`);
  console.log(`  workerPublish  mean ${result.workerPublish.mean} ms  p95 ${result.workerPublish.p95}`);
  console.log(`  workerStep     mean ${result.workerStep.mean} ms  p95 ${result.workerStep.p95}  (context)`);
  console.log(`  mainApply      mean ${result.mainApply.mean} ms  p50 ${result.mainApply.p50}  p95 ${result.mainApply.p95}`);
  console.log(`  publisher      mean ${result.publisher.mean} ms  p50 ${result.publisher.p50}  p95 ${result.publisher.p95}`);
  console.log(`  poseFeed       mean ${result.poseFeed.mean} ms  p95 ${result.poseFeed.p95}`);
  console.log(`  fence          mean ${result.fence.mean} ms  p95 ${result.fence.p95}`);
  console.log(`  mainLaneTotal  mean ${result.mainLaneTotal.mean} ms  p50 ${result.mainLaneTotal.p50}  p95 ${result.mainLaneTotal.p95}`);
  console.log(`  bytes/frame    ${bytesPerFrame ?? 'n/a (run with --expose-gc)'}  entities(main/world/fence) ${result.mainEntities}/${result.worldActive}/${result.fencePacked}`);
  console.log(`MAIN_LANE_BENCH_JSON ${JSON.stringify(result)}`);
} finally {
  try { lane.close(); } catch (_) { /* teardown */ }
  try { worker.shutdown(); } catch (_) { /* teardown */ }
}

function keepAlive(player) {
  if (!player) return false;
  if (Number.isFinite(player.hullMax) && player.hull < player.hullMax) player.hull = player.hullMax;
  if (Number.isFinite(player.shieldMax) && player.shield < player.shieldMax * 0.5) player.shield = player.shieldMax;
  return true;
}
