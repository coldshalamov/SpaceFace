import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { Worker } from 'node:worker_threads';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { laneBusEmit, laneDomEvent, laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { createPicturePacketIngress } from '../src/render/worker/picturePacketIngress.js';
import { createCommittedCombatFrameReceiver, createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { isAdventurePlayerRecipeKey } from '../src/runtime/adventurePlayerPictureRecipe.js';
import { SWARM_RULESET, SWARM_WAVE_MAX } from '../src/data/swarmMode.js';
import { normalizeSwarmResume } from '../src/systems/survivalRecords.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

const scenarioContractPath = 'src/data/scenarios/47a.scenario.json';
const scenarioContract = JSON.parse(readFileSync(new URL(`../${scenarioContractPath}`, import.meta.url), 'utf8'));
const deepReferencePath = process.env.SPACEFACE_DEEP_REFERENCE_TAPE;

function openSource(runner) {
  const source = runner.openCombatPictureSource();
  assert.ok(source, 'the active ordinary lane opened a staged source');
  return source;
}

for (const [transport, route, opening, openingWave = 1, routeSeed, arrival, restore, coldDeepTape, admissionRace] of [
  ['transfer', 'Adventure'], ['shared', 'Adventure'], ['transfer', 'Foundry'], ['shared', 'Foundry'],
  ['transfer', 'Adventure', true], ['shared', 'Adventure', true],
  ['transfer', 'Adventure', true, 1, 8008],
  ['transfer', 'Foundry', true], ['shared', 'Foundry', true], ['transfer', 'Foundry', true, 12],
  ['transfer', 'Foundry', true, 32], ['shared', 'Foundry', true, 32],
  ['transfer', 'Foundry', true, 1, 73311, null, null, false, true],
  ...(deepReferencePath ? [['transfer', 'Foundry', true, 32, 73311, null, null, true]] : []),
  ['transfer', 'Adventure', false, 1, 8008, { sectorId: 'sector_ceres_belt', stationId: 'station_ceres' }],
  ['shared', 'Adventure', false, 1, 8008, {
    sectorId: 'sector_tethys_junction', stationId: 'station_borrowed_sun', gateTo: 'sector_dione_lane',
  }],
  ['transfer', 'Adventure', false, 1, 8008, null, true],
  ['shared', 'Adventure', false, 1, 8008, null, true],
  ['transfer', 'Adventure', false, 1, 8008, null, 'v17-tether'],
  ['shared', 'Adventure', false, 1, 8008, null, 'v17-tether'],
  ['transfer', 'Adventure', false, 1, 8008, null, 'window-only'],
]) {
  const workerRestore = !!restore && restore !== 'window-only';
  const openingExercise = route === 'Foundry' ? `held opening prime at Round ${openingWave}` : 'held sector opening';
  const exercise = admissionRace ? 'through a held opening before the window samples its new admission'
    : coldDeepTape ? 'through held Deep Round 32 with the exact cold-browser reference tape'
    : opening ? `through ${openingExercise}${routeSeed ? ` on seed ${routeSeed}` : ''}`
    : arrival ? `through a held arrival in ${arrival.sectorId} without a step`
      : restore ? `through held Continue and native fallback${restore === true ? '' : ` (${restore})`}` : 'across attachment and detachment';
  test(`a live worker's ${transport} picture source carries ${route} ${exercise}`, async () => {
    const worker = new Worker(new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url));
    let receive;
    let failure;
    let stage = 'worker ready';
    let lane;
    let source;
    let lastReply;
    let lastClock;
    let lastClockScale;
    // A shared realm delivers clock replies through the frame-drained reply ring, never as worker
    // messages: read the tick and scale main applied. The transfer fallback still posts them.
    const clock = () => (transport === 'shared' ? state.tick : lastClock);
    const clockScale = () => (transport === 'shared' ? lane?.getDiagnostics().workerClockLastDiagnostics?.scale : lastClockScale);
    const handbackReplies = new Map();
    let handbackClock;
    let firstAdmissionPacket = false;
    let detachedOpening = false;
    const foundry = route === 'Foundry';
    const seed = routeSeed ?? (foundry ? 73311 : 4242);
    const referenceBytes = coldDeepTape ? readFileSync(deepReferencePath) : null;
    if (referenceBytes) assert.equal(createHash('sha256').update(referenceBytes).digest('hex'),
      '21aa1cfe6c7477cc16fa6ce94891d1ac73a0a14db7c2a8d04bb6f41b74b30225');
    const referenceTape = referenceBytes ? JSON.parse(referenceBytes.toString('utf8')) : null;
    if (referenceTape) assert.deepEqual([referenceTape.seed, referenceTape.wave, referenceTape.commands.length], [73311, 32, 146]);
    const chronology = [];
    const state = createGameState(coldDeepTape ? 541301244 : seed);
    const bus = createBus();
    const oldStorage = globalThis.localStorage;
    const storage = new Map();
    if (restore) globalThis.localStorage = {
      get length() { return storage.size; },
      key: index => [...storage.keys()][index] ?? null,
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    };
    state.render ??= {};
    state.render.admissionRunGeneration = 1;
    const effects = createTimeEffects(state);
    effects.set('runtime:loading', { scale: 0 });
    worker.on('message', message => {
      lastReply = message.kind;
      if (message.kind === 'error') failure = new Error(message.message);
      if (message.kind === 'combatPictureOpening' && message.token >= 10_000) handbackReplies.set(message.token, message);
      if (message.kind === 'laneHeartbeatSample' && message.motionSampleId === 10_000) handbackClock = message;
      if (message.kind === 'clockTick') {
        lastClock = message.stateTick;
        lastClockScale = message.clockDiagnostics?.scale;
      }
      if (coldDeepTape && message.kind === 'combatPictureOpening') {
        chronology.push({ kind: message.kind, reason: message.reason ?? null, tick: message.sample?.coverageTick ?? null });
      }
      receive?.(message);
      if (admissionRace && message.kind === 'combatDrawPacket'
          && message.admissionGeneration === source?.admissionGeneration) firstAdmissionPacket = true;
    });
    worker.on('error', error => { failure = error; });
    async function waitFor(read, timeout = 20000) {
      const deadline = performance.now() + timeout;
      do {
        if (failure) throw failure;
        const result = read();
        if (result) return result;
        await delay(5);
      } while (performance.now() < deadline);
      assert.fail(`Timed out at ${stage} (last reply ${lastReply}, sim tick ${clock()}, order ${JSON.stringify(chronology)})`);
    }
    try {
      lane = createSimLaneRuntime({
        state, bus, registry: {},
        flags: { lane: 'worker', warnings: [], sab: transport === 'shared' },
        clockMode: 'worker-local',
        helpers: { scenarioContract, scenarioContractPath, scenarioContractHash: 'live-combat-picture-wire',
          ...(restore ? { reserveWorkerContinueTransition: () => {
            const admission = ++state.render.admissionRunGeneration;
            if (workerRestore) state.render.workerOpening = admission;
            return admission;
          } } : {}) },
        channelFactory: () => ({
          post(message, transferList) {
            if (referenceTape && message.kind === 'init') message = { ...message, referenceInputTape: referenceTape };
            if (coldDeepTape && ['clockControl', 'attachCombatPicture', 'primeCombatPictureOpening'].includes(message.kind)) {
              if (chronology.length < 24) chronology.push({ kind: message.kind, scale: message.scale ?? null });
            }
            if (admissionRace && message.kind === 'detachCombatPicture' && message.token === source?.token) detachedOpening = true;
            worker.postMessage(message, transferList);
          },
          onMessage(handler) { receive = handler; },
          terminate() { void worker.terminate(); },
        }),
      });
      let ready;
      lane.readyPromise.then(() => { ready = true; }, error => { failure = error; });
      await waitFor(() => ready, 45000);
      stage = 'newGameBoot';
      let opts = { seed };
      if (foundry) {
        const launch = createBus();
        launch.on('game:new', payload => { opts = payload; });
        const setup = opening && openingWave === 1 ? swarmPlaySetup({ seed, arenaId: CRUCIBLE_ARENA_ID })
          : crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
            ruleset: SWARM_RULESET, seed, startWave: openingWave });
        if (openingWave > SWARM_WAVE_MAX) {
          // A late checkpoint uses the ordinary Deep resume. A fresh finite run wins at 30.
          setup.value.resume = normalizeSwarmResume({ wave: openingWave, seed, arenaId: CRUCIBLE_ARENA_ID,
            ruleset: SWARM_RULESET, ship: { defId: setup.value.hullId, loadout: setup.value.loadout },
            run: { wave: openingWave - 1, telemetry: { deepContinued: true, swarmStake: 'contender' } } });
          assert.ok(setup.value.resume);
        }
        assert.ok(setup && requestCrucibleRun(launch, setup, SWARM_RULESET));
        laneSetMode(state, null, 'loading');
      }
      let boot;
      laneRpc('newGameBoot', { opts, newGamePlus: null })
        .then(result => { boot = result; }, error => { failure = error; });
      assert.equal((await waitFor(() => boot)).result.ok, true);
      if (foundry && (!opening || openingWave > 1)) laneBusEmit('run:draftPickRequested', { offerId: null });
      if (coldDeepTape) state.render.flightVeilHoldsSim = true;
      laneSetMode(state, coldDeepTape ? bus : null, 'flight');
      if (coldDeepTape) {
        await waitFor(() => {
          lane.runner.prepareWithoutAdvance();
          return state.mode === 'flight';
        });
      } else {
        laneDomEvent({ type: 'keyup', code: 'CapsLock', pressed: false, repeat: false });
      }
      if (opening) {
        stage = 'held opening prime';
        state.render.flightVeilHoldsSim = true;
        assert.equal(state.timeScale, 0);
        source = await waitFor(() => {
          lane.runner.prepareWithoutAdvance();
          if (admissionRace) {
            if (state.mode !== 'flight') return null;
            // The next held opening may reserve its admission between two window
            // samples. Open synchronously before any frame services the old receiver.
            state.render.admissionRunGeneration++;
            const newSource = lane.runner.openCombatPictureSource({ opening: true });
            assert.equal(newSource?.admissionGeneration, state.render.admissionRunGeneration);
            return newSource;
          }
          return lane.runner.openCombatPictureSource({ opening: true });
        });
        if (foundry) assert.equal(state.run.arenaId, CRUCIBLE_ARENA_ID);
        else assert.equal(state.run.kind, 'adventure');
        const coldPrime = coldDeepTape ? source.primeOpening() : null;
        // Let authority publish before attaching the worker-side ingress, as while
        // the browser is still parking the window context and starting picture.
        if (coldPrime) {
          stage = 'cold authority prime before picture ingress';
          let settled = false;
          coldPrime.then(() => { settled = true; });
          await waitFor(() => settled);
          assert.ok(await coldPrime, JSON.stringify({ reason: source.openingFailure, chronology }));
        }
        const { port, token, admissionGeneration, lifecycleGeneration } = source;
        const forwardingPort = { postMessage: (...args) => port.postMessage(...args), close() {} };
        const messages = [];
        const ingress = createPicturePacketIngress(forwardingPort, admissionGeneration, lifecycleGeneration,
          reason => { failure = new Error(`${reason} (${messages.at(-1)?.reason ?? 'no source reason'})`); }, token);
        port.onmessage = event => {
          messages.push(event.data);
          if (coldDeepTape) chronology.push({ kind: event.data?.kind, wave: event.data?.wave ?? null });
          forwardingPort.onmessage(event);
        };
        const prime = source.primeOpening();
        assert.equal(source.primeOpening(), prime);
        let result;
        let resolved = false;
        prime.then(sample => { result = sample; resolved = true; });
        await waitFor(() => resolved);
        if (admissionRace) {
          stage = 'first window packet for new held admission';
          await waitFor(() => firstAdmissionPacket);
          assert.equal(detachedOpening, false, 'sampling the first window packet must preserve the newly attached held source');
        }
        assert.ok(result, JSON.stringify({ openingFailure: source.openingFailure ?? null,
          messages: messages.map(({ kind, status, reason }) => ({ kind, status, reason })) }));
        if (coldDeepTape) {
          stage = 'cold picture ingress accepted wave plan before first draw';
          let plan;
          ingress.waitForWavePlan().then(value => { plan = value; });
          assert.equal((await waitFor(() => plan)).wave, openingWave, JSON.stringify(chronology));
          assert.equal(result.coverageTick, 1, JSON.stringify(chronology));
        }
        let presentationSequence = 0;
        const accepted = await waitFor(() => ingress.select(++presentationSequence, 0));
        const { actors, observation: frame, adventureScene, wavePlan } = accepted;
        assert.equal(frame.sequence, result.sequence);
        assert.equal(frame.coverageTick, result.coverageTick);
        assert.ok(actors.byId.get(result.playerId)?.isPlayer);
        if (foundry) {
          assert.equal(actors.entities.filter(actor => actor.data.roomWave === openingWave).length, 15);
          assert.deepEqual([...actors.handbackPoses.keys()], [], 'the quick-launch opening has complete picture ownership');
          assert.equal(wavePlan?.wave, openingWave);
          assert.equal(accepted.foundryStreamHint?.wave, openingWave);
          assert.equal(accepted.foundryStreamHint?.runToken, wavePlan.runToken);
          assert.equal(accepted.foundryStreamHint?.nextStreamIndex, 0);
          assert(accepted.foundryStreamHint.coverageTick <= frame.coverageTick);
          assert.equal(adventureScene, null);
        } else {
          assert.equal(wavePlan, null);
          assert.equal(adventureScene?.sectorId, 'sector_helios_prime');
          assert.equal(adventureScene.coverageTick, frame.coverageTick);
          assert.equal(adventureScene.playerId, result.playerId);
          assert.equal(adventureScene.placePicture.status, 'ready', adventureScene.placePicture.reason);
          const candleFleet = adventureScene.placePicture.places.find(place => place.data.poiId === 'poi_memorial');
          assert.equal(candleFleet?.data.landmarkGlb, 'place_landmark_candle_fleet');
          assert.equal(candleFleet?.data.placeTargetRadius, 100);
          assert.ok(adventureScene.placePicture.places.some(place => place.source === 'dressing'));
          assert.ok(adventureScene.placePicture.places.some(place => place.source === 'dressing'
            && place.data.placeId === 'place_lw_service_cheek' && place.data.lanternWardRole === 'service_cheek'
            && typeof place.data.lanternWardId === 'string' && typeof place.data.worldRecordId === 'string'));
          assert.equal(adventureScene.fieldPicture.status, 'ready', adventureScene.fieldPicture.reason);
          assert.ok(adventureScene.fieldPicture.rocks.some(rock => rock.data.authoredBoulderId));
          assert.equal(adventureScene.farPicture.status, 'ready', adventureScene.farPicture.reason);
          const placeActors = adventureScene.requiredPlaces.map(({ id, occupantGeneration }) => {
            assert.ok(actors.owns(id, occupantGeneration));
            return actors.byId.get(id);
          });
          assert.ok(placeActors.some(actor => actor.data.stationId === 'station_helios'));
          assert.ok(placeActors.some(actor => actor.data.stationId === 'station_coalition'));
        }
        assert.deepEqual(messages.map(({ kind }) => kind), [
          'combatPictureSource', foundry ? 'combatPictureWavePlan' : 'combatPictureAdventureScene',
          ...(foundry ? ['combatPictureFoundryStream'] : []),
          transport === 'shared' ? 'combatDrawShared' : 'combatDrawPacket',
        ]);
        assert.equal(messages[0].opening, true);
        assert.equal(messages[0].token, token);
        assert.equal(messages[1].seed, seed);
        assert.equal(messages[1].epoch, frame.epoch);
        assert.equal(state.timeScale, 0);
        lane.runner.prepareWithoutAdvance();
        const heldTick = await waitFor(() => Number.isSafeInteger(clock()) && clock() >= frame.coverageTick ? clock() : null);
        await delay(75);
        assert.equal(clock(), heldTick, 'the held clock does not move after the exact opening sample');
        return;
      }
      effects.clear('runtime:loading');
      lane.runner.setClockActive(true);

      function ordinaryPicture() {
        lane.runner.heartbeat();
        lane.runner.prepareWithoutAdvance();
        const observation = lane.runner.readPictureForPresentation();
        return observation && { ...observation };
      }
      stage = 'ordinary committed picture';
      const before = await waitFor(() => {
        const picture = ordinaryPicture();
        if (foundry && ![...state.render.combatActors?.entities.values() ?? []]
          .some(actor => actor.data?.roomKind === 'plate')) return null;
        return picture;
      });
      if (restore) {
        stage = 'save for Continue';
        bus.on('save:error', receipt => { failure = new Error(JSON.stringify(receipt)); });
        const slot = restore === 'v17-tether' ? '1' : 'quick';
        if (restore === 'v17-tether') {
          const raw = readFileSync(new URL('./fixtures/saves/continue-v17-tether.json', import.meta.url), 'utf8');
          const { savedAt, playtimeS, version, data } = JSON.parse(raw);
          storage.set('sf.save.1', raw);
          storage.set('sf.save.index', JSON.stringify({ '1': {
            slot, savedAt, playtimeS, version, shipName: data.entities.player.data.defId,
          } }));
        } else {
          bus.emit('game:save', { slot, label: 'Held picture test' });
        }
        await waitFor(() => { ordinaryPicture(); return storage.has(`sf.save.${slot}`); });
        stage = 'restore saved packet under the loading hold';
        effects.set('runtime:loading', { scale: 0 });
        lane.runner.setClockActive(false);
        laneSetMode(state, null, 'loading');
        let loaded;
        bus.on('save:loaded', receipt => { loaded = receipt; });
        bus.emit('game:load', { slot });
        await waitFor(() => { ordinaryPicture(); return loaded; });
        if (restore === 'v17-tether') {
          const pin = await waitFor(() => {
            ordinaryPicture();
            return [...state.entities.values()].find(entity =>
              entity.alive !== false && entity.type === 'fx' && entity.data?.poiId === 'poi_helios_lane_pin');
          });
          assert.equal(pin.data.landmarkGlb, 'place_lane_pin');
          assert.equal(pin.dressingResident, true);
          assert.equal(Object.hasOwn(pin, 'occupantGeneration'), false);
          assert.notEqual(state.entities.get(state.playerId)?.dressingResident, true);
        }
        laneSetMode(state, null, 'flight');
        const original = await waitFor(() => {
          ordinaryPicture();
          return state.render.continueAdmission?.picture;
        });
        if (workerRestore) {
          stage = 'prime the original held sample';
          assert.equal(lane.runner.openCombatPictureSource({ opening: true, restore: { ...original } }), null);
          source = await waitFor(() => {
            ordinaryPicture();
            return lane.runner.openCombatPictureSource({ opening: true, restore: original });
          });
          const { port, token, admissionGeneration, lifecycleGeneration } = source;
          const forwardingPort = { postMessage: (...args) => port.postMessage(...args), close() {} };
          const ingress = createPicturePacketIngress(forwardingPort, admissionGeneration, lifecycleGeneration,
            reason => { failure = new Error(reason); }, token);
          port.onmessage = event => forwardingPort.onmessage(event);
          const prime = await source.primeOpening();
          assert.ok(prime, source.openingFailure);
          assert.deepEqual(prime, {
            epoch: original.epoch, sequence: original.packetSequence, coverageTick: original.tick,
            gameplayCommit: 0, physicsCommit: 0, playerId: original.playerId,
            playerGeneration: original.playerGeneration, sectorId: original.sectorId, enterSerial: original.enterSerial,
          });
          let presentationSequence = 0;
          const sample = await waitFor(() => ingress.select(++presentationSequence, 0));
          assert.equal(sample.observation.sequence, original.packetSequence);
          assert.equal(sample.observation.gameplayCommit, 0);
          assert.equal(sample.observation.physicsCommit, 0);
          assert.equal(sample.adventureScene.sectorId, original.sectorId);
          if (restore === 'v17-tether') {
            assert.equal(original.tick, 120);
            const actor = sample.actors.byId.get(original.playerId);
            assert.ok(isAdventurePlayerRecipeKey(actor.visualRecipe.key));
            assert.equal(actor.data.appearance, null);
            assert.equal(actor.data.fittings[1], 'mod_shield_booster_s');
            assert.equal(sample.line.tether?.sourceId, original.playerId);
            assert.ok(sample.line.tether?.targetGeneration > 0, 'the migrated Line retains its exact occupied target');
          }
        } else {
          stage = 'window-only restore sample';
          assert.equal(lane.runner.openCombatPictureSource({ opening: true, restore: original }), null);
          // Probe the authority directly so the main-lane guard cannot mask an
          // unwanted allocation or a retained candidate sample.
          const { port1, port2 } = new MessageChannel();
          const token = 1;
          let rejected;
          port1.onmessage = ({ data }) => { if (data.status === 'rejected') rejected = data; };
          try {
            worker.postMessage({ kind: 'attachCombatPicture', port: port2, token, opening: true,
              admissionGeneration: original.admission, lifecycleGeneration: lane.runner.getLifecycleGeneration(),
              restore: original }, [port2]);
            worker.postMessage({ kind: 'primeCombatPictureOpening', token });
            assert.equal((await waitFor(() => rejected)).reason, 'restore-sample-unavailable');
          } finally {
            port1.close();
          }
        }
        await delay(75);
        ordinaryPicture();
        assert.equal(state.tick, original.tick);
        assert.equal(state.render.continueAdmission.uncoveredFrame, 0);
        stage = 'acknowledge the original native picture';
        source?.close();
        source = null;
        assert.equal(state.render.continueAdmission.picture, original);
        state.render.continueAdmission.submittedFrame = 1;
        state.render.continueAdmission.uncoveredFrame = 1;
        effects.clear('runtime:loading');
        lane.runner.setClockActive(true);
        await waitFor(() => {
          const picture = ordinaryPicture();
          return state.render.continueAdmission.started && picture?.coverageTick > original.tick
            && picture.gameplayCommit > 0 && picture.physicsCommit > 0;
        });
        return;
      }
      if (arrival) {
        stage = 'committed destination';
        const { sectorId, stationId, gateTo } = arrival;
        let entered;
        laneRpc('worldCall', { method: 'enterSector', sectorId })
          .then(result => { entered = result; }, error => { failure = error; });
        const destination = await waitFor(() => {
          const picture = ordinaryPicture();
          return entered?.result?.ok && state.world.currentSectorId === sectorId && picture?.epoch > before.epoch && picture;
        });
        const enterSerial = state.world.enterSerial;
        assert.equal(lane.runner.openCombatPictureSource({ opening: true,
          arrival: { sectorId, enterSerial, minimumTick: state.tick } }), null, 'unheld arrivals are refused');
        effects.set('runtime:arrival-picture-test', { scale: 0 });
        lane.runner.setClockActive(false);
        const minimumTick = await waitFor(() => {
          lane.runner.prepareWithoutAdvance();
          const actors = state.render.combatActors;
          return clockScale() === 0 && actors?.coverageTick === clock() && actors?.epoch === destination.epoch
            && clock();
        });
        assert.equal(lane.runner.openCombatPictureSource({ opening: true,
          arrival: { sectorId, enterSerial: enterSerial - 1, minimumTick } }), null, 'stale arrival serial is refused');
        stage = 'held arrival prime';
        source = await waitFor(() => lane.runner.openCombatPictureSource({ opening: true,
          arrival: { sectorId, enterSerial, minimumTick } }));
        const { port, token, admissionGeneration, lifecycleGeneration } = source;
        const forwardingPort = { postMessage: (...args) => port.postMessage(...args), close() {} };
        const ingress = createPicturePacketIngress(forwardingPort, admissionGeneration, lifecycleGeneration,
          reason => { failure = new Error(reason); }, token);
        port.onmessage = event => forwardingPort.onmessage(event);
        const primed = await source.primeOpening();
        assert.ok(primed, source.openingFailure);
        const { observation: frame, adventureScene, actors } = await waitFor(() => ingress.select(1, 0));
        assert.equal(frame.sequence, primed.sequence);
        assert.equal(frame.coverageTick, minimumTick);
        assert.ok(frame.gameplayCommit >= destination.gameplayCommit);
        assert.ok(frame.physicsCommit >= destination.physicsCommit);
        assert.ok(frame.simTime >= destination.simTime);
        assert.equal(adventureScene?.sectorId, sectorId);
        assert.equal(adventureScene?.enterSerial, enterSerial);
        assert.equal(primed.playerGeneration, adventureScene.playerGeneration);
        assert.ok(adventureScene.requiredPlaces.some(({ id, occupantGeneration }) =>
          actors.byId.get(id)?.data.stationId === stationId && actors.owns(id, occupantGeneration)),
        `${stationId} is an owned destination station life`);
        if (gateTo) assert.ok(adventureScene.requiredPlaces.some(({ id, occupantGeneration }) =>
          actors.byId.get(id)?.data.gateTo === gateTo && actors.owns(id, occupantGeneration)),
        `the gate to ${gateTo} is an owned destination life`);
        assert.equal(clock(), minimumTick);
        assert.notEqual(state.render.flightVeilHoldsSim, true);
        return;
      }
      stage = 'source attach';
      source = openSource(lane.runner);
      const { port, token, admissionGeneration, lifecycleGeneration } = source;
      const view = createCommittedCombatFrameView();
      const receiver = createCommittedCombatFrameReceiver(view, () => admissionGeneration, () => lifecycleGeneration);
      let attached;
      let wavePlan;
      let activeAdventure;
      let credits = 0;
      port.onmessage = ({ data }) => {
        try {
          if (data.kind === 'combatPictureSource') {
            assert.equal(data.status, 'attached', data.reason);
            assert.equal(data.transport, transport);
            assert.equal(data.token, token);
            attached = data;
          } else if (data.kind === 'combatPictureWavePlan') {
            assert.ok(foundry && attached);
            assert.equal(wavePlan, undefined);
            assert.equal(data.token, token);
            assert.equal(data.epoch, attached.epoch);
            assert.equal(data.admissionGeneration, admissionGeneration);
            assert.equal(data.lifecycleGeneration, lifecycleGeneration);
            assert.equal(data.playerId, before.playerId);
            assert.ok(data.playerGeneration > 0);
            assert.equal(data.arenaId, CRUCIBLE_ARENA_ID);
            assert.ok(data.sectorId);
            assert.equal(data.seed, seed);
            assert.ok(data.runToken > 0);
            assert.equal(data.wave, 1);
            assert.ok(data.coverageTick <= before.coverageTick);
            assert.equal(data.plan.mode, SWARM_RULESET);
            assert.ok(data.plan.schedule.some(row => row.enemyId && row.count > 0));
            wavePlan = data;
          } else if (data.kind === 'combatPictureAdventureScene') {
            assert.ok(!foundry && attached);
            assert.equal(data.token, token);
            assert.equal(data.epoch, attached.epoch);
            assert.equal(data.playerId, before.playerId);
            assert.equal(data.sectorId, 'sector_helios_prime');
            assert.equal(data.seed, seed);
            activeAdventure = data;
          } else if (data.kind === 'combatDrawShared') {
            if (foundry) assert.ok(wavePlan);
            assert.ok(receiver.bindShared(data));
          } else if (data.kind === 'combatDrawPacket') {
            if (foundry) assert.ok(wavePlan);
            const credit = receiver.acceptTransfer(data);
            assert.ok(credit);
            port.postMessage({ ...credit, kind: 'combatDrawCredit' }, [credit.buffer]);
            credits++;
          }
        } catch (error) {
          failure = error;
        }
      };
      await waitFor(() => attached);

      stage = 'matching ordinary and staged committed pictures';
      let first;
      const during = await waitFor(() => {
        const ordinary = ordinaryPicture();
        const frame = receiver.read();
        if (!frame) return null;
        if (frame.sequence !== view.observation?.sequence) {
          assert.ok(view.applyAccepted(frame, admissionGeneration));
        }
        assert.ok(frame.rowCount > 0);
        const staged = { ...view.observation };
        first ??= staged;
        if (staged.coverageTick <= first.coverageTick || staged.sequence !== ordinary?.sequence) return null;
        if (!foundry && (!activeAdventure || staged.adventureSceneRevision !== activeAdventure.revision)) return null;
        assert.deepEqual(staged, ordinary);
        assert.ok(staged.coverageTick > before.coverageTick);
        assert.ok(staged.gameplayCommit > 0);
        assert.ok(staged.physicsCommit > 0);
        assert.equal(staged.epoch, attached.epoch);
        assert.equal(staged.lifecycleGeneration, lifecycleGeneration);
        assert.equal(staged.admissionGeneration, admissionGeneration);
        if (!foundry) assert.ok(staged.coverageTick >= activeAdventure.coverageTick);
        if (transport === 'transfer') assert.ok(credits >= 2);
        return ordinary;
      });
      source.close();
      stage = 'ordinary picture after detach';
      await waitFor(() => {
        const after = ordinaryPicture();
        if (!(after?.coverageTick > during.coverageTick)) return null;
        assert.equal(after.epoch, during.epoch);
        assert.equal(after.lifecycleGeneration, during.lifecycleGeneration);
        return after;
      });

      stage = 'source reattach after detach';
      source = openSource(lane.runner);
      assert.notEqual(source.token, token);
      let reattached;
      let replayedPlan;
      let nextPlan;
      let replayedAdventure;
      const reopenedReceiver = createCommittedCombatFrameReceiver(
        createCommittedCombatFrameView(), () => source.admissionGeneration, () => source.lifecycleGeneration,
      );
      source.port.onmessage = ({ data }) => {
        try {
          if (data.kind === 'combatPictureSource') reattached = data;
          if (data.kind === 'combatPictureWavePlan') {
            if (data.wave === 1) replayedPlan = data;
            else nextPlan = data;
          }
          if (data.kind === 'combatPictureAdventureScene') replayedAdventure = data;
          if (data.kind === 'combatDrawShared') assert.ok(reopenedReceiver.bindShared(data));
          if (data.kind === 'combatDrawPacket') {
            const credit = reopenedReceiver.acceptTransfer(data);
            assert.ok(credit);
            source.port.postMessage({ ...credit, kind: 'combatDrawCredit' }, [credit.buffer]);
          }
        } catch (error) {
          failure = error;
        }
      };
      const reopened = await waitFor(() => reattached);
      assert.equal(reopened.status, 'attached', reopened.reason);
      assert.equal(reopened.token, source.token);
      assert.equal(reopened.epoch, during.epoch);
      if (!foundry) {
        const rebound = await waitFor(() => {
          ordinaryPicture();
          const frame = reopenedReceiver.read();
          return replayedAdventure && frame?.adventureSceneRevision === replayedAdventure.revision ? frame : null;
        });
        assert.equal(replayedAdventure.token, source.token);
        assert.equal(replayedAdventure.epoch, rebound.epoch);
      }
      if (foundry) {
        assert.deepEqual(await waitFor(() => replayedPlan), { ...wavePlan, token: source.token });
        stage = 'second authoritative Foundry wave';
        await waitFor(() => {
          ordinaryPicture();
          return state.run?.phase === 'active';
        });
        // Settle round one through the registered Swarm test command. The normal
        // run state machine still plans and installs round two.
        let transition;
        laneRpc('swarmCall', { method: 'jumpToWave', wave: 2 })
          .then(result => { transition = result; }, error => { failure = error; });
        const replacement = await waitFor(() => {
          ordinaryPicture();
          return transition?.result?.ok && nextPlan;
        });
        assert.equal(replacement.wave, 2);
        assert.equal(replacement.runToken, replayedPlan.runToken);
        assert.equal(replacement.epoch, replayedPlan.epoch);
        assert.equal(replacement.token, replayedPlan.token);
        assert.equal(replacement.playerGeneration, replayedPlan.playerGeneration);
        assert.ok(replacement.coverageTick > replayedPlan.coverageTick);
        assert.notEqual(replacement.plan.id, replayedPlan.plan.id);
        assert.ok(replacement.plan.schedule.some(row => row.enemyId && row.count > 0));
        await waitFor(() => reopenedReceiver.read()?.coverageTick >= replacement.coverageTick);
        // The handback below is built from the main mirror. Wait until the mirror has the round the
        // worker installed: the worker no longer banks a second of steps, so the reply carrying it
        // is not guaranteed to have landed by now.
        await waitFor(() => { ordinaryPicture(); return state.run?.wave === replacement.wave && state.run?.wavePlanId === replacement.plan.id; });
      }

      // Exercise the authority directly. A main-lane guard masking a malformed
      // request would leave the worker's exclusive opening lease untested.
      stage = 'hold the actual gameplay commit for packet handback';
      source.close();
      source = null;
      lane.runner.setClockActive(false);
      const held = await waitFor(() => {
        const picture = ordinaryPicture();
        worker.postMessage({ kind: 'laneHeartbeat', motionSampleId: 10_000 });
        return handbackClock?.active === false && picture;
      });
      const steps = handbackClock.steps;
      assert.equal(handbackClock.scale, 1, 'the gameplay pace stays at one while the clock is held');
      const handback = {
        kind: foundry ? 'foundry' : 'adventure', sectorId: state.world.currentSectorId, enterSerial: state.world.enterSerial,
        playerId: held.playerId, playerGeneration: state.entities.get(held.playerId).occupantGeneration,
        minimumTick: held.coverageTick, epoch: held.epoch,
        ...(foundry ? { arenaId: state.run.arenaId, runToken: state.run.retireToken, wave: state.run.wave } : null),
      };
      function attachHandback(token, extra = {}) {
        const { port1, port2 } = new MessageChannel();
        worker.postMessage({ kind: 'attachCombatPicture', port: port2, token, opening: true,
          admissionGeneration, lifecycleGeneration, handback, ...extra }, [port2]);
        worker.postMessage({ kind: 'primeCombatPictureOpening', token });
        return port1;
      }
      const competing = attachHandback(10_001, { arrival: {
        sectorId: handback.sectorId, enterSerial: handback.enterSerial, minimumTick: handback.minimumTick,
      } });
      try { assert.equal((await waitFor(() => handbackReplies.get(10_001))).reason, 'source-mismatch'); }
      finally { competing.close(); }
      const obsolete = attachHandback(10_002, { handback: { ...handback, epoch: handback.epoch + 1 } });
      try { assert.equal((await waitFor(() => handbackReplies.get(10_002))).reason, 'handback-commit-unavailable'); }
      finally { obsolete.close(); }
      const packet = attachHandback(10_003);
      const ingress = createPicturePacketIngress(packet, admissionGeneration, lifecycleGeneration,
        reason => { failure = new Error(reason); }, 10_003);
      try {
        const reply = await waitFor(() => handbackReplies.get(10_003));
        const prime = reply.sample;
        assert.ok(prime, reply.reason);
        const actual = await waitFor(() => ingress.select(1, 0));
        assert.equal(actual.observation.sequence, prime.sequence);
        assert.deepEqual([prime.epoch, prime.coverageTick, prime.gameplayCommit, prime.physicsCommit],
          [held.epoch, held.coverageTick, held.gameplayCommit, held.physicsCommit]);
        assert.ok(prime.sequence > held.sequence);
        assert.deepEqual([prime.playerId, prime.playerGeneration, prime.enterSerial],
          [handback.playerId, handback.playerGeneration, handback.enterSerial]);
        assert.equal(foundry ? actual.wavePlan?.wave : actual.adventureScene?.sectorId,
          foundry ? handback.wave : handback.sectorId);
        handbackClock = null;
        worker.postMessage({ kind: 'laneHeartbeat', motionSampleId: 10_000 });
        assert.equal((await waitFor(() => handbackClock)).steps, steps, 're-prime takes no new fixed step');
      } finally {
        worker.postMessage({ kind: 'detachCombatPicture', token: 10_003 });
        ingress.dispose();
      }
    } finally {
      source?.close();
      lane?.close();
      await worker.terminate();
      if (restore) {
        if (oldStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = oldStorage;
      }
    }
  });
}
