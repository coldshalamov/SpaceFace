// PQ-160.01 — Auto-clip.
//
// Proves the measured done-when headlessly on the fixed seed 16001: the authoritative stunt
// detector's `bolas` receipt marks a clip window, the clip list holds it, and replaying that window
// from the recorded tape reproduces the live deterministic hashes tick-for-tick.
//
// The GIF/MP4 export path is deleted with the Clips screen; the director still marks and
// replays clip windows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import {
  attachClipDirectorToBus,
  createClipDirector,
} from '../src/core/simSnapshot.js';
import { createStuntDetector } from '../src/combat/stuntRecognition.js';
import { EVIDENCE_REVISION } from '../src/combat/stuntEvidence.js';
import { recordReplayRun, replayClipWindow } from '../src/testing/lab/differentialReplay.js';

const SEED = 16001;
const TICKS = 600;
const BOLAS_TICK = 215;

function replayScenario() {
  return {
    schema: 'spaceface.simScenario.v1',
    id: 'pq160.autoclip.baseline',
    version: 1,
    title: 'PQ-160.01 auto-clip replay baseline',
    description: 'Fixed seed flight tape used to prove the clip window replays hash-for-hash.',
    evidenceClass: 'focused-fixture',
    runtimeProfile: 'focused-lab',
    seed: SEED,
    ticks: TICKS,
    world: {
      fixtureProfile: 'empty-flight',
      sectorId: 'sector_helios_prime',
      mode: 'flight',
      physicsBackend: 'rapier-dynamic',
      flightBackend: 'v3',
      aiBackend: 'legacy',
      credits: 5000,
    },
    entities: [
      {
        alias: 'player',
        profile: 'ship.starter',
        role: 'player',
        team: 0,
        factionId: 'faction_free',
        isPlayer: true,
        pos: { x: 0, z: 0 },
        vel: { x: 0, z: 0 },
        heading: 1.5707963267948966,
        persistent: true,
      },
    ],
    frames: [
      { tick: 0, input: { moveX: 0, moveZ: 1, turnIntent: 0, boost: false } },
      { tick: 120, input: { moveX: 0.5, moveZ: 1, turnIntent: 0.5, boost: true } },
      { tick: 300, input: { moveX: -0.5, moveZ: 0.5, turnIntent: -0.5, boost: false } },
      { tick: 420, input: { moveX: 0.25, moveZ: 0.75, turnIntent: 0.25, boost: true } },
    ],
    metrics: [
      { name: 'invariant.finiteState', version: 1, threshold: { op: '==', value: 1 } },
      { name: 'invariant.noNegativeResources', version: 1, threshold: { op: '==', value: 1 } },
    ],
    assertions: [
      { kind: 'equivalence', equivalence: 'run-eq-repeat' },
    ],
    trace: { signals: ['playerX', 'playerZ', 'playerVelX', 'playerVelZ'], sampleEvery: 1 },
    observer: { enabled: false },
  };
}

/** Drive the authoritative StuntDetector to a bolas kill receipt, as the live bus would.
 * b64a8e028: recognition reads a physical evidence root. A scalar release plus a
 * momentum number no longer names a trick. */
function bolasKillTricks() {
  const detector = createStuntDetector({ playerId: 'player' });
  const root = {
    id: 'root:bolas', actorId: 'player', sourceId: 'weighted_cable', sourceLife: 'life:cable',
    tick: BOLAS_TICK - 40, kind: 'constraint', truncated: false,
    sourceType: 'ship', sourceHostile: true, sourceDeathTick: null, sourceName: 'Weighted cable',
    reference: { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 },
    playerMass: 18, playerLength: 12, sceneReferenceMass: 18,
    before: { x: 0, z: 100 }, after: { x: 80, z: 20 }, dv: { x: 80, z: -80 }, nodes: [],
    constraint: { id: 'rope', loadedTicks: 30, sweep: 90, attached: false, displacement: 40 },
    release: { id: 'release:1', tick: BOLAS_TICK - 15, reason: 'tether_cut', grade: 'clean' },
  };
  const tricks = detector.processEvent('combat:collisionConsequence', {
    tick: BOLAS_TICK,
    targetId: 'drone_beta',
    otherId: 'weighted_cable',
    targetName: 'Drone',
    targetHostile: true,
    damageApplied: true,
    targetKilled: true,
    hullDamage: 100,
    targetHullMax: 100,
    helmLossSeconds: 0,
    surface: 'craft',
    victimLife: { lifeId: 'life:drone', threatClass: 'fodder', dead: true },
    provenance: { actorId: 'player' },
    stuntEvidence: {
      revision: EVIDENCE_REVISION,
      root,
      previousRoot: null,
      path: {
        rootId: root.id, sourceId: 'weighted_cable', targetId: 'drone_beta',
        sourceLife: 'life:cable', targetLife: 'life:drone', tick: BOLAS_TICK,
        edges: 1, closingSpeed: 80, usefulDeltaV: 140, momentum: 800,
      },
      contact: {
        aId: 'weighted_cable', bId: 'drone_beta',
        aRef: { cruise: 100, mass: 16, hull: 100 },
        bRef: { cruise: 100, mass: 16, hull: 100 },
      },
    },
  });
  return tricks.filter((t) => t.trickId === 'bolas');
}

