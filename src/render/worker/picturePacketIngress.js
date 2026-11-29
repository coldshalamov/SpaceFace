import {
  createCommittedCombatFrameReceiver,
  createCommittedCombatFrameView,
  createCommittedCombatPictureHost,
} from '../../runtime/committedCombatFrame.js';
import { FOUNDRY_ARENA_ID, SWARM_DEBRIS_MAX } from '../../data/swarmArenaLayout.js';
import { SWARM_REINFORCE_SURGE_MAX, SWARM_RULESET } from '../../data/swarmMode.js';
import { ADVENTURE_PLACE_PICTURE_LIMIT } from '../../runtime/adventurePlacePicture.js';
import { ADVENTURE_SPECTRUM_RESERVE_LIMIT, adventureSpectrumRecipe } from '../../runtime/adventureSpectrumRecipes.js';

const wallNowMs = () => performance.timeOrigin + performance.now();
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const sourceRetirementReasons = new Set([
  'admission-changed', 'detached', 'epoch-changed', 'lifecycle-changed', 'message-error', 'post-failed', 'shutdown',
]);

function freezePlan(plan) {
  // The port already gives this worker a private structured clone.
  if (plan && typeof plan === 'object' && !Object.isFrozen(plan)) {
    Object.freeze(plan);
    for (const child of Object.values(plan)) freezePlan(child);
  }
  return plan;
}

function validPlacePicture(picture) {
  if (picture?.status === 'unavailable') return typeof picture.reason === 'string' && picture.reason.length <= 256;
  return picture?.status === 'ready' && Array.isArray(picture.places) && picture.places.length <= ADVENTURE_PLACE_PICTURE_LIMIT
    && picture.places.every(place => positiveInteger(place?.id) && (place.source === 'dressing'
      || (place.source === 'entity' && positiveInteger(place.occupantGeneration)))
      && (place.type === 'fx' || place.type === 'prop') && Number.isFinite(place.pos?.x) && Number.isFinite(place.pos?.z)
      && Number.isFinite(place.rot) && Number.isFinite(place.radius) && place.radius > 0 && place.data && typeof place.data === 'object');
}

function validLedgerRow(row) {
  return positiveInteger(row?.id) && row.alive === true && Number.isFinite(row.pos?.x)
    && Number.isFinite(row.pos?.z) && Number.isFinite(row.vel?.x) && Number.isFinite(row.vel?.z)
    && Number.isFinite(row.rot) && Number.isFinite(row.radius) && row.radius > 0 && row.data && typeof row.data === 'object';
}

function readLedgerUpdate(update, previous, rowsKey) {
  if (update === undefined) return previous ?? null;
  if (update?.status === 'unavailable') {
    return typeof update.reason === 'string' && update.reason.length <= 256 ? freezePlan(update) : null;
  }
  if (update?.status === 'ready') {
    const rows = update[rowsKey];
    return Array.isArray(rows) && rows.length <= 4096 && rows.every(validLedgerRow) ? freezePlan(update) : null;
  }
  const old = previous?.[rowsKey];
  if (update?.status !== 'delta' || previous?.status !== 'ready' || !Array.isArray(update.updates)
    || update.updates.length > old.length) return null;
  if (update.updates.length === 0) return previous;
  const rows = old.slice();
  const seen = new Set();
  for (const changed of update.updates) {
    if (!Array.isArray(changed) || changed.length !== 2) return null;
    const [index, row] = changed;
    if (!Number.isSafeInteger(index) || index < 0 || index >= rows.length || seen.has(index)
      || !validLedgerRow(row) || row.id !== old[index].id) return null;
    seen.add(index);
    rows[index] = freezePlan(row);
  }
  return Object.freeze({ status: 'ready', [rowsKey]: Object.freeze(rows) });
}

