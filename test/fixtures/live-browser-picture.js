import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { laneBusEmit, laneDomEvent, laneRpc, laneSetMode } from '../../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../../src/core/simLaneMain.js';
import { createTimeEffects } from '../../src/core/timeEffects.js';
import { loadModelTruthCensus } from '../../src/data/modelTruth.js';
import { SWARM_RULESET } from '../../src/data/swarmMode.js';
import { preparePictureWorkerCandidate } from '../../src/render/pictureWorkerCandidate.js';
import { FOUNDRY_FLIGHT_PICTURE_RECIPE } from '../../src/render/runtimeWorkers.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/systems/input.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../../src/ui/crucibleLaunch.js';
import { submitWorldHoldPicture, worldHoldPlateVisible } from '../../src/ui/focusPausePlate.js';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function selectActorLife(actor) {
  const { id, occupantGeneration, worldEpoch: epoch, birthTick, appearanceRevision, visualRecipe } = actor;
  return { id, occupantGeneration, visualRecipeKey: visualRecipe.key, epoch, birthTick, appearanceRevision };
}

export async function prepareLiveBrowserPicture({ canvas, quality, viewport, identity, shared = false, packetLine = false, swarmRoster = false }) {
  if (shared && !globalThis.crossOriginIsolated) throw new Error('The shared fixture must be cross-origin isolated');
  const scenarioContractPath = 'src/data/scenarios/47a.scenario.json';
  const modelTruthCensusUrl = new URL('/src/data/modelTruthCensus.json', location.href).href;
  const [scenario] = await Promise.all([fetch(`/${scenarioContractPath}`), loadModelTruthCensus(modelTruthCensusUrl)]);
  if (!scenario.ok) throw new Error(`Scenario request failed (${scenario.status})`);
  const scenarioContract = await scenario.json();
  const seed = swarmRoster ? 73311 : 4242;
  const state = createGameState(seed);
  state.render ??= {};
  state.render.admissionRunGeneration = 1;
  const effects = createTimeEffects(state);
  const bus = createBus();
  effects.set('runtime:loading', { scale: 0 });
  const lane = createSimLaneRuntime({ state, bus, registry: {}, clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: shared },
    helpers: { scenarioContract, scenarioContractPath, scenarioContractHash: 'live-browser-picture', modelTruthCensusUrl },
  });
  if (!lane) throw new Error('Production simulation worker could not be constructed');
  const { runner } = lane;
  let owner;
  let source;
  let decline;
  const fixtureNotes = [];
  let lastWeaponDraw = null;
  let environment = null;
  let sky = null;
  const stockDraws = [];
  let pump;
  const close = () => {
    clearInterval(pump);
    owner?.close();
    source?.close();
    lane.close();
  };
  const current = () => {
    runner.heartbeat();
    runner.prepareWithoutAdvance();
    const header = runner.readPictureForPresentation();
    const actor = state.render.combatActors?.entities.get(header?.playerId);
    if (!header || header.physicsCommit <= 0 || actor?.visualRecipe?.type !== 'ship') return null;
    const sample = { header: { ...header }, selector: selectActorLife(actor), pos: { ...actor.latestPos }, yaw: actor.latestRot };
    if (swarmRoster) {
      const actors = [...state.render.combatActors.entities.values()];
      sample.roster = actors.length;
      sample.plates = actors.filter(entity => entity.data?.roomKind === 'plate').length;
    }
    return sample;
  };
  const openingRock = () => state.entityList.find(entity => entity.alive && entity.data?.rescueRole === 'rock');
  async function waitFor(description, sample, timeoutMs = 8000) {
    const deadline = performance.now() + timeoutMs;
    do {
      if (decline) throw new Error(`Picture candidate stopped at ${description}: ${decline} (${JSON.stringify(fixtureNotes)})`);
      const result = await sample();
      if (result) return result;
      await pause(16);
    } while (performance.now() < deadline);
    throw new Error(`Timed out at ${description} (${JSON.stringify(fixtureNotes)})`);
  }

  try {
    await lane.readyPromise;
    let opts = { seed };
    if (swarmRoster) {
      const launchBus = createBus();
      launchBus.on('game:new', payload => { opts = payload; });
      const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
        ruleset: SWARM_RULESET, seed, startWave: 1 });
      if (!setup?.ok || !requestCrucibleRun(launchBus, setup, SWARM_RULESET)) throw new Error('Foundry setup was refused');
      laneSetMode(state, null, 'loading');
    }
    const boot = await laneRpc('newGameBoot', { opts, newGamePlus: null });
    if (!boot.result?.ok) throw new Error('Production bootstrap did not stage the requested fight');
    if (swarmRoster) laneBusEmit('run:draftPickRequested', { offerId: null });
    laneSetMode(state, null, 'flight');
    laneDomEvent({ type: 'keyup', code: 'CapsLock', pressed: false, repeat: false });
    effects.clear('runtime:loading');
    runner.setClockActive(true);
    const initial = await waitFor('native opening actor commit', () => {
      const sample = current();
      return !swarmRoster || sample?.plates === 15 ? sample : null;
    });
    const packetLineTarget = packetLine ? await waitFor('native opening rock commit', () => {
      const sample = current();
      const entity = openingRock();
      const actor = state.render.combatActors?.entities.get(entity?.id);
      if (sample && actor?.visualRecipe?.type === 'asteroid' && actor.worldEpoch === sample.selector.epoch
          && actor.occupantGeneration === entity?.occupantGeneration) return selectActorLife(actor);
      return null;
    }) : null;
    const transport = runner.getDiagnostics().combatDrawPackets?.mode;
    if (transport !== (shared ? 'shared' : 'transfer')) throw new Error(`Expected ${shared ? 'shared' : 'transfer'} packets, received ${transport}`);
    source = runner.openCombatPictureSource();
    if (!source) throw new Error('Production worker refused the picture source');
    runner.setClockActive(false);
    const recipe = swarmRoster ? { module: FOUNDRY_FLIGHT_PICTURE_RECIPE, data: {
      admissionGeneration: source.admissionGeneration, lifecycleGeneration: source.lifecycleGeneration,
      settings: state.settings, background: 0x141d31, shadows: true, observe: true, modelTruthCensusUrl,
    } } : { module: '/test/fixtures/picture-worker-recipe.js', data: {
      packetActor: initial.selector, worldAnchor: { x: initial.pos.x, z: initial.pos.z }, packetLine, packetLineTarget,
    } };
    owner = await preparePictureWorkerCandidate({ ...identity, canvas, viewport, quality, recipe, packetSource: source,
      timeoutMs: 40_000, onDeclined: reason => { decline = reason; },
      startWorker(url) {
        const worker = new Worker(url, { type: 'module', name: 'spaceface-picture' });
        worker.addEventListener('message', ({ data }) => {
          if (data?.type !== 'native-picture-fixture') return;
          if (data.stage === 'roster-player-shot-color') lastWeaponDraw = data.details;
          else if (data.stage === 'roster-environment-ready') environment = data.details;
          else if (data.stage === 'roster-sky-ready') sky = data.details;
          else if (data.stage === 'roster-stock-color') {
            if (stockDraws.length < 64) stockDraws.push(data.details);
          }
          else if (data.stage === 'roster-room-rejected' && data.details.handbacks?.length) {
            fixtureNotes.unshift(data);
            if (fixtureNotes.length > 5) fixtureNotes.pop();
          }
          else if (fixtureNotes.length < 5) fixtureNotes.push(data);
        });
        return worker;
      },
    });
    if (!owner) throw new Error(`Authored worker preparation failed: ${decline}`);

    let sequence = 0;
    runner.setClockActive(true);
    pump = setInterval(current, 25);
    let lastSubmittedTick = 0;

    async function drawThrough(coverageTick) {
      const drawn = await waitFor(`worker color draw at committed tick ${coverageTick}`, async () => {
        const receipt = await owner.draw(++sequence, { timeScale: 1 });
        if (!(receipt?.packetReceipt.coverageTick >= coverageTick)) return null;
        current();
        // The ordinary renderer's submit edge clears the hold only after a fresh sample.
        // Here the accepted worker color draw is that edge.
        submitWorldHoldPicture();
        return worldHoldPlateVisible() ? null : receipt.packetReceipt;
      }, swarmRoster ? 55_000 : 8_000);
      lastSubmittedTick = drawn.coverageTick;
      return drawn;
    }
    const first = await drawThrough(initial.header.coverageTick);
    if (!owner.readyCanvas || first.playerId !== initial.selector.id) throw new Error('No accepted picture for the booted player');
    canvas.replaceWith(owner.readyCanvas);
    const before = await waitFor('pre-thrust pose', current);

    return {
      async watchRoster(kind) {
        if (!swarmRoster) throw new Error('A Foundry roster is required to exercise flight arrivals');
        const thrust = { code: 'KeyW', repeat: false };
        let moving = true;
        let last;
        laneDomEvent({ type: 'keydown', pressed: true, ...thrust });
        try {
          return await waitFor(kind ? `an authored ${kind} stock arrival after the opening picture` : 'continued roster color draws', async () => {
            last = current() ?? last;
            if (moving && last && Math.hypot(last.pos.x - before.pos.x, last.pos.z - before.pos.z) >= 18) {
              laneDomEvent(flightKeyUpDescriptor(thrust));
              moving = false;
            }
            const receipt = await owner.draw(++sequence, { timeScale: 1 });
            const drawn = receipt?.packetReceipt;
            if (!drawn) return null;
            lastSubmittedTick = drawn.coverageTick;
            const arrival = kind && stockDraws.find(row => row.kind === kind && row.birthTick > first.coverageTick
              && row.coverageTick === drawn.coverageTick && row.sequence === sequence);
            if (kind ? !arrival : drawn.coverageTick < first.coverageTick + 450) return null;
            current();
            submitWorldHoldPicture();
            return worldHoldPlateVisible() ? null : { arrival, drawn, stockDraws: [...stockDraws] };
          }, 16_000);
        } catch (error) {
          current();
          const changedLives = fixtureNotes.find(({ stage }) => stage === 'roster-room-rejected')?.details.handbacks;
          const structural = changedLives?.map(({ id, generation }) => {
            const actor = state.entities.get(id);
            if (actor?.occupantGeneration !== generation) return { id, generation, present: false };
            const { type, radius, data } = actor;
            return { id, generation, type, radius, placeId: data?.placeId, typeId: data?.typeId,
              material: data?.material, placeTargetRadius: data?.placeTargetRadius, size: data?.size,
              defId: data?.defId, assetId: data?.authoredAssetId, bossDressing: data?.bossDressing };
          });
          throw new Error(`${error.message}; last world tick ${last?.header.coverageTick}; last draw ${lastSubmittedTick}; stock draws ${JSON.stringify(stockDraws)}; structural ${JSON.stringify(structural)}`, { cause: error });
        } finally {
          if (moving) laneDomEvent(flightKeyUpDescriptor(thrust));
        }
      },
      async refresh() {
        const sample = await waitFor('fresh native pose before capture', current);
        return drawThrough(sample.header.coverageTick);
      },
      async thrust() {
        laneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true, repeat: false });
        try {
          const movement = await waitFor('native thrust on the selected life', () => {
            const sample = current();
            if (!sample || sample.header.coverageTick <= before.header.coverageTick) return null;
            const distance = Math.hypot(sample.pos.x - before.pos.x, sample.pos.z - before.pos.z);
            return distance > 18 ? { sample, distance } : null;
          });
          return { ...movement, drawn: await drawThrough(movement.sample.header.coverageTick) };
        } finally {
          laneDomEvent({ type: 'keyup', code: 'KeyW', pressed: false, repeat: false });
        }
      },
      async fire({ autonomous = false } = {}) {
        if (!swarmRoster) throw new Error('The roster fixture must own weapon visuals before firing');
        let autonomousStart;
        if (autonomous) {
          autonomousStart = (await owner.startFlight({ timeScale: 1, coverageTimeoutMs: 1800 }))?.packetReceipt;
          if (!autonomousStart) throw new Error('The picture worker declined its first autonomous draw');
          await waitFor('fresh camera from the autonomous picture', () => {
            current();
            return owner.aimedPicture?.presentationSequence > autonomousStart.presentationSequence;
          });
        }
        const initialShot = current();
        const pointer = { button: 0, clientX: viewport.width * 0.7, clientY: viewport.height * 0.5 };
        const ready = owner.aimedPicture;
        const aim = owner.projectAim({ x: pointer.clientX / viewport.width * 2 - 1,
          y: 1 - pointer.clientY / viewport.height * 2 });
        if (!aim || ready?.playerId !== initialShot.selector.id
            || ready?.cameraFrame?.playerGeneration !== initialShot.selector.occupantGeneration) {
          throw new Error('The visible worker picture did not own an exact aim camera for the player');
        }
        laneDomEvent({ type: 'cursorProjection', x: aim.x, z: aim.z });
        laneDomEvent({ type: 'mousedown', ...pointer });
        try {
          return await waitFor('player projectile in worker color submission', async () => {
            current();
            const draw = autonomous ? owner.aimedPicture : (await owner.draw(++sequence, { timeScale: 1 }))?.packetReceipt;
            if (!draw || draw.coverageTick <= initialShot.header.coverageTick
                || !lastWeaponDraw || lastWeaponDraw.sequence !== draw.presentationSequence || lastWeaponDraw.coverageTick !== draw.coverageTick
                || lastWeaponDraw.ownerId !== initialShot.selector.id || lastWeaponDraw.worldEpoch !== draw.epoch) return null;
            lastSubmittedTick = draw.coverageTick;
            current();
            submitWorldHoldPicture();
            return worldHoldPlateVisible() ? null : { drawn: draw, shot: lastWeaponDraw, autonomousStart,
              aim: { ...aim, coverageTick: ready.coverageTick, playerGeneration: ready.cameraFrame.playerGeneration,
                presentationSequence: ready.presentationSequence } };
          }, 8000);
        } finally {
          laneDomEvent({ type: 'mouseup', ...pointer });
        }
      },
      async latch() {
        if (!packetLine) throw new Error('The fixture must prepare Line visuals before latching');
        const rock = await waitFor('the default Adventure loose rock', () => {
          current();
          const entity = openingRock();
          return entity?.id === packetLineTarget.id && entity.occupantGeneration === packetLineTarget.occupantGeneration ? entity : null;
        });
        const aim = { x: rock.pos.x, z: rock.pos.z, active: true };
        const key = { code: 'KeyF', repeat: false };
        const denials = [];
        const unsubscribe = bus.on('tether:latchDenied', denial => {
          if (denials.length < 3) denials.push(denial);
        });
        try {
          laneDomEvent(flightKeyDownDescriptor(state, key, aim));
          const latched = await waitFor('real F latch on the opening rock life', () => {
            const sample = current();
            const line = state.render.combatLine?.tether;
            if (!sample || line?.sourceId !== sample.selector.id || line.sourceGeneration !== sample.selector.occupantGeneration
                || line.targetId !== rock.id || line.targetGeneration !== rock.occupantGeneration) return null;
            const { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration, worldEpoch,
              sourceAnchor, targetAnchor } = line;
            return { sample, line: { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration,
              worldEpoch, sourceAnchor: { ...sourceAnchor }, targetAnchor: { ...targetAnchor } } };
          });
          return { ...latched, drawn: await drawThrough(latched.sample.header.coverageTick) };
        } catch (error) {
          throw new Error(`${error.message} (aim ${JSON.stringify(aim)}, denials ${JSON.stringify(denials)})`, { cause: error });
        } finally {
          unsubscribe();
          laneDomEvent(flightKeyUpDescriptor(key));
        }
      },
      async detach() {
        // Exercise autonomous draws separately from the two held screenshot submissions.
        const started = await owner.startFlight({ timeScale: 1, coverageTimeoutMs: 1800 });
        if (!(started?.packetReceipt.coverageTick >= lastSubmittedTick)) {
          throw new Error(`The worker did not start independent flight rendering (${decline ?? 'no eligible frame'})`);
        }
        const beforeDetach = current();
        source.close();
        const deadline = performance.now() + 3500;
        while (owner.readyCanvas && performance.now() < deadline) await pause(16);
        if (owner.readyCanvas || decline !== 'packet-source-retired') {
          throw new Error(`Worker kept the surface after source retirement (${decline ?? 'no receipt'})`);
        }
        decline = null;
        const after = await waitFor('ordinary authority after detach', () => {
          const sample = current();
          return sample?.header.coverageTick > beforeDetach.header.coverageTick ? sample : null;
        });
        return { autonomous: started.packetReceipt, after };
      },
      first, before, transport, packetLineTarget, environment, sky,
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