test('PQ-160.01 a bolas kill marks a clip window and the clip list contains it', () => {
  const director = createClipDirector();
  assert.equal(director.size, 0);

  const bolas = bolasKillTricks();
  assert.equal(bolas.length, 1, 'the authoritative detector must recognize the bolas kill');
  assert.equal(bolas[0].actorId, 'player');

  const clip = director.observeTrick({ ...bolas[0], seed: SEED });
  assert.ok(clip, 'the bolas moment must mark a clip window');
  assert.equal(clip.trickId, 'bolas');
  assert.equal(clip.momentTick, BOLAS_TICK);
  assert.equal(clip.startTick, BOLAS_TICK - director.preRollTicks);
  assert.equal(clip.endTick, BOLAS_TICK + director.postRollTicks);
  assert.ok(clip.endTick - clip.startTick > 0);
  assert.equal(director.size, 1);

  const summary = director.list();
  assert.equal(summary.length, 1);
  assert.equal(summary[0].id, clip.id);
  assert.equal(summary[0].label, 'Bolas');

  // Duplicate receipts for the same moment never mint a second clip.
  assert.equal(director.observeTrick({ ...bolas[0], seed: SEED }), null);
  assert.equal(director.size, 1);
});

test('PQ-160.01 kills mark clips and duplicate receipts never double-mint', () => {
  const director = createClipDirector();
  const attributed = director.observeKill({ tick: 401, id: 'raider_1', killerId: 'player', seed: SEED });
  assert.ok(attributed);
  assert.equal(attributed.kind, 'kill');
  assert.equal(attributed.targetId, 'raider_1');

  assert.equal(
    director.observeKill({ tick: 401, id: 'raider_1', killerId: 'player', seed: SEED }),
    null,
    'the same kill must not mint a second clip',
  );
  assert.equal(director.size, 1);
});

test('PQ-160.01 the live bus drives the detector through attachClipDirectorToBus', () => {
  const bus = createBus();
  const director = createClipDirector();
  const detach = attachClipDirectorToBus(bus, director);

  bus.emit('stunt:trickDetected', {
    trickId: 'bolas',
    name: 'Bolas',
    actorId: 'player',
    targetId: 'drone_beta',
    tick: BOLAS_TICK,
  });
  assert.equal(director.size, 1);
  assert.equal(director.latest().trickId, 'bolas');

  bus.emit('entity:killed', { tick: 250, id: 'traffic_hauler', team: 1 });
  assert.equal(director.size, 1, 'an unattributed room kill is not a player clip');

  bus.emit('entity:killed', { tick: 300, id: 'drone_beta', killerId: 'player' });
  assert.equal(director.size, 2);
  assert.equal(director.latest().kind, 'kill');

  detach();
  bus.emit('entity:killed', { tick: 500, id: 'raider_2', killerId: 'player' });
  assert.equal(director.size, 2, 'after detach the director stops observing');
});

test('PQ-160.01 replayed clip window matches live to the hash (seed 16001)', async () => {
  const recording = await recordReplayRun(replayScenario(), { seconds: 30 });
  assert.equal(recording.ok, true, `record failed: ${recording.error || recording.status}`);
  assert.equal(recording.seed, SEED);
  assert.equal(recording.ticks, TICKS);

  const director = createClipDirector();
  const bolas = bolasKillTricks();
  const clip = director.observeTrick({ ...bolas[0], seed: SEED });
  assert.ok(clip);

  const window = await replayClipWindow(recording, clip);
  assert.equal(window.schema, 'spaceface.labReplayClip.v1');
  assert.equal(window.clipId, clip.id);
  assert.equal(window.trickId, 'bolas');
  assert.equal(window.startTick, clip.startTick);
  assert.equal(window.endTick, clip.endTick);
  assert.equal(window.comparedTicks, clip.endTick - clip.startTick + 1);
  assert.equal(window.match, true, `first divergence: ${JSON.stringify(window.firstDivergence)}`);
  assert.equal(window.liveFinalHash, window.replayFinalHash);
  assert.equal(window.ok, true);
  assert.equal(window.exitClass, 0);
  console.log(
    `PQ-160.01 seed=${SEED} ticks=${TICKS} momentTick=${clip.momentTick}`
    + ` window=[${clip.startTick},${clip.endTick}] compared=${window.comparedTicks}`
    + ` hash=${window.liveFinalHash}`,
  );

  // The same clip replays to the same hash — the tape is deterministic.
  const again = await replayClipWindow(recording, clip);
  assert.equal(again.match, true);
  assert.equal(again.replayFinalHash, window.replayFinalHash);
});

test('PQ-160.01 boot binds the clip director install', () => {
  // The Clips/Replay screens are deleted; the director below still marks and replays clip
  // windows. Recording pixels is the presented-canvas recorder behind Settings > Capture >
  // Record flight clips (main installs it only while that is on; the capture-off hook test
  // pins the install path).
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /installLiveClipDirector/, 'boot must bind the clip director to the live bus');
});

test('PQ-160.01 live kill receipts without a tick still mark a clip', () => {
  const bus = createBus();
  const director = createClipDirector();
  attachClipDirectorToBus(bus, director, { seedOf: () => SEED, tickOf: () => 401 });
  bus.emit('entity:killed', { id: 'raider_1', killerId: 'player' });
  assert.equal(director.size, 1, 'a production entity:killed has no tick; tickOf must stamp one');
  assert.equal(director.latest().momentTick, 401);
  assert.equal(director.latest().seed, SEED);
  assert.equal(director.latest().kind, 'kill');
});