export function createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, invalidate, sourceToken, observeOpening) {
  const view = createCommittedCombatFrameView();
  const receiver = createCommittedCombatFrameReceiver(view, () => admissionGeneration, () => lifecycleGeneration);
  const picture = createCommittedCombatPictureHost();
  let acceptsTransfers = sourceToken == null;
  let stagedCredit = null;
  let discardedTransfer = null;
  let sourceEpoch = null;
  let heldOpeningSource = false;
  let latestPlan = null;
  let previousPlan = null;
  let latestFoundryStreamHint = null;
  let waitingForWavePlan = null;
  let latestAdventure = null;
  let previousAdventure = null;
  let waitingForAdventure = null;
  let observedRejectedPlan = false;
  let observedAcceptedPlan = false;

  function returnCredit(credit) {
    if (credit) port.postMessage({ ...credit, kind: 'combatDrawCredit' }, [credit.buffer]);
  }

  function acceptWavePlan(data) {
    const { token, epoch, coverageTick, playerId, playerGeneration, arenaId, sectorId, seed, runToken, wave, plan,
      terrainStock = [] } = data;
    const wrongSource = latestAdventure || sourceEpoch === null || token !== sourceToken || epoch !== sourceEpoch
      || data.admissionGeneration !== admissionGeneration || data.lifecycleGeneration !== lifecycleGeneration;
    const invalidPlan = !Number.isSafeInteger(coverageTick) || coverageTick < 0
      || !positiveInteger(playerId) || !positiveInteger(playerGeneration) || !positiveInteger(runToken) || !positiveInteger(wave)
      || arenaId !== FOUNDRY_ARENA_ID || typeof sectorId !== 'string' || !sectorId || !Number.isSafeInteger(seed)
      || plan?.mode !== SWARM_RULESET || plan.ok === false || !Array.isArray(plan.schedule)
      || !positiveInteger(plan.swarm?.concurrent) || !positiveInteger(plan.swarm?.spawnCap)
      || !Array.isArray(terrainStock) || terrainStock.length > SWARM_DEBRIS_MAX
      || terrainStock.some(row => typeof row?.placeId !== 'string' || !positiveInteger(row.refillLimit)
        || row.refillLimit > SWARM_DEBRIS_MAX);
    const wrongOrder = latestPlan && (runToken !== latestPlan.runToken || wave <= latestPlan.wave
      || coverageTick <= latestPlan.coverageTick);
    const reason = wrongSource ? 'source' : invalidPlan ? 'plan' : wrongOrder ? 'order' : null;
    if (observeOpening && (reason ? !observedRejectedPlan : !observedAcceptedPlan)) {
      if (reason) observedRejectedPlan = true;
      else observedAcceptedPlan = true;
      observeOpening({ phase: 'wave-plan', reason, token, epoch, admission: data.admissionGeneration,
        lifecycle: data.lifecycleGeneration, sourceEpoch, coverageTick, playerId, playerGeneration, runToken, wave });
    }
    if (reason) return;
    previousPlan = latestPlan;
    latestFoundryStreamHint = null;
    latestPlan = Object.freeze({
      token, epoch, admissionGeneration, lifecycleGeneration, coverageTick,
      playerId, playerGeneration, arenaId, sectorId, seed, runToken, wave,
      plan: freezePlan(plan), terrainStock: freezePlan(terrainStock),
    });
    waitingForWavePlan?.resolve(latestPlan);
    waitingForWavePlan = null;
  }

  function acceptFoundryStreamHint(data) {
    const { token, epoch, coverageTick, revision, runToken, wave, nextStreamIndex, enemyId, batchLimit } = data;
    const plan = latestPlan;
    const prior = latestFoundryStreamHint;
    const withdrawal = enemyId === null && batchLimit === 0;
    if (!plan || sourceEpoch === null || token !== sourceToken || epoch !== sourceEpoch
      || data.admissionGeneration !== admissionGeneration || data.lifecycleGeneration !== lifecycleGeneration
      || runToken !== plan.runToken || wave !== plan.wave
      || !positiveInteger(revision) || !Number.isSafeInteger(coverageTick) || coverageTick < plan.coverageTick
      || !Number.isSafeInteger(nextStreamIndex) || nextStreamIndex < 0
      || (!withdrawal && (typeof enemyId !== 'string' || !Array.isArray(plan.plan.swarm.roster)
        || !plan.plan.swarm.roster.some(entry => entry?.enemyId === enemyId)
        || !positiveInteger(batchLimit) || batchLimit > SWARM_REINFORCE_SURGE_MAX))
      || (prior && (revision <= prior.revision || coverageTick < prior.coverageTick
        || nextStreamIndex < prior.nextStreamIndex))) return;
    latestFoundryStreamHint = Object.freeze({ runToken, wave, coverageTick, revision, nextStreamIndex, enemyId, batchLimit });
  }

  function acceptAdventureScene(data) {
    const { token, epoch, revision, coverageTick, playerId, playerGeneration, sectorId, enterSerial, seed,
      targetId = null, playerMaxSpeed = null,
      frameOrigin, frameOriginSeq, requiredPlaces, pendingSpectrumRecipeKeys } = data;
    const inheritsPayload = data.placePicture === undefined || data.fieldPicture === undefined || data.farPicture === undefined
      || data.fieldPicture?.status === 'delta' || data.farPicture?.status === 'delta';
    if (latestPlan || sourceEpoch === null || token !== sourceToken || epoch !== sourceEpoch
      || data.admissionGeneration !== admissionGeneration || data.lifecycleGeneration !== lifecycleGeneration
      || !positiveInteger(revision) || !Number.isSafeInteger(coverageTick) || coverageTick < 0
      || !positiveInteger(playerId) || !positiveInteger(playerGeneration)
      || (targetId != null && !positiveInteger(targetId))
      || (playerMaxSpeed != null && !(Number.isFinite(playerMaxSpeed) && playerMaxSpeed > 0))
      || typeof sectorId !== 'string' || !sectorId || !Number.isSafeInteger(seed)
      || !Number.isSafeInteger(enterSerial) || enterSerial < 0
      || !Number.isFinite(frameOrigin?.x) || !Number.isFinite(frameOrigin?.z)
      || !Number.isSafeInteger(frameOriginSeq) || frameOriginSeq < 0
      || !Array.isArray(requiredPlaces) || requiredPlaces.length > 4096
      || requiredPlaces.some(row => !positiveInteger(row?.id) || !positiveInteger(row.occupantGeneration))
      || (pendingSpectrumRecipeKeys !== undefined
        && (!Array.isArray(pendingSpectrumRecipeKeys) || pendingSpectrumRecipeKeys.length > ADVENTURE_SPECTRUM_RESERVE_LIMIT
          || pendingSpectrumRecipeKeys.some((key, index, keys) => !positiveInteger(key)
            || keys.indexOf(key) !== index || adventureSpectrumRecipe(key)?.data.sectorId !== sectorId)))
      || (inheritsPayload && data.previousRevision !== latestAdventure?.revision)
      || (latestAdventure && (sectorId !== latestAdventure.sectorId || enterSerial !== latestAdventure.enterSerial
        || seed !== latestAdventure.seed || playerId !== latestAdventure.playerId
        || playerGeneration !== latestAdventure.playerGeneration || coverageTick < latestAdventure.coverageTick
        || revision <= latestAdventure.revision
        || frameOriginSeq < latestAdventure.frameOriginSeq))) return;
    if (data.placePicture !== undefined && !validPlacePicture(data.placePicture)) return;
    const placePicture = data.placePicture === undefined ? latestAdventure?.placePicture : freezePlan(data.placePicture);
    const fieldPicture = readLedgerUpdate(data.fieldPicture, latestAdventure?.fieldPicture, 'rocks');
    const farPicture = readLedgerUpdate(data.farPicture, latestAdventure?.farPicture, 'actors');
    if (!placePicture || !fieldPicture || !farPicture) return;
    previousAdventure = latestAdventure;
    latestAdventure = Object.freeze({
      token, epoch, revision, admissionGeneration, lifecycleGeneration, coverageTick,
      playerId, playerGeneration, targetId, playerMaxSpeed, sectorId, enterSerial, seed, frameOriginSeq,
      frameOrigin: Object.freeze({ x: frameOrigin.x, z: frameOrigin.z }),
      requiredPlaces: Object.freeze(requiredPlaces.map(({ id, occupantGeneration }) => Object.freeze({ id, occupantGeneration }))),
      placePicture, fieldPicture, farPicture,
      ...(pendingSpectrumRecipeKeys?.length ? { pendingSpectrumRecipeKeys: Object.freeze(pendingSpectrumRecipeKeys.slice()) } : null),
    });
    waitingForAdventure?.resolve(latestAdventure);
    waitingForAdventure = null;
  }

  function planFor(observation, actors) {
    if (!latestPlan || observation.epoch !== sourceEpoch) return null;
    const bound = observation.coverageTick >= latestPlan.coverageTick ? latestPlan : previousPlan;
    if (!bound || observation.coverageTick < bound.coverageTick || bound.playerId !== observation.playerId
      || !actors.owns(bound.playerId, bound.playerGeneration)) return null;
    // Shared memory may publish the new room before its port message runs.
    // The installed plates identify the exact wave in the selected sample.
    let sawPlate = false;
    for (const actor of actors.entities) {
      if (actor.data.roomKind !== 'plate') continue;
      if (actor.data.roomWave !== bound.wave) return null;
      sawPlate = true;
    }
    return sawPlate ? bound : null;
  }

  function adventureDescriptor(frame) {
    if (!latestAdventure || frame.epoch !== sourceEpoch) return null;
    const revision = frame.adventureSceneRevision;
    const bound = latestAdventure.revision === revision ? latestAdventure : previousAdventure;
    return bound && bound.revision === revision && frame.coverageTick >= bound.coverageTick
      && bound.playerId === frame.playerId ? bound : null;
  }

  function adventureSceneFor(observation, actors) {
    const bound = adventureDescriptor(observation);
    if (!bound
      || !actors.owns(bound.playerId, bound.playerGeneration)
      || !bound.requiredPlaces.every(({ id, occupantGeneration }) => actors.byId.get(id)?.type === 'station'
        && actors.owns(id, occupantGeneration))) return null;
    return bound;
  }

  port.onmessage = ({ data }) => {
    try {
      if (data?.kind === 'combatPictureSource' && sourceToken != null && data.token === sourceToken) {
        if (data.status === 'attached' && sourceEpoch === null && positiveInteger(data.epoch)
          && data.admissionGeneration === admissionGeneration && data.lifecycleGeneration === lifecycleGeneration) {
          sourceEpoch = data.epoch;
          heldOpeningSource = data.opening === true;
          observeOpening?.({ phase: 'attached', token: data.token, epoch: data.epoch, transport: data.transport });
        }
        if (data.status === 'rejected') invalidate('packet-source-rejected');
        if (data.status === 'retired') invalidate(sourceRetirementReasons.has(data.reason)
          ? `packet-source-${data.reason}` : 'packet-source-retired');
        return;
      }
      if (data?.kind === 'combatPictureWavePlan') return acceptWavePlan(data);
      if (data?.kind === 'combatPictureFoundryStream') return acceptFoundryStreamHint(data);
      if (data?.kind === 'combatPictureAdventureScene') return acceptAdventureScene(data);
      if (data?.kind === 'combatDrawShared') receiver.bindShared(data);
      if (data?.kind === 'combatDrawPacket') {
        if (!acceptsTransfers && data.buffer instanceof ArrayBuffer) {
          if (data.admissionGeneration !== admissionGeneration || !Number.isSafeInteger(data.epoch) || data.epoch < 1
            || !Number.isSafeInteger(data.sequence) || data.sequence < 1) return returnCredit(data);
          // Leave the sender's one transferable slot occupied during asset preparation.
          // A held opening owns a fixed committed picture. Other sources owe a fresh flight packet.
          const previousCredit = stagedCredit;
          stagedCredit = data;
          return returnCredit(previousCredit);
        }
        if (discardedTransfer && data.buffer instanceof ArrayBuffer
          && (data.epoch < discardedTransfer.epoch
            || (data.epoch === discardedTransfer.epoch && data.sequence <= discardedTransfer.sequence))) {
          return returnCredit(data);
        }
        returnCredit(receiver.acceptTransfer(data));
      }
    } catch {
      invalidate('packet-port-failed');
    }
  };
  port.onmessageerror = () => invalidate('packet-port-failed');

  return {
    waitForWavePlan() {
      if (latestPlan) return Promise.resolve(latestPlan);
      return (waitingForWavePlan ??= Promise.withResolvers()).promise;
    },
    waitForAdventureScene() {
      if (latestAdventure) return Promise.resolve(latestAdventure);
      return (waitingForAdventure ??= Promise.withResolvers()).promise;
    },
    select(sequence, timeScale) {
      acceptsTransfers = true;
      if (stagedCredit) {
        const credit = stagedCredit;
        stagedCredit = null;
        if (heldOpeningSource) returnCredit(receiver.acceptTransfer(credit));
        else {
          discardedTransfer = { epoch: credit.epoch, sequence: credit.sequence };
          returnCredit(credit);
        }
      }
      const frame = receiver.read();
      const shown = view.observation;
      if (!frame) return null;
      const waitingForDescriptor = frame.adventureSceneRevision > 0 && !adventureDescriptor(frame);
      // Shared memory can advance ahead of the ordered descriptor message. Keep
      // the last bound sample intact until its exact successor can be selected.
      if (waitingForDescriptor && (!shown || !adventureDescriptor(shown))) return null;
      if (!waitingForDescriptor && (frame.epoch !== shown?.epoch || frame.sequence !== shown.sequence)
        && !view.applyAccepted(frame, admissionGeneration)) return null;
      view.present(wallNowMs(), timeScale);
      const presentedObservation = view.observation
        ? { ...view.observation, presentedTimeS: view.presentedTimeS }
        : view.observation;
      const observation = picture.begin(presentedObservation, sequence, lifecycleGeneration);
      if (!observation) return null;
      // Recipes borrow the worker-local layers only for synchronous submission.
      const { projectiles, actors, beams, line, acquisition } = view;
      const wavePlan = planFor(observation, actors);
      const hint = latestFoundryStreamHint;
      const foundryStreamHint = hint && wavePlan?.wave === hint.wave && observation.coverageTick >= hint.coverageTick
        ? hint : null;
      return { projectiles, actors, beams, line, acquisition, observation, wavePlan, foundryStreamHint,
        adventureScene: adventureSceneFor(observation, actors) };
    },
    confirm() { return picture.submit(wallNowMs()); },
    dispose() {
      stagedCredit = null;
      latestPlan = previousPlan = null;
      latestFoundryStreamHint = null;
      waitingForWavePlan?.resolve(null);
      waitingForWavePlan = null;
      latestAdventure = previousAdventure = null;
      waitingForAdventure?.resolve(null);
      waitingForAdventure = null;
      try {
        port.onmessage = port.onmessageerror = null;
        port.close();
      } finally {
        receiver.retire(Number.MAX_SAFE_INTEGER);
        view.clear();
        picture.begin(null, 0, lifecycleGeneration);
      }
    },
  };
}
