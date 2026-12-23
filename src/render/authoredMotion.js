import { createStormshiftCollectorMotionDriver } from './stormshiftCollectorMotion.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { createOrchardVisualDriver } from './anvilOrchardVisuals.js';
// LAST_ARGUMENT_INTEGRATION_V1
import { isLastArgument } from '../data/lastArgumentBody.js';
import { createLastArgumentVisualDriver } from './lastArgumentVisuals.js';
import { dedupWarn, noteLaneFault } from '../core/warnDedup.js';
import { isLatchActor, createLatchNineVisualDriver } from './latchNineVisuals.js';
import { isTallyThreeAssessor, createTallyThreeVisualDriver } from './tallyThreeVisuals.js';
import { isRedKiteCourier, createRedKiteVisualDriver } from './redKiteVisuals.js';
import { isSableVennWorkshop, createSableVennVisualDriver } from './sableVennVisuals.js';
import { isIlexArkEntity } from '../data/ilexArkBody.js';
import { createIlexArkVisualDriver } from './ilexArkVisuals.js';
import { isKilnbackEntity, createKilnbackVisualDriver } from './kilnbackVisuals.js';
import { isScissorwakeEntity } from '../data/scissorwakeBody.js';
import { createScissorwakeVisualDriver } from './scissorwakeVisuals.js';
import { isTowlineCrewEntity } from '../data/towlineTableBodies.js';
import { createTowlineTableVisualDriver } from './towlineTableVisuals.js';
import { isBorrowedVoiceRing, isBorrowedVoiceRecorder } from '../data/borrowedVoiceBody.js';
import { createBorrowedVoiceVisualDriver } from './borrowedVoiceVisuals.js';
import { isPalletJackEntity } from '../data/palletJackBody.js';
import { isMothlightTender, isMothlightLamp } from '../data/mothlightBody.js';
import { createPalletJackVisualDriver } from './palletJackVisuals.js';
import { createMothlightVisualDriver } from './mothlightVisuals.js';
import { createSecondRinseVisualDriver, isSecondRinse } from './secondRinseVisuals.js';
import { ceresWorkfleetRole, createCeresWorkfleetMotionDriver, createCeresWorkfleetPropulsionDriver } from './ceresWorkfleetVisuals.js';
import { SWARM_SPAWN_CAP } from '../data/swarmMode.js';
import {
  doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell,
} from '../runtime/requiredCombatOutcomes.js';
// Authored-motion driver (ANI-00): connects a bound motion bank to sim time and gameplay events.
//
// The contracts layer (motionBank.js) stays simulation-free; this module is the ship-side glue:
//   • attachAuthoredMotionDriver mounts per-frame + per-event surfaces on the ship root, beside
//     the damage/drive drivers the renderer already calls.
//   • installAuthoredMotionBus subscribes to gameplay events once per renderer and dispatches them
//     to the owning entity's controllers. Acceptance is strict: a scan pulse must carry the
//     scanner-owned source field and a monotonically increasing sequence, so a replayed or
//     foreign 'scan:pulse' cannot retrigger the dish.
//
// LOD rebind needs no code path of its own: bindAuthoredMotion holds every same-named pivot in
// the instance (one per mounted LOD file) and parks invisible subtrees at rest, so a level swap
// is just a visibility flip on an already-bound node.

import { bindAuthoredMotion, bindAuthoredMotionSteps, compileIndexedMotion, instantiateMotion, hasBoundRigidMotionNode } from '../contracts/motionBank.js';
import { primeMotionTravelPad } from './visualCullRadius.js';

const ACCEPTED_SCAN_SOURCE = 'player-scanner';

// entityId -> Set<controller>. entity.id is the durable join key the scanner payload carries.
const registry = new Map();
const registeredDoctrineLives = new WeakMap();
const flushPendingDoctrineByState = new WeakMap();
const VERIFIED_MOTION_BANKS = new WeakMap();
const ATTESTED_MOTION_CONTROLLERS = new WeakMap();

function freezeMotionDocument(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeMotionDocument(child);
  return Object.freeze(value);
}

// A persistently-throwing controller on a hot event (scan:pulse, killed,
// m:event) used to warn per dispatch for the session's life — warn rate ==
// event rate. First few faults per key log verbatim; the storm folds into a
// suppressed count re-summarized on a >=1 s heartbeat. The key set is bounded
// (entity churn over a very long session could still grow it) by a cap reset.
const AUTHORED_WARN_VERBATIM = 8;
const AUTHORED_WARN_CAP = 512;
const authoredWarnLog = new Map();

function noteAuthoredWarn(key, message, error) {
  const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now();
  let entry = authoredWarnLog.get(key);
  if (!entry) {
    if (authoredWarnLog.size >= AUTHORED_WARN_CAP) {
      // Oldest-row evict, not clear(): a cap-hit wipe re-armed every storming
      // key's verbatim budget at once (a burst landing mid-storm) and erased
      // accrued suppressed counts before the heartbeat could report them.
      const oldest = authoredWarnLog.keys().next();
      if (!oldest.done) authoredWarnLog.delete(oldest.value);
    }
    entry = { logged: 0, suppressed: 0, lastWarnAt: -Infinity };
    authoredWarnLog.set(key, entry);
  }
  if (entry.logged < AUTHORED_WARN_VERBATIM) {
    entry.logged += 1;
    console.warn(message, error);
    return;
  }
  entry.suppressed += 1;
  if (now - entry.lastWarnAt >= 1000) {
    entry.lastWarnAt = now;
    console.warn(`${message} — ${entry.suppressed} further rejection(s) suppressed; latest:`, error);
    entry.suppressed = 0;
  }
}

export function registerAuthoredMotionController(entityId, controller) {
  if (entityId == null || !controller) return;
  let set = registry.get(entityId);
  if (!set) {
    set = new Set();
    registry.set(entityId, set);
  }
  set.add(controller);
}

export function unregisterAuthoredMotionController(entityId, controller) {
  const set = registry.get(entityId);
  if (!set) return;
  set.delete(controller);
  if (!set.size) registry.delete(entityId);
}

export function authoredMotionControllersFor(entityId) {
  const set = registry.get(entityId);
  return set ? [...set] : [];
}

export function authoredMotionRegistrySize() {
  return registry.size;
}

export function authoredMotionControllersForRig(rigId) {
  const out = [];
  for (const set of registry.values()) {
    for (const controller of set) {
      if (controller.rigId === rigId) out.push(controller);
    }
  }
  return out;
}

/**
 * Bind one bank per bound pivot root and attach the composite driver to the ship root.
 *
 * Returns a detach callback for the render-package dispose path (a package generation swap or a
 * ship rebuild must not leak entity-keyed controller registrations).
 */
export function attachAuthoredMotionDriver(root, entity, controllers) {
  const steps = attachAuthoredMotionDriverSteps(root, entity, controllers);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Steps twin: each driver construction pays an O(subtree) named-node traverse —
// yields between them pace the attach across the composed-build's own budget.
export function* attachAuthoredMotionDriverSteps(root, entity, controllers) {
  let entityId = entity && entity.id;
  const live = (controllers || []).filter(Boolean);
  const workfleetRole=ceresWorkfleetRole(entity);
  const workfleet=!!workfleetRole;
  const latch=isLatchActor(entity);
  const tally=isTallyThreeAssessor(entity);
  const redKite=isRedKiteCourier(entity);
  const sable=isSableVennWorkshop(entity);
  const ilex=isIlexArkEntity(entity);
  const kilnback=isKilnbackEntity(entity);
  const scissorwake=isScissorwakeEntity(entity);
  const towline=isTowlineCrewEntity(entity);
  const borrowedVoice=isBorrowedVoiceRing(entity)||isBorrowedVoiceRecorder(entity);
  const palletJack=isPalletJackEntity(entity),mothlight=isMothlightTender(entity)||isMothlightLamp(entity);
  const hasp=isSecondRinse(entity);
  const orchard=isOrchardFrame(entity);
  const lastArgument=isLastArgument(entity);
  if (!root || (!live.length && !workfleet && !latch && !tally && !redKite && !sable && !ilex && !kilnback && !scissorwake && !towline && !borrowedVoice && !palletJack && !mothlight && !hasp && !orchard && !lastArgument)) return null;
  // Abandon bank: a suspended attach (generator .return() mid-yield) used to
  // leak every driver already constructed — the detach closure does not exist
  // yet, so nothing owns their disposes. A normal completion transfers the
  // bank to detach below; an abandoned run disposes it in the finally.
  let tallyDriver=null,redKiteDriver=null,sableDriver=null,ilexDriver=null,kilnbackDriver=null,
    scissorwakeDriver=null,towlineDriver=null,borrowedVoiceDriver=null,palletJackDriver=null,
    mothlightDriver=null,propulsion=null,haspDriver=null,orchardDriver=null,lastArgumentDriver=null;
  const driverBank=[];
  const bankDriver=(flag,create)=>{
    const driver=flag?create(root,entity):null;
    if(driver)driverBank.push(driver);
    return driver;
  };
  let bankTransferred=false;
  // Hoisted so the finally can see a post-activation abandon: detach's
  // teardown grammar owns the registry/userData rollback the raw bank
  // dispose below cannot reach. Both bindings live in the try below.
  let registered=false,detach=null;
  try {
  tallyDriver=bankDriver(tally,createTallyThreeVisualDriver);
  yield;
  redKiteDriver=bankDriver(redKite,createRedKiteVisualDriver);
  yield;
  sableDriver=bankDriver(sable,createSableVennVisualDriver);
  yield;
  ilexDriver=bankDriver(ilex,createIlexArkVisualDriver);
  yield;
  kilnbackDriver=bankDriver(kilnback,createKilnbackVisualDriver);
  yield;
  scissorwakeDriver=bankDriver(scissorwake,createScissorwakeVisualDriver);
  yield;
  towlineDriver=bankDriver(towline,createTowlineTableVisualDriver);
  yield;
  borrowedVoiceDriver=bankDriver(borrowedVoice,createBorrowedVoiceVisualDriver);
  yield;
  palletJackDriver=bankDriver(palletJack,createPalletJackVisualDriver);
  yield;
  mothlightDriver=bankDriver(mothlight,createMothlightVisualDriver);
  yield;
  lastArgumentDriver=bankDriver(lastArgument,createLastArgumentVisualDriver);
  yield;
  haspDriver=bankDriver(hasp,createSecondRinseVisualDriver);
  yield;
  orchardDriver=bankDriver(orchard,createOrchardVisualDriver);
  yield;
  const updateWorkfleet=workfleet?createCeresWorkfleetMotionDriver(root,entity):null;
  propulsion=bankDriver(workfleet||latch,workfleet?createCeresWorkfleetPropulsionDriver:createLatchNineVisualDriver);
  const priorDriveUpdate=root.userData.updateDriveState;
  const updatePropulsion=propulsion ? function updateCeresPropulsion(liveEntity,simNow) {
    priorDriveUpdate?.(liveEntity,simNow);
    propulsion.update(liveEntity);
  } : null;
  if(updatePropulsion)root.userData.updateDriveState=updatePropulsion;
  const updatePhysical = workfleet || latch ? (liveEntity, a11y) => {
    updateWorkfleet?.(liveEntity);
    propulsion?.update(liveEntity, a11y);
  } : null;
  if (updatePhysical) root.userData.updateCeresPhysicalState = updatePhysical;
  const updateOrchardPhysical = orchardDriver ? (liveEntity, state) => orchardDriver.update(liveEntity, 0, null, state) : null;
  if (updateOrchardPhysical) root.userData.updateOrchardPhysicalState = updateOrchardPhysical;
  const rebindOrchardPhysical = orchardDriver ? (liveEntity, state) => {
    const next = orchardDriver.rebind(liveEntity, state);
    if (!next) return false;
    const index = driverBank.indexOf(orchardDriver);
    if (index >= 0) driverBank[index] = next;
    orchardDriver = next;
    if (registered && entityId !== liveEntity.id) {
      const prior = registry.get(entityId);
      if (prior) {
        for (const controller of live) prior.delete(controller);
        if (!prior.size) registry.delete(entityId);
      }
      let current = registry.get(liveEntity.id);
      if (!current) registry.set(liveEntity.id, (current = new Set()));
      for (const controller of live) current.add(controller);
    }
    entityId = liveEntity.id;
    return true;
  } : null;
  if (rebindOrchardPhysical) root.userData.rebindOrchardPhysicalState = rebindOrchardPhysical;

  // A hidden appearance candidate owns controllers, but cannot steal the retained body's
  // event registration before its GPU/publication gate succeeds. Ordinary builds bind now.
  const aliasKeys = [];
  let retired = false;
  const unregister = () => {
    if (!registered) return;
    for (const key of [entityId, ...aliasKeys]) {
      const set = registry.get(key);
      for (const controller of live) set?.delete(controller);
      if (set && !set.size) registry.delete(key);
    }
    for (const controller of live) registeredDoctrineLives.delete(controller);
    aliasKeys.length = 0;
    registered = false;
  };
  const activate = (liveEntity = entity) => {
    if (registered || retired) {
      // A retired controller's decline is permanent — the deferred-activate
      // walk surfaces it as a lane fault rather than silently never running.
      if (retired) root.userData.__authoredMotionDeclined = true;
      return false;
    }
    if (propulsion && !propulsion.activate(liveEntity)) {
      root.userData.__authoredMotionDeclined = true;
      return false;
    }
    entityId = liveEntity?.id ?? entityId;
    registered = true;
    registry.set(entityId, new Set(live));
    for (const controller of live) registeredDoctrineLives.set(controller, liveEntity?.occupantGeneration);
    for (const key of [liveEntity?.data?.siteId, liveEntity?.data?.siteBeacon]) {
      if (key == null) continue;
      const alias = `site:${key}`;
      let set = registry.get(alias);
      if (!set) registry.set(alias, (set = new Set()));
      for (const controller of live) set.add(controller);
      aliasKeys.push(alias);
    }
    return true;
  };
  // Establish rollback before the first registration/hook yield. A caller can
  // abandon this generator at any suspension, including deferred activation.
  detach = function detachAuthoredMotionDriver(state = null) {
    if (retired) return;
    retired = true;
    if (root.userData.updateCeresPhysicalState === updatePhysical) delete root.userData.updateCeresPhysicalState;
    if (root.userData.updateOrchardPhysicalState === updateOrchardPhysical) delete root.userData.updateOrchardPhysicalState;
    if (root.userData.rebindOrchardPhysicalState === rebindOrchardPhysical) delete root.userData.rebindOrchardPhysicalState;
    // Per-driver fencing: one throwing driver must not skip the remaining
    // disposes or the unregister pass below — controllers would stay
    // registered for a dead entity forever.
    const detachDriver = (driver) => {
      if (!driver) return;
      try { driver.dispose(); }
      catch (error) {
        noteLaneFault(state, 'teardown.authoredMotion.driverDispose');
        dedupWarn('authoredMotion:driverDispose', '[authoredMotion] driver dispose failed', error);
      }
    };
    detachDriver(propulsion);
    detachDriver(tallyDriver);
    detachDriver(redKiteDriver);
    detachDriver(ilexDriver);
    detachDriver(kilnbackDriver);
    detachDriver(scissorwakeDriver);
    detachDriver(towlineDriver);
    detachDriver(borrowedVoiceDriver);
    detachDriver(palletJackDriver);
    detachDriver(mothlightDriver);
    detachDriver(lastArgumentDriver);
    detachDriver(haspDriver);
    detachDriver(orchardDriver);
    detachDriver(sableDriver);
    if(updatePropulsion && root.userData.updateDriveState===updatePropulsion) {
      if(priorDriveUpdate)root.userData.updateDriveState=priorDriveUpdate;
      else delete root.userData.updateDriveState;
    }
    unregister();
    if (root.userData.authoredMotionControllers === live) {
      delete root.userData.authoredMotionControllers;
      delete root.userData.updateAuthoredMotion;
      delete root.userData.authoredMotionEvent;
      delete root.userData.authoredMotionPadSpec;
      delete root.userData.__authoredMotionPad;
      delete root.userData.resetAuthoredMotionForReuse;
    }
    if (root.userData.activateAuthoredMotionRegistration === activate) {
      delete root.userData.activateAuthoredMotionRegistration;
    }
    if (root.userData.detachAuthoredMotion === detach) {
      delete root.userData.detachAuthoredMotion;
    }
  };

  yield;
  if (entity?.deferAuthoredMotionRegistration !== true) activate();
  yield;
  root.userData.activateAuthoredMotionRegistration = activate;
  root.userData.authoredMotionControllers = live;
  // Max authored travel each bound pivot can impart, per binding — the cull envelope folds
  // this in lazily (world-space subtree radius at first query, post-fit) so an animated arm
  // can't draw beyond the committed bounds it was measured at rest.
  const motionPadSpec = [];
  for (const controller of live) {
    const spec = controller.motionPadSpec;
    if (Array.isArray(spec)) motionPadSpec.push(...spec);
  }
  if(latch&&propulsion?.motionPadSpec)motionPadSpec.push(...propulsion.motionPadSpec);
  if(orchardDriver?.motionPadSpec)motionPadSpec.push(...orchardDriver.motionPadSpec);
  if (motionPadSpec.length) root.userData.authoredMotionPadSpec = motionPadSpec;
  else delete root.userData.authoredMotionPadSpec;
  delete root.userData.__authoredMotionPad;
  // A graft landing on an already-mounted row would otherwise pay the pad's
  // first-mint subtree walk inside the next cull consult. Its own yield keeps
  // the O(subtree) mint off the attach leg's frame.
  if (motionPadSpec.length) {
    yield;
    primeMotionTravelPad(root);
  }
  // Ambient/attach clips arm on the first update so their anchor lands on the real clock.
  const updateStormshiftCollector = createStormshiftCollectorMotionDriver(entity, live);
  let attachFired = false;
  if (!driverBank.length && !updateStormshiftCollector
      && live.every(controller => typeof controller.resetForNewLife === 'function')) {
    root.userData.resetAuthoredMotionForReuse = () => {
      if (retired) return false;
      unregister();
      attachFired = false;
      return live.every(controller => controller.resetForNewLife() === true);
    };
  }
  root.userData.updateAuthoredMotion = function updateAuthoredMotion(liveEntity, simNow, a11y, state = null) {
    if (!attachFired) {
      attachFired = true;
      for (const controller of live) controller.handleEvent?.('authoredMotion:attach', {}, simNow);
    }
    if (registered && state) flushPendingDoctrineByState.get(state)?.(liveEntity, live);
    updateStormshiftCollector?.(liveEntity, simNow);
    for (const controller of live) controller.update(simNow, a11y);
    updatePhysical?.(liveEntity, a11y);
    tallyDriver?.update(liveEntity, simNow, a11y, state);
    redKiteDriver?.update(liveEntity, simNow, a11y, state);
    ilexDriver?.update(liveEntity, simNow, a11y, state);
    kilnbackDriver?.update(liveEntity, simNow, a11y, state);
    borrowedVoiceDriver?.update(liveEntity, simNow, a11y, state);
    palletJackDriver?.update(liveEntity, simNow, a11y, state);
    mothlightDriver?.update(liveEntity, simNow, a11y, state);
    lastArgumentDriver?.update(liveEntity, simNow, a11y, state);
    haspDriver?.update(liveEntity, simNow, a11y, state);
    orchardDriver?.update(liveEntity, simNow, a11y, state);
    scissorwakeDriver?.update(liveEntity, simNow, a11y, state);
    towlineDriver?.update(liveEntity, simNow, a11y, state);
    sableDriver?.update(liveEntity, simNow, a11y, state);

  };
  root.userData.authoredMotionEvent = function authoredMotionEvent(type, payload, simNow) {
    for (const controller of live) controller.handleEvent?.(type, payload, simNow);
  };
  // Named after the same userData-callback convention disposeObject already dispatches
  // (disposeWorldSitePresentation, releaseAuthoredAssetResidency, ...).
  root.userData.detachAuthoredMotion = detach;

  // detach owns driver disposal from here — any abandon before this line
  // falls to the finally bank below; nothing yields after it.
  bankTransferred = true;
  return detach;
  } finally {
    if (!bankTransferred) {
      // detach also rolls back pre-activation root hooks. Earlier construction
      // yields have only the driver bank; never dispose the same bank twice.
      if (typeof detach === 'function') {
        try { detach(); }
        catch (error) { dedupWarn('authoredMotion:abandonDetach', '[authoredMotion] abandon detach failed', error); }
      } else {
        for (const driver of driverBank) {
          try { driver?.dispose?.(); }
          catch (error) { dedupWarn('authoredMotion:driverDispose', '[authoredMotion] driver dispose failed', error); }
        }
      }
    }
  }
}

/**
 * Wire gameplay events to bound controllers. Called once with the session bus, next to the other
 * motion-system bindEvents calls. `clock` supplies the authored-motion clock second for event
 * payloads that carry no simTime of their own (mining events don't); `simClock` supplies raw
 * simTime so simTime-carrying payloads can be translated onto the authored clock — the two run
 * in the same units while the sim advances but diverge whenever the dock freeze pins simTime.
 * Returns an unbind function.
 */
export function installAuthoredMotionBus(bus, { clock, simClock, playerEntityId, entityForStationId, meshLifeForId, state } = {}) {
  if (!bus || typeof bus.on !== 'function') return null;
  const playerId = () => (typeof playerEntityId === 'function' ? playerEntityId() : null);
  const simNow = () => (typeof clock === 'function' ? Number(clock()) || 0 : 0);
  const presentedTime = () => (typeof simClock === 'function' ? Number(simClock()) : null);
  // A tick may arrive ahead of the displayed hull. Keep its offset from the
  // selected game time when translating it to the continuous dock/flight phase.
  const anchorS = (payload) => {
    const at = simNow();
    if (!Number.isFinite(payload?.simTime)) return at;
    const presented = presentedTime();
    return Number.isFinite(presented) ? at + (payload.simTime - presented) : at;
  };
  // Returns the number of controllers that accepted — callers can fall back to a fanout
  // when the addressed entity carries no banked rig (an unbanked hornet swallows the verb).
  const dispatch = (type, entityId, payload, accept, anchor) => {
    if (entityId == null) return 0;
    const eventAnchor = anchor ?? anchorS(payload);
    let hits = 0;
    for (const controller of authoredMotionControllersFor(entityId)) {
      if (!accept(controller)) continue;
      try {
        controller.handleEvent?.(type, payload, eventAnchor);
        hits += 1;
      } catch (error) {
        noteAuthoredWarn(`dispatch:${type}:${entityId}`, `[authoredMotion] ${type} rejected by controller`, error);
      }
    }
    return hits;
  };
  const onScanPulse = (payload) => {
    if (!payload || payload.source !== ACCEPTED_SCAN_SOURCE) return;
    dispatch('scan:pulse', payload.scannerId, payload, () => true);
  };
  // ANI-02: the mining head only deploys for cutter verbs — repair/transfer locks use other
  // tools, and salvage-pickup yields must never jab a parked head.
  const CUTTER_VERBS = new Set(['extract', 'cut']);
  const isCutterVerb = (payload) => CUTTER_VERBS.has(payload && payload.verb);
  const deployed = (controller) => controller.clipActive?.('deploy') || controller.clipActive?.('bite')
    || controllerJawOpen(controller);
  const onMiningStart = (payload) => {
    if (!isCutterVerb(payload)) return;
    dispatch('mining:start', payload.minerId, payload, (c) => !deployed(c));
  };
  const onMiningYield = (payload) => {
    dispatch('mining:yield', payload.minerId, payload, deployed);
  };
  const onMiningStop = (payload) => {
    dispatch('mining:stop', payload.minerId, payload, deployed);
  };
  const onBeamDenied = (payload) => {
    if (!isCutterVerb(payload)) return;
    dispatch('beam:denied', payload.minerId, payload, deployed);
  };
  // ANI-03: the massline winch pays out when its owner attaches a tether or deploys a snare,
  // reacts on snap catch, winds on reel pumps, and slack-releases on release/denial. Events
  // that name the winch owner route by actorId/sourceId; player-side telemetry events carry
  // only targetId (the tug actor is implicit — the player ship is entity 0), so they route to
  // PLAYER_ENTITY_ID and no-op on entities that never bound a winch bank.
  const PLAYER_ENTITY_ID = 0;
  const lineDeployed = (controller) =>
    controller.clipActive?.('payout') || controller.clipActive?.('catch') || controller.clipActive?.('reel');
  const onTetherAttached = (payload) => {
    dispatch('tether:attached', payload && payload.actorId, payload, (c) => !lineDeployed(c));
  };
  const onSnareDeployed = (payload) => {
    dispatch('massline:snareDeployed', payload && payload.sourceId, payload, (c) => !lineDeployed(c));
  };
  const onSnapCatch = (payload) => {
    dispatch('tether:snapCatch', PLAYER_ENTITY_ID, payload, lineDeployed);
  };
  const onReelPump = (payload) => {
    dispatch('tether:reelPump', PLAYER_ENTITY_ID, payload, lineDeployed);
  };
  const onTetherReleased = (payload) => {
    dispatch('tether:released', PLAYER_ENTITY_ID, payload, lineDeployed);
  };
  const onSnareEnded = (payload) => {
    dispatch('massline:snareEnded', PLAYER_ENTITY_ID, payload, lineDeployed);
  };
  const onLatchDenied = (payload) => {
    dispatch('tether:latchDenied', PLAYER_ENTITY_ID, payload, lineDeployed);
  };
  // ANI-21: the yard-tug hook rig answers to load events on the tug that fired the snare —
  // a quiver must not steal the winch's hook/fairlead groups mid-payout or mid-reel.
  const onSnareArmed = (payload) => {
    dispatch('massline:snareArmed', payload && payload.sourceId, payload, (c) => !lineDeployed(c));
  };
  const onTetherStrain = (payload) => {
    dispatch('tether:strain', PLAYER_ENTITY_ID, payload, (c) => !lineDeployed(c));
  };
  // ANI-05: drive iris on the boost lifecycle. stow is gated so a stray boostStop (or a ship that
  // never opened) doesn't replay the retract against an already-parked iris.
  const irisOpen = (controller) => controller.clipActive?.('irisPrime')
    || controller.clipActive?.('irisIgnite');
  const onBoostPreKick = (payload) => {
    dispatch('ship:boostPreKick', payload.shipId, payload, () => true);
  };
  const onBoostStart = (payload) => {
    dispatch('ship:boostStart', payload.shipId, payload, () => true);
  };
  const onBoostStop = (payload) => {
    dispatch('ship:boostStop', payload.shipId, payload, irisOpen);
  };
  // The Mule's blade (tools/blender/forge/ships/mule.py): a dash shoves it out to full reach, a contact drives
  // it back into its rams. The struck cheek sinks further, and a body too heavy to throw bottoms it out.
  const onShipDash = (payload) => {
    dispatch('ship:dash', payload && payload.shipId, payload, () => true);
  };
  const onBladeStruck = (payload) => {
    if (!payload) return;
    const type = payload.stopped ? 'blade:stopped'
      : payload.side > 0 ? 'blade:struckStarboard' : payload.side < 0 ? 'blade:struckPort' : 'blade:struck';
    dispatch(type, payload.shipId, payload, () => true);
  };
  // ANI-06: the repair-pod service arm only unfolds for repair jobs — a refuel never cracks
  // the hatch, and the stow is gated on a deployed arm so a stray completion can't replay it.
  // Service payloads carry no entity id (yard jobs are always the player's) — the renderer
  // supplies the player id via playerEntityId.
  // Arm/cap logical state is tracked in these sets, never on controller.state: both rigs share
  // one bank whose hold-ended clips never leave state.clips, so 'latest' cannot tell arm truth
  // from cap truth and dispatch order on service:completed would make the two gates mutually
  // exclusive. A flag flips on dispatch and clears only when that rig's own stow/settle runs.
  // Flag records carry the job id + the dispatch clock-second the deploy started: a
  // completion/abort for another job must not consume the flag, and a completion landing
  // before the deploy finishes must blend home rather than snap to serviceStow's deployed
  // first key (repairs complete by missing HP — short jobs finish inside the deploy).
  const armJobs = new Map(); // entityId -> { jobId, at }
  const capPeeledAt = new Map(); // entityId -> sim second the peel started
  const SERVICE_GROUPS = ['kestrel_pod_hatch', 'kestrel_pod_arm_shoulder', 'kestrel_pod_arm_elbow'];
  const CAP_GROUPS = ['kestrel_armor_cap'];
  const PEEL_S = 2.6; // armorPeel clip duration — a fix landing mid-peel settles instead.
  const DEPLOY_S = 3.6; // serviceArm clip duration — a completion inside it settles instead.
  const anyActiveClips = (id, groupIds) => authoredMotionControllersFor(id)
    .some((c) => typeof c.hasActiveClipsIn === 'function' && c.hasActiveClipsIn(groupIds));
  const pruneStaleFlags = () => {
    // A flag whose rig runs no clip in its groups is dead — an entity rebuild replaced the
    // controllers under it, and a late completion must not dispatch a stow whose first keys
    // assume a pose that isn't there. A held clip keeps its flag at any age: a peel left
    // unrepaired is still physically up, so pruning by age would re-dispatch it and snap the
    // plate to its rest first key.
    for (const id of [...armJobs.keys()]) if (!anyActiveClips(id, SERVICE_GROUPS)) armJobs.delete(id);
    for (const id of [...capPeeledAt.keys()]) if (!anyActiveClips(id, CAP_GROUPS)) capPeeledAt.delete(id);
  };
  const isRepairJob = (payload) => payload && payload.type === 'repair';
  // Only a completion/abort for the job that started the deploy may consume its flag: the
  // yard emits jobId on all three service events, so a foreign repair-typed emit (instant
  // repairs have no jobId) can no longer fold a live deploy.
  const matchesJob = (rec, payload) => rec.jobId == null
    || (payload != null && payload.jobId === rec.jobId);
  const settleServiceRig = (id, durationS) => {
    // An interrupted deploy mid-flight must not snap to serviceStow's first keys — they
    // assume full extension. Blend the service rig home from its live pose instead.
    for (const controller of authoredMotionControllersFor(id)) {
      try {
        controller.settleGroups?.(durationS, simNow(), SERVICE_GROUPS);
      } catch (error) {
        noteAuthoredWarn(`service-settle:${id}`, '[authoredMotion] service-rig settle rejected', error);
      }
    }
  };
  // ANI-17: the canopy rides the repair lifecycle — it hinges up while the pod arm works
  // and swings shut however the job ends (stow, early settle, or abort). Gated on the
  // canopyOpen clip so an interrupt never replays the rise against a closing canopy.
  const closeCanopy = (id) => {
    dispatch('kestrel:canopyClose', id, null, (c) => c.clipActive?.('canopyOpen'));
  };
  const onServiceStarted = (payload) => {
    if (!isRepairJob(payload)) return;
    pruneStaleFlags();
    const id = playerId();
    if (id == null || armJobs.has(id)) return;
    armJobs.set(id, { jobId: payload.jobId ?? null, at: simNow() });
    dispatch('kestrel:serviceArm', id, payload, () => true);
    dispatch('kestrel:canopyOpen', id, payload, (c) => !c.clipActive?.('canopyOpen'));
  };
  const onServiceDone = (payload) => {
    if (!isRepairJob(payload)) return;
    pruneStaleFlags();
    const id = playerId();
    const rec = id != null ? armJobs.get(id) : null;
    if (!rec || !matchesJob(rec, payload)) return;
    armJobs.delete(id);
    if (simNow() - rec.at < DEPLOY_S) {
      settleServiceRig(id, 0.9);
      closeCanopy(id);
      return;
    }
    dispatch('kestrel:serviceDone', id, payload, () => true);
    closeCanopy(id);
  };
  const onServiceAborted = (payload) => {
    if (payload && payload.type && payload.type !== 'repair') return;
    pruneStaleFlags();
    const id = playerId();
    const rec = id != null ? armJobs.get(id) : null;
    if (!rec || !matchesJob(rec, payload)) return;
    armJobs.delete(id);
    settleServiceRig(id, 0.9);
    closeCanopy(id);
  };
  // ANI-07: the port shoulder cap peels on the first hull hit that reaches it and stays up as
  // the damage state; a finished repair re-seats it. Re-peeling needs the plate seated again
  // (a fresh hull hit while the plate is already loose does nothing new).
  const onCombatDamage = (payload) => {
    if (!payload || payload.hullHit !== true) return;
    pruneStaleFlags();
    const id = payload.targetId;
    if (id == null || capPeeledAt.has(id) || !authoredMotionControllersFor(id).length) return;
    capPeeledAt.set(id, simNow());
    dispatch('kestrel:armorPeel', id, payload, () => true);
  };
  // ANI-18: a real hullBurst jolts the hull — but only when the cap isn't already peeled
  // (a flinch claiming kestrel_armor_cap would steal a live peel/stow) and the dish isn't
  // mid-scan (claiming dish+stem would park the scan head for the rest of the sweep).
  const flinchFree = (c) => !c.clipActive?.('armorPeel')
    && !c.clipActive?.('armorStow') && !c.clipActive?.('scan');
  const onHullBurstHit = (payload) => {
    dispatch('hullBurst:hit', payload && payload.targetId, payload, flinchFree);
  };
  // ANI-16: landing gear on dock approach — the rams drop on entering dock range, load as
  // the ship settles onto the pad, and tuck on undock. Every strut clip's first key assumes
  // the deployed pose except deploy itself, so settle/stow are gated on the gear being down
  // (a stray undock or range-drop can never pop the skids out then back in).
  const strutsDown = new Set();
  const STRUT_GROUPS = ['kestrel_strut_p', 'kestrel_strut_s', 'kestrel_strut_f'];
  const strutsLive = (id) => strutsDown.has(id) || anyActiveClips(id, STRUT_GROUPS);
  // ANI-27: lane furniture fans out — navigation events have no buoy entity of their own,
  // so a waypoint set or a resolved bearing pings every live nav_buoy bank in the field.
  const fanout = (type, payload) => {
    const anchor = anchorS(payload);
    for (const controller of authoredMotionControllersForRig('nav_buoy')) {
      try {
        controller.handleEvent?.(type, payload, anchor);
      } catch (error) {
        noteAuthoredWarn(`nav-buoy:${type}`, `[authoredMotion] ${type} rejected by nav_buoy controller`, error);
      }
    }
  };
  const onNavWaypoint = (payload) => fanout('nav:waypoint', payload);
  const onBearingResolved = (payload) => fanout('band:bearingResolved', payload);
  // ANI-34: site machinery is keyed `site:<siteId>` — production starts the pumpjack cycle,
  // a removed machine settles the groups so the bank drains back to its ambient idle. The
  // dressed extraction masts are ambient claim props (no site key), so they answer the same
  // lifecycle by fanout — a working seam's on-screen machinery works. A site-keyed mast rides
  // both lists; the Set dedupes it.
  const siteMastControllers = (siteId) => new Set([
    ...authoredMotionControllersFor(`site:${siteId}`),
    ...authoredMotionControllersForRig('extraction_mast'),
  ]);
  const onSiteProducing = (payload) => {
    if (!payload || payload.siteId == null) return;
    dispatch('site:producing', `site:${payload.siteId}`, payload, () => true);
    fanoutRig('extraction_mast', 'site:producing', payload,
      (c) => !c.clipActive?.('mast_pump_cycle'));
  };
  const onSiteMachineRemoved = (payload) => {
    if (!payload || payload.siteId == null) return;
    for (const controller of siteMastControllers(payload.siteId)) {
      try {
        controller.settleGroups?.(0.9, anchorS(payload), ['mast_beam', 'mast_rod']);
      } catch (error) {
        noteAuthoredWarn(`site-settle:${payload.siteId}`, '[authoredMotion] site machine settle rejected', error);
      }
    }
  };
  // The planet collector is the same extraction rig — on spins the pump up through the
  // site's own event, off settles the beam/rod home.
  const onPlanetCollector = (payload) => {
    if (!payload || payload.siteId == null) return;
    if (payload.on) {
      dispatch('site:producing', `site:${payload.siteId}`, payload,
        (c) => !c.clipActive?.('mast_pump_cycle'));
      fanoutRig('extraction_mast', 'site:producing', payload,
        (c) => !c.clipActive?.('mast_pump_cycle'));
      return;
    }
    for (const controller of siteMastControllers(payload.siteId)) {
      try {
        controller.settleGroups?.(0.9, anchorS(payload), ['mast_beam', 'mast_rod']);
      } catch (error) {
        noteAuthoredWarn(`planet-collector:${payload.siteId}`, '[authoredMotion] planet collector settle rejected', error);
      }
    }
  };
  // ANI-33: the trap payload carries the placed buoy entity ids — each placed iris blooms.
  const onInterdictionTriggered = (payload) => {
    const ids = payload && payload.entityIds;
    // The spawn path carries the placed buoy ids; the encounter-script snare carries
    // only a sector — there every live buoy rig is part of the trap field.
    if (!Array.isArray(ids)) {
      fanoutRig('interdiction_buoy', 'interdiction:triggered', payload);
      return;
    }
    for (const id of ids) dispatch('interdiction:triggered', id, payload, () => true);
  };
  const onSnareRequest = (payload) => {
    // sourceId is the encounter record, not a rig entity — the snare warn spins up
    // every live buoy core, so it always fans out.
    fanoutRig('interdiction_buoy', 'cruise:snareRequest', payload);
  };
  const SNARE_PETALS = ['snare_petal_0', 'snare_petal_1', 'snare_petal_2',
    'snare_petal_3', 'snare_petal_4', 'snare_petal_5'];
  const SNARE_GROUPS = [...SNARE_PETALS, 'snare_core'];
  // True while a clip is still inside its authored duration — a follow-on verb firing
  // now would claim its groups onto a rest-keyed first frame and teleport them.
  const clipMidFlight = (controller, clipName) => {
    const elapsed = controller.clipElapsed?.(clipName, simNow());
    const duration = controller.clipDuration?.(clipName);
    return Number.isFinite(elapsed) && Number.isFinite(duration) && elapsed < duration;
  };
  // cruise:dropped carries no buoy id — fold every armed iris (the close clip is gated on
  // an open unfold, so parked buoys ignore it). The snare core has no stop event of its
  // own: a dropped snare parks it with the iris rather than spinning forever.
  const onCruiseDropped = (payload) => {
    if (!payload || !payload.snare) return;
    const anchor = anchorS(payload);
    const now = simNow();
    for (const controller of authoredMotionControllersForRig('interdiction_buoy')) {
      if (!controller.clipActive?.('petals_unfold')) continue;
      try {
        if (clipMidFlight(controller, 'petals_unfold')) {
          // Mid-bloom drop: petals_close's first key assumes the full flare and would
          // snap a half-open petal — blend the whole rig home from live pose instead.
          controller.settleGroups?.(0.9, now, SNARE_GROUPS);
        } else {
          controller.handleEvent?.('cruise:dropped', payload, anchor);
          controller.settleGroups?.(0.9, now, ['snare_core']);
        }
      } catch (error) {
        noteAuthoredWarn('cruise-dropped', '[authoredMotion] cruise:dropped rejected by interdiction_buoy', error);
      }
    }
  };
  // ANI-32: survivor-pod lifecycle is entity-addressed — the pod tumbles on eject and damps
  // to a grapple attitude when a rescue is selected.
  const onPodEjected = (payload) => {
    dispatch('survivorPod:ejected', payload && payload.entityId, payload, () => true);
  };
  const onPodRescue = (payload) => {
    // The runtime auto-bridges the claim: mid-tumble the shell eases onto pod_steady's
    // doorway instead of teleporting to its rest-keyed first frame.
    dispatch('survivorPod:rescueSelected', payload && payload.entityId, payload, () => true);
  };
  // Delivery settles the POD entity's rig — podEntityId rides the payload so the
  // clip lands on the same rig the tumble/steady clips did, not the rescue craft.
  const onPodDelivered = (payload) => {
    dispatch('survivorPod:delivered', payload && payload.podEntityId, payload, () => true);
  };
  // Hot-core eject: salvage payloads name the wreck, not the cutter — brace every
  // live jaw rig; the cutter working that wreck is the one on screen.
  const onCoreEjected = (payload) => fanoutRig('salvage_cutter_jaw', 'salvage:coreEjected', payload);
  // Encounter telegraphs carry the encounter record, not ship entities — every
  // live wasp bristles; only rigs on screen answer anyway.
  const onEncounterTelegraph = (payload) => fanoutRig('wasp', 'encounter:telegraph', payload);
  // A rock breaking kicks the drill head; asteroid payloads carry no platform id.
  const onAsteroidDestroyed = (payload) => fanoutRig('drill_platform', 'asteroid:destroyed', payload);
  // Chunk splits fire per break — the kick cadence is bounded by the clip itself.
  const onAsteroidChunked = (payload) => fanoutRig('drill_platform', 'asteroid:chunked', payload,
    (c) => !c.clipActive?.('drill_stall_kick'));
  // A capital telegraph rings the nav net — one pulse per cast, not per beaconed tick.
  const onCapitalTelegraph = (payload) => fanoutRig('nav_buoy', 'capitalBoss:telegraph', payload,
    (c) => !c.clipActive?.('ring_pulse'));
  // Hostile FSM transitions bristle the wasp rig on that exact hull; flee/engage keep their
  // dedicated events, so only the approach states read through here.
  const HOSTILE_STATES = new Set(['pursue', 'attack', 'strafe']);
  // The bristle gate is rig-generic: a wasp mid-bristle or a hull mid-brace is
  // already telling the same story, so a re-fired verb is swallowed, not restarted.
  const braced = (c) => c.clipActive?.('wasp_bristle') || c.clipActive?.('hull_brace');
  const sourceLife = (p) => p?.sourceGeneration ?? p?.occupantGeneration;
  const stamped = (generation) => Number.isSafeInteger(generation) && generation > 0;
  const currentDoctrineMount = (id, generation) =>
    !stamped(generation) || !meshLifeForId || meshLifeForId(id) === generation;
  const matchingController = (controller, generation) =>
    !stamped(generation) || registeredDoctrineLives.get(controller) === generation;

  function dispatchDoctrine(type, id, payload, accept, anchor) {
    const generation = sourceLife(payload);
    if (state && stamped(payload?.presentationEpoch)
        && state.render?.combatActors?.epoch !== payload.presentationEpoch) return 0;
    if (!currentDoctrineMount(id, generation)) return 0;
    return dispatch(type, id, payload, c => matchingController(c, generation) && accept(c), anchor);
  }

  // Only committed fuse starts wait for a mount. Keep one per candidate hull
  // inside the ordinary Swarm roster bound and retain its original clock.
  const pendingDoctrine = new Map();
  function currentDangerCue(payload) {
    const actors = state?.render?.combatActors;
    if (actors?.active !== true || actors.epoch !== payload.presentationEpoch
        || doctrineTellPresentationTick(state, payload) > payload.tick + payload.durationTicks) return false;
    const actor = actors.entities.get(payload.entityId);
    const structural = state.entities?.get(payload.entityId);
    const mountedLife = meshLifeForId?.(payload.entityId);
    return !(actor?.occupantGeneration > payload.sourceGeneration
      || structural?.occupantGeneration > payload.sourceGeneration
      || mountedLife > payload.sourceGeneration);
  }

  function flushDoctrineCue(entity, controllers) {
    const cue = pendingDoctrine.get(entity?.id);
    if (!cue) return;
    const { payload, anchor } = cue;
    if (!currentDangerCue(payload)) {
      pendingDoctrine.delete(entity.id);
    } else if (entity.occupantGeneration === payload.sourceGeneration
      && currentDoctrineMount(entity.id, payload.sourceGeneration)
      && controllers.some(c => matchingController(c, payload.sourceGeneration))) {
      pendingDoctrine.delete(entity.id);
      dispatchDoctrine('ai:telegraph', entity.id, payload, c => !braced(c), anchor);
    }
  }
  if (state) flushPendingDoctrineByState.set(state, flushDoctrineCue);

  function onDoctrinePhase(payload) {
    if (!isDoctrineDangerTellEnd(payload, playerId())) return;
    const cue = pendingDoctrine.get(payload.entityId);
    if (cue && (payload.presentationEpoch == null || payload.presentationEpoch === cue.payload.presentationEpoch)
        && doctrineDangerTellEnds(cue.payload, payload)) pendingDoctrine.delete(payload.entityId);
  }

  function onDoctrineSourceRetired(payload) {
    const id = payload?.id ?? payload?.entity?.id;
    const cue = pendingDoctrine.get(id);
    if (cue && (payload?.occupantGeneration ?? payload?.entity?.occupantGeneration) === cue.payload.sourceGeneration) {
      pendingDoctrine.delete(id);
    }
  }

  const onAiStateChange = (payload) => {
    if (!payload || !HOSTILE_STATES.has(payload.to)) return;
    dispatchDoctrine('ai:stateChange', payload.npcId, payload, (c) => !braced(c));
  };
  const onPredationTelegraph = (payload) => {
    dispatchDoctrine('encounter:predationTelegraph', payload && payload.raiderId, payload,
      (c) => !braced(c));
  };
  // The drive iris is the hull's power signature: cloak folds it, decloak primes it.
  const onCloakEngaged = () => dispatch('cloak:engaged', playerId(), null, () => true);
  const onCloakDropped = () => dispatch('cloak:dropped', playerId(), null, () => true);
  // Jettisoned pods always arrive tumbling — fanout is safe because only pods lacking the
  // tumble re-enter it; a pod mid-steady/settle keeps its authored pose.
  const onCargoJettisoned = (payload) => fanoutRig('survivor_pod', 'cargo:jettisoned', payload,
    (c) => !c.clipActive?.('pod_eject_tumble') && !c.clipActive?.('pod_steady')
      && !c.clipActive?.('pod_settle'));
  // The massline is the seed-tether hardware: deployment pays the winch out, a
  // lock snaps the catch, a cut or collapse releases it. Seed payloads never
  // name a tug, so the lifecycle fans out to the live winch rigs.
  const onMassSeedDeployed = (payload) => fanoutRig('yard_tug_winch', 'massSeed:deployed', payload);
  // The winch holds its deployed pose under payout's 'hold' end, so a live payout run is
  // the deploy state — catch/release never fire on hardware that was never deployed.
  const onMassSeedLocked = (payload) => fanoutRig('yard_tug_winch', 'massSeed:locked', payload,
    (c) => c.clipActive?.('payout') || c.clipActive?.('catch'));
  const onMassSeedEnded = (type) => (payload) => fanoutRig('yard_tug_winch', type, payload,
    (c) => c.clipActive?.('payout') || c.clipActive?.('catch'));
  // Charge ticks stream every frame while charging — the gate surge re-arms only
  // when the previous one drains, so the ring pulses at the clip's cadence.
  // The surge is authored around the indexed hold pose: firing before the index stroke
  // lands — or while reset owns the tips — would teleport the ring. Arm only while the
  // index hold is the driven state and the previous pulse has drained.
  const onChargeTick = (payload) => {
    fanoutRig('gate_emitter_index', 'jump:chargeTick', payload,
      (c) => !c.clipActive?.('emitter_charge_surge')
        && c.clipDrives?.('index')
        && !clipMidFlight(c, 'index'));
  };
  const sweepBusy = (c) => c.clipActive?.('gantry_sweep');
  // ANI-26: drill sessions carry an asteroid id, never the platform entity — the only
  // platform the player can see is the one the session is happening at, so the drill
  // lifecycle fans out to every live drill_platform rig. start also arms the feed creep
  // on a side-band event (one bus event -> one clip).
  const fanoutRig = (rigId, type, payload, accept = () => true) => {
    const anchor = anchorS(payload);
    for (const controller of authoredMotionControllersForRig(rigId)) {
      if (!accept(controller)) continue;
      try {
        controller.handleEvent?.(type, payload, anchor);
      } catch (error) {
        noteAuthoredWarn(`fanout:${type}:${rigId}`, `[authoredMotion] ${type} rejected by ${rigId} controller`, error);
      }
    }
  };
  const onDrillStart = (payload) => {
    fanoutRig('drill_platform', 'drill:start', payload);
    fanoutRig('drill_platform', 'drill:feed', payload);
  };
  const onDrillBreak = (payload) => fanoutRig('drill_platform', 'drill:break', payload);
  const onDrillEnd = (payload) => fanoutRig('drill_platform', 'drill:end', payload);
  // ANI-31: wasp body language — telegraph bristles the winglets, engagement punches the
  // guns, fleeing tucks them. All entity-addressed; non-wasp rigs ignore the events.
  const onAiTelegraph = (payload) => {
    const id = payload?.entityId;
    if (state && stamped(payload?.presentationEpoch) && isRequiredDoctrineDangerTell(payload, playerId())) {
      if (!currentDangerCue(payload)) return;
      const previous = pendingDoctrine.get(id)?.payload;
      if (previous && currentDangerCue(previous) && (previous.sourceGeneration > payload.sourceGeneration
        || (previous.sourceGeneration === payload.sourceGeneration && previous.tick >= payload.tick))) return;
      if (!currentDoctrineMount(id, payload.sourceGeneration)
          || !authoredMotionControllersFor(id).some(c => matchingController(c, payload.sourceGeneration))) {
        for (const [key, cue] of pendingDoctrine) {
          if (!currentDangerCue(cue.payload)) pendingDoctrine.delete(key);
        }
        if (!pendingDoctrine.has(id) && pendingDoctrine.size >= SWARM_SPAWN_CAP) {
          pendingDoctrine.delete(pendingDoctrine.keys().next().value);
        }
        pendingDoctrine.set(id, { payload, anchor: anchorS(payload) });
        return;
      }
      pendingDoctrine.delete(id);
    }
    dispatchDoctrine('ai:telegraph', id, payload, c => !braced(c));
  };
  const onAiFlee = (payload) => {
    dispatchDoctrine('ai:flee', payload && payload.entityId, payload,
      (c) => !(c.clipActive?.('wasp_flee') || c.clipActive?.('hull_veer')));
  };
  const onPredationEngaged = (payload) => {
    dispatchDoctrine('encounter:predationEngaged', payload && payload.raiderId, payload,
      (c) => !(c.clipActive?.('wasp_predate') || c.clipActive?.('hull_kick')));
  };
  // ANI-30: the customs boarding arm reaches for you. customs:submit/breakScan and the
  // scan verdict carry the patrol entity id; lawfulInspection:choose only carries a case
  // id, so it fans out to the live cutter rigs (the patrol on screen is the one that
  // served you). While the arm is extended, breakScan stows it.
  const cutterArmOut = (c) => c.clipActive?.('arm_extend');
  // A served inspection is live on either hull: the cutter's arm is out, or the
  // patrol hornet is still braced/sweeping. breakScan only reaches rigs holding one.
  const customsVerbLive = (c) => cutterArmOut(c)
    || c.clipActive?.('hornet_brace') || c.clipActive?.('hornet_sweep');
  const onLawfulChoose = (payload) => {
    fanoutRig('inspection_cutter', 'lawfulInspection:choose', payload);
    // Patrols spawn ship_hornet — every hornet in scope answers the callout too
    // (its bank maps the same verb onto a canard/pod brace).
    fanoutRig('hornet', 'lawfulInspection:choose', payload);
  };
  const onCustomsSubmit = (payload) => {
    // The patrol addressing the player can still be an unbanked hull — when the
    // addressed dispatch reaches nothing, hand the verb to the live cutter.
    const hits = dispatch('customs:submit', payload && payload.patrolId, payload, () => true);
    if (!hits) fanoutRig('inspection_cutter', 'customs:submit', payload);
  };
  const onCustomsBreak = (payload) => {
    const hits = dispatch('customs:breakScan', payload && payload.patrolId, payload,
      (c) => customsVerbLive(c));
    if (!hits) {
      fanoutRig('inspection_cutter', 'customs:breakScan', payload, (c) => cutterArmOut(c));
      fanoutRig('hornet', 'customs:breakScan', payload, customsVerbLive);
    }
  };
  const onScannedByPatrol = (payload) => {
    const hits = dispatch('player:scannedByPatrol', payload && payload.patrolId, payload, () => true);
    if (!hits) fanoutRig('inspection_cutter', 'player:scannedByPatrol', payload);
  };
  // ANI-28/29: freight muscle. oreCollected/minerRelocated name the barge entity itself;
  // custodyChanged names the carrier ship. The apron crane is set-dressing with no
  // stationId, so sector freight traffic fans out to every freight-platform rig in view.
  const clawBusy = (c) => c.clipActive?.('claw_cycle');
  const pickBusy = (c) => c.clipActive?.('gantry_pick');
  const onOreCollected = (payload) => {
    dispatch('traffic:oreCollected', payload && payload.carrierId, payload, (c) => !clawBusy(c));
  };
  const onMinerRelocated = (payload) => {
    dispatch('npcjobs:minerRelocated', payload && payload.minerId, payload,
      (c) => !c.clipActive?.('gantry_traverse'));
  };
  const onCustodyChanged = (payload) => {
    dispatch('freight:custodyChanged', payload && payload.carrierId, payload, (c) => !clawBusy(c));
    fanoutRig('freight_platform', 'freight:custodyChanged', payload,
      (c) => !pickBusy(c) && !sweepBusy(c));
  };
  const onFreightArrival = (payload) => {
    fanoutRig('freight_platform', 'freight:arrival', payload,
      (c) => !pickBusy(c) && !sweepBusy(c));
  };
  const onStationThroughput = (payload) => {
    // The gantry runs one job at a time — a throughput poll mid-pick would resteer
    // the bridge mid-lift.
    fanoutRig('freight_platform', 'station:throughput', payload,
      (c) => !sweepBusy(c) && !pickBusy(c));
  };
  // ANI-25: the berth answers the same dock verbs the hull does — resolve the station's
  // dock-interior entity so the clamps/boom play their half of the handshake.
  const dockInteriorId = (payload) => (payload && payload.stationId != null
    && typeof entityForStationId === 'function'
    ? entityForStationId(payload.stationId) : null);
  // A bank-declared event whose clip is already driving this rig is a RETRIGGER. setState would
  // auto-bridge the live pose back to that clip's first key (rest, for the station sweeps) and replay the
  // whole clip: a dish 40% through its sweep visibly snapped back toward rest and started over. The
  // verb-busy gates above (jawBusy, clawBusy, ...) name their clips; this one reads the bank's own event
  // map so every rig that answers the event is covered, and a finished clip plays again as before.
  const eventClipBusy = (controller, type) => {
    const name = controller.eventClip?.(type);
    return !!name && !!controller.clipActive?.(name);
  };
  const onDockRange = (payload) => {
    const id = playerId();
    if (payload && payload.inRange) {
      const rangeIdle = (c) => !eventClipBusy(c, 'dock:range');
      // ANI-25: the berth's ready stance only fires on approach-in.
      dispatch('dock:range', dockInteriorId(payload), payload, rangeIdle);
      if (id != null) {
        strutsDown.add(id);
        dispatch('dock:range', id, payload, rangeIdle);
      }
    } else if (id != null && strutsLive(id)) {
      // Left range without docking — the bus event only covers 'in', so the stow rides a
      // side-band event rather than sharing dock:range with the deploy clip. Mid-deploy
      // the struts settle home from live pose — stow's first key assumes full extension.
      strutsDown.delete(id);
      const anchor = anchorS(payload);
      let settled = false;
      for (const controller of authoredMotionControllersFor(id)) {
        try {
          if (clipMidFlight(controller, 'struts_deploy')) {
            settled = controller.settleGroups?.(0.8, simNow(), STRUT_GROUPS) || settled;
          }
        } catch (error) {
          noteAuthoredWarn(`kestrel-struts:${id}`, '[authoredMotion] kestrel:strutsStow rejected', error);
        }
      }
      if (!settled) dispatch('kestrel:strutsStow', id, payload, () => true);
    }
  };
  const onDocked = (payload) => {
    dispatch('dock:docked', dockInteriorId(payload), payload, () => true);
    const id = playerId();
    if (id == null || !strutsLive(id)) return;
    dispatch('dock:docked', id, payload, () => true);
  };
  const onUndocked = (payload) => {
    dispatch('dock:undocked', dockInteriorId(payload), payload, () => true);
    const id = playerId();
    if (id == null || !strutsLive(id)) return;
    strutsDown.delete(id);
    dispatch('dock:undocked', id, payload, () => true);
  };
  const onDockDenied = (payload) => {
    // The berth's clamp_denied_flare and the military station's track_sweep (the same clip dock:range
    // plays) must not restart mid-play; every other bank's denied verb is read from its own event map.
    dispatch('dock:denied', dockInteriorId(payload), payload,
      (c) => !eventClipBusy(c, 'dock:denied'));
  };
  const onRepairCompleted = (payload) => {
    if (!payload || payload.type !== 'repair') return;
    pruneStaleFlags();
    const id = playerId();
    const peelStart = capPeeledAt.get(id);
    if (peelStart === undefined) return;
    capPeeledAt.delete(id);
    if (simNow() - peelStart < PEEL_S) {
      // The peel is still animating — armorStow's first key assumes the settled angle and
      // would snap the cap; blend it home from its live pose instead.
      for (const controller of authoredMotionControllersFor(id)) {
        try {
          controller.settleGroups?.(0.7, simNow(), CAP_GROUPS);
        } catch (error) {
          noteAuthoredWarn(`armor-fix:${id}`, '[authoredMotion] armorFix settle rejected', error);
        }
      }
      return;
    }
    dispatch('kestrel:armorFix', id, payload, () => true);
  };
  // ANI-08: every spawned fracture piece is its own entity with its own controller set —
  // the torn-edge clip fires per piece, not per victim.
  const onHullFractured = (payload) => {
    const pieceIds = payload && payload.pieceIds;
    if (!Array.isArray(pieceIds)) return;
    for (const pieceId of pieceIds) {
      dispatch('wreck:rupture', pieceId, payload, () => true);
    }
  };
  // ANI-09: the salvor's jaw works the wrecks it visits — npcExtraction carries the cutter's own
  // entity id. One cycle plays to completion (repeated extraction ticks must not restart it).
  const jawBusy = (controller) => controller.clipActive?.('jawCycle')
    || controller.clipActive?.('jawOpen') || controller.clipActive?.('jawBite');
  const onNpcExtraction = (payload) => {
    dispatch('salvage:npcExtraction', payload.salvorId, payload, (c) => !jawBusy(c));
  };
  // A player-flown cutter gets the same jaw verbs through the shared mining events; cutComplete
  // resolves on the cutting ship only while a jaw is actually open.
  const onCutComplete = (payload) => {
    dispatch('salvage:cutComplete', payload && payload.minerId, payload, (c) => controllerJawOpen(c));
  };
  const controllerJawOpen = (c) => c.clipActive?.('jawOpen') || c.clipActive?.('jawBite');
  // ANI-10: the drone's grind state is sim-owned; start replays the grind cycle only when one
  // isn't already running (the sim re-fires on the clip's cadence), stop parks the drum at rest.
  const onGrindStart = (payload) => {
    // Always accept: the sim refires on the clip's own cadence and a mid-flight restart is a
    // smaller visual cost than a swallowed refire leaving the drum parked while it still grinds.
    dispatch('drone:grindStart', payload.id, payload, () => true);
    // ANI-22: the sense vane folds for the grind on a side-band event — one bus event maps
    // to one clip, so the vane can't share drone:grindStart with the drum cycle.
    dispatch('drone:vaneStow', payload.id, payload, () => true);
  };
  const onGrindStop = (payload) => {
    dispatch('drone:grindStop', payload.id, payload, () => true);
    dispatch('drone:vaneDeploy', payload.id, payload, () => true);
  };
  // ANI-11: the same starter beam accumulates split work against jettisoned cargo pods —
  // the beam pries the seals, so the pod's door rig answers to events addressed at the
  // POD (targetId), not the miner. mining:start verb 'split' fires the breach; an early
  // disengage re-seals it.
  const onPodMiningStart = (payload) => {
    if (!payload || payload.verb !== 'split') return;
    dispatch('mining:start', payload.targetId, payload, () => true);
  };
  const onPodBeamStop = (payload) => {
    if (!payload || payload.targetId == null) return;
    const simTime = anchorS(payload);
    for (const controller of authoredMotionControllersFor(payload.targetId)) {
      if (!controller.clipActive?.('breach')) continue;
      const elapsed = controller.clipElapsed?.('breach', simTime);
      const duration = controller.clipDuration?.('breach');
      try {
        if (elapsed != null && duration != null && elapsed < duration) {
          // Mid-flight interrupt: glide the partial pose home — the seal clip's first keys
          // assume the fully-open pose and would teleport the rig.
          controller.settle?.(1.4, simTime);
        } else {
          controller.handleEvent?.('mining:stop', payload, simTime);
        }
      } catch (error) {
        noteAuthoredWarn(`pod-seal:${payload.targetId}`, '[authoredMotion] pod seal rejected by controller', error);
      }
    }
  };
  // ANI-13/14: fab-yard work loops ride the craft queue — active jobs run the welder arms
  // and the crane cycle; a queue that empties settles the rig home from its live pose so a
  // mid-phase completion never teleports the yard to a park clip's first key.
  const onCraftQueue = (payload) => {
    if (!payload || typeof payload.stationId !== 'string' || payload.stationId === '__any__') return;
    const entityId = typeof entityForStationId === 'function'
      ? entityForStationId(payload.stationId)
      : null;
    if (entityId == null) return;
    const now = anchorS(payload);
    for (const controller of authoredMotionControllersFor(entityId)) {
      try {
        if (payload.active === false) {
          controller.settle?.(1.2, now);
        } else if (payload.active) {
          // trolley_drift rides the bank's own event map: the reposition stroke answers
          // every queue change, including mid-work churn where workLoop stays running.
          if (!controller.clipActive?.('trolley_drift')) {
            controller.handleEvent?.('craft:queueChanged', payload, now);
          }
          if (!controller.clipActive?.('workLoop')) {
            // handleEvent restarts the loop at t=0 — a repeated active receipt while the
            // loop is already running would teleport every pivot to the first key.
            controller.handleEvent?.('fab:workStart', payload, now);
          }
        }
      } catch (error) {
        noteAuthoredWarn(`fab-queue:${entityId}`, '[authoredMotion] fab queue receipt rejected by controller', error);
      }
    }
  };
  // ANI-15: emitter tips index inward while the ship is locked in the aperture charging a gate
  // jump, then reset. physics emits gate:range on nearest-gate transitions, so the gate id that
  // reported inRange most recently is the gate a 'gate'-via charge must be happening at.
  let indexedGateId = null;
  const onGateRange = (payload) => {
    if (!payload) return;
    if (payload.inRange) {
      indexedGateId = payload.gateId;
    } else if (payload.gateId === indexedGateId && !indexedClipHeld) {
      indexedGateId = null;
    }
  };
  let indexedClipHeld = false;
  const indexing = (controller) => controller.clipActive?.('index');
  const onJumpChargeStart = (payload) => {
    if (!payload || payload.via !== 'gate' || indexedGateId == null) return;
    indexedClipHeld = true;
    dispatch('gate:index', indexedGateId, payload, (c) => !indexing(c));
  };
  const onGateReset = (payload) => {
    indexedClipHeld = false;
    if (indexedGateId == null) return;
    dispatch('gate:reset', indexedGateId, payload, indexing);
  };
  const committedImpact = (fn) => (p) => {
    if (p?.reliableGameplayFact === true) return;
    fn(p);
  };
  const unsubs = [
    bus.on('scan:pulse', onScanPulse),
    bus.on('mining:start', onMiningStart),
    bus.on('mining:yield', onMiningYield),
    bus.on('mining:stop', onMiningStop),
    bus.on('beam:denied', onBeamDenied),
    bus.on('tether:attached', onTetherAttached),
    bus.on('massline:snareDeployed', onSnareDeployed),
    bus.on('tether:snapCatch', onSnapCatch),
    bus.on('tether:reelPump', onReelPump),
    bus.on('tether:released', onTetherReleased),
    bus.on('massline:snareEnded', onSnareEnded),
    bus.on('tether:latchDenied', onLatchDenied),
    bus.on('massline:snareArmed', onSnareArmed),
    bus.on('tether:strain', onTetherStrain),
    bus.on('ship:boostPreKick', onBoostPreKick),
    bus.on('ship:boostStart', onBoostStart),
    bus.on('ship:boostStop', onBoostStop),
    bus.on('ship:dash', onShipDash),
    bus.on('blade:struck', onBladeStruck),
    bus.on('service:started', onServiceStarted),
    bus.on('service:completed', onServiceDone),
    bus.on('service:aborted', onServiceAborted),
    bus.on('combat:damage', committedImpact(onCombatDamage), { committedPresentation: true }),
    bus.on('hullBurst:hit', onHullBurstHit),
    bus.on('service:completed', onRepairCompleted),
    bus.on('hull:fractured', onHullFractured),
    bus.on('salvage:npcExtraction', onNpcExtraction),
    bus.on('salvage:cutComplete', onCutComplete),
    bus.on('drone:grindStart', onGrindStart),
    bus.on('drone:grindStop', onGrindStop),
    bus.on('mining:start', onPodMiningStart),
    bus.on('mining:stop', onPodBeamStop),
    bus.on('craft:queueChanged', onCraftQueue),
    bus.on('nav:waypoint', onNavWaypoint),
    bus.on('band:bearingResolved', onBearingResolved),
    bus.on('site:producing', onSiteProducing),
    bus.on('site:machineRemoved', onSiteMachineRemoved),
    bus.on('interdiction:triggered', onInterdictionTriggered),
    bus.on('cruise:snareRequest', onSnareRequest),
    bus.on('cruise:dropped', onCruiseDropped),
    bus.on('survivorPod:ejected', onPodEjected),
    bus.on('survivorPod:rescueSelected', onPodRescue),
    bus.on('drill:start', onDrillStart),
    bus.on('drill:break', onDrillBreak),
    bus.on('drill:end', onDrillEnd),
    bus.on('ai:telegraph', onAiTelegraph, { committedPresentation: true }),
    bus.on('ai:doctrinePhase', onDoctrinePhase, { committedPresentation: true }),
    bus.on('entity:killed', onDoctrineSourceRetired),
    bus.on('entity:destroyed', onDoctrineSourceRetired),
    bus.on('ai:flee', onAiFlee),
    bus.on('encounter:predationEngaged', onPredationEngaged),
    bus.on('lawfulInspection:choose', onLawfulChoose),
    bus.on('customs:submit', onCustomsSubmit),
    bus.on('customs:breakScan', onCustomsBreak),
    bus.on('player:scannedByPatrol', onScannedByPatrol),
    bus.on('traffic:oreCollected', onOreCollected),
    bus.on('npcjobs:minerRelocated', onMinerRelocated),
    bus.on('freight:custodyChanged', onCustodyChanged),
    bus.on('freight:arrival', onFreightArrival),
    bus.on('station:throughput', onStationThroughput),
    bus.on('survivorPod:delivered', onPodDelivered),
    bus.on('salvage:coreEjected', onCoreEjected),
    bus.on('encounter:telegraph', onEncounterTelegraph),
    bus.on('asteroid:destroyed', onAsteroidDestroyed),
    bus.on('asteroid:chunked', onAsteroidChunked),
    bus.on('capitalBoss:telegraph', onCapitalTelegraph),
    bus.on('ai:stateChange', onAiStateChange),
    bus.on('encounter:predationTelegraph', onPredationTelegraph),
    bus.on('cloak:engaged', onCloakEngaged),
    bus.on('cloak:dropped', onCloakDropped),
    // ANI-38: passing traffic's hail gets a visible answer — the hull rocks its wings.
    bus.on('npc:hailed', (payload) => {
      dispatch('npc:hailed', payload && payload.entityId, payload, () => true);
    }),
    bus.on('cargo:jettisoned', onCargoJettisoned),
    bus.on('planet:collector', onPlanetCollector),
    bus.on('massSeed:deployed', onMassSeedDeployed),
    bus.on('massSeed:locked', onMassSeedLocked),
    bus.on('massSeed:tetherCut', onMassSeedEnded('massSeed:tetherCut')),
    bus.on('massSeed:collapsed', onMassSeedEnded('massSeed:collapsed')),
    bus.on('jump:chargeTick', onChargeTick),
    bus.on('dock:range', onDockRange),
    bus.on('dock:docked', onDocked),
    bus.on('dock:undocked', onUndocked),
    bus.on('dock:denied', onDockDenied),
    bus.on('gate:range', onGateRange),
    bus.on('jump:chargeStart', onJumpChargeStart),
    bus.on('jump:start', onGateReset),
    bus.on('jump:arrive', onGateReset),
    bus.on('jump:chargeAbort', onGateReset),
  ];
  return function uninstallAuthoredMotionBus() {
    pendingDoctrine.clear();
    if (state && flushPendingDoctrineByState.get(state) === flushDoctrineCue) flushPendingDoctrineByState.delete(state);
    for (const unsub of unsubs) {
      if (typeof unsub === 'function') unsub();
    }
  };
}

async function sha256Hex(bytes) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  const digest = await subtle.digest('SHA-256', bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// R041: dedupe is live in loadMotionBank below and overlap-conditional — it
// saves a fetch only when equivalent loads are in flight together; sequential
// loads refetch (no retained cache). Abort signals are not threaded today (no
// live caller supplies one): wiring later means forwarding the signal in the
// fetcher options plus throwIfAborted checks at the two named sites —
// renderPackageLoader's prepareDecoded call and assetLoader's prepareDecoded
// signature — both outside this packet's write set. Until then the caller's
// supersede checks after prepareDecoded returns remain the mechanism.
// Caveat (off-route): a fetcher that synchronously re-enters loadMotionBank
// for the same key during its first synchronous leg — before byKey.set below —
// would start a duplicate operation; the real fetcher (fetch) never does.

// One in-flight operation per equivalent request (same fetcher function +
// fully pinned ref: uri + bytes + SHA-256 + rigId). A successful result under
// that pin is proven-identical bytes for both callers. Entries live only while
// the operation is pending: clear is attached at creation before p is returned,
// so settlement deletes the entry before any caller continuation runs, and the
// delete is identity-guarded so an old settlement cannot evict a successor.
// Unpinned refs never share (nothing proves two fetches of the same uri would
// return the same bytes).
const MOTION_BANK_INFLIGHT = new WeakMap();

function motionBankInflightKey(ref) {
  if (!Number.isFinite(ref.bytes) || typeof ref.sha256 !== 'string'
      || !/^[0-9a-f]{64}$/.test(ref.sha256)
      || typeof ref.rigId !== 'string' || !ref.rigId) return null;
  return JSON.stringify([ref.uri, ref.bytes, ref.sha256, ref.rigId]);
}

/**
 * Fetch and pin a motion bank referenced by a render-package runtime table
 * (runtime.motionBank = {uri, sha256, bytes, rigId}). The reference is the package's attestation
 * of which bank bytes it was compiled against; byte length and — where the host exposes WebCrypto
 * — SHA-256 are both enforced, so a swapped file fails closed instead of binding foreign channels.
 * Concurrent calls for the same fetcher and fully pinned ref share one in-flight operation
 * (overlap-conditional; sequential loads refetch).
 */
export async function loadMotionBank(ref, fetchImpl) {
  const fetcher = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!ref || !fetcher) return null;
  if (typeof ref.uri !== 'string' || !ref.uri) {
    throw new Error('motion bank reference requires a uri.');
  }
  const key = typeof fetcher === 'function' ? motionBankInflightKey(ref) : null;
  if (!key) return loadMotionBankOperation(ref, fetcher);
  let byKey = MOTION_BANK_INFLIGHT.get(fetcher);
  if (!byKey) MOTION_BANK_INFLIGHT.set(fetcher, (byKey = new Map()));
  let p = byKey.get(key);
  if (p) return p;
  p = loadMotionBankOperation(ref, fetcher);
  byKey.set(key, p);
  const clear = () => {
    if (byKey.get(key) === p) {
      byKey.delete(key);
      if (!byKey.size) MOTION_BANK_INFLIGHT.delete(fetcher);
    }
  };
  p.then(clear, clear);
  return p;
}

async function loadMotionBankOperation(ref, fetcher) {
  const response = await fetcher(ref.uri, { cache: 'no-cache' });
  if (!response || !response.ok) {
    throw new Error(`motion bank fetch failed: HTTP ${response && response.status} ${ref.uri}`);
  }
  // Banks are text JSON; checkouts translate them per core.autocrlf (CRLF on Windows, LF on
  // Linux). Refs attest canonical LF bytes, so normalize before enforcing the pin.
  const fetched = new TextDecoder().decode(await response.arrayBuffer());
  const bytes = new TextEncoder().encode(fetched.replace(/\r\n/g, '\n'));
  if (Number.isFinite(ref.bytes) && bytes.byteLength !== ref.bytes) {
    throw new Error(`motion bank byte length mismatch for ${ref.uri}: ${bytes.byteLength} != ${ref.bytes}.`);
  }
  let verifiedSha256 = null;
  if (typeof ref.sha256 === 'string' && /^[0-9a-f]{64}$/.test(ref.sha256)) {
    const digest = await sha256Hex(bytes);
    if (digest && digest !== ref.sha256) {
      throw new Error(`motion bank SHA-256 mismatch for ${ref.uri}: ${digest} != ${ref.sha256}.`);
    }
    if (digest) verifiedSha256 = digest;
  }
  const doc = JSON.parse(new TextDecoder().decode(bytes));
  if (doc.rigId && ref.rigId && doc.rigId !== ref.rigId) {
    throw new Error(`motion bank rigId mismatch for ${ref.uri}: ${doc.rigId} != ${ref.rigId}.`);
  }
  if (!verifiedSha256) return { ref, bank: doc };
  const loaded = Object.freeze({ ref: Object.freeze({ ...ref }), bank: freezeMotionDocument(doc) });
  VERIFIED_MOTION_BANKS.set(loaded, Object.freeze({ bankSha256: verifiedSha256,
    sourceAssetId: doc.sourceAssetId, rigId: doc.rigId }));
  return loaded;
}

function attestInstanceMotion(root, motionBank, controller, options) {
  const receipt = VERIFIED_MOTION_BANKS.get(motionBank), identity = options.packageIdentity;
  const actual = root?.userData?.spacefaceRenderPackage, owner = options.residencyOwner;
  const ownerId = owner?.userData?.presentationEntityId;
  const ownerGeneration = owner?.userData?.presentationOccupantGeneration;
  if (!receipt || !identity || typeof identity.assetId !== 'string' || !identity.assetId
      || !/^[0-9a-f]{64}$/.test(identity.contentHash || '') || identity.assetId !== actual?.assetId
      || identity.contentHash !== actual?.contentHash || options.sourceAssetId !== receipt.sourceAssetId
      || ownerId == null || ownerGeneration == null) return controller;
  ATTESTED_MOTION_CONTROLLERS.set(controller, { ...receipt, root, owner, ownerId, ownerGeneration,
    packageAssetId: identity.assetId, packageContentHash: identity.contentHash });
  return controller;
}

/** Qualification is backed by verified bytes and the live controller's exact original binding. */
export function isAttestedRigidMotionOwner(controller, node, expected) {
  const proof = ATTESTED_MOTION_CONTROLLERS.get(controller);
  if (!proof || !expected || proof.bankSha256 !== expected.bankSha256
      || proof.sourceAssetId !== expected.sourceAssetId || proof.rigId !== expected.rigId
      || proof.packageAssetId !== expected.packageAssetId
      || proof.packageContentHash !== expected.packageContentHash
      || proof.owner.userData?.presentationEntityId !== proof.ownerId
      || proof.owner.userData?.presentationOccupantGeneration !== proof.ownerGeneration) return false;
  const identity = proof.root.userData?.spacefaceRenderPackage;
  if (identity?.assetId !== proof.packageAssetId || identity?.contentHash !== proof.packageContentHash
      || !hasBoundRigidMotionNode(controller, node, expected.bindingId)) return false;
  let underPackage = false;
  for (let current = node; current; current = current.parent) {
    if (current === proof.root) underPackage = true;
    if (current === proof.owner) return underPackage;
  }
  return false;
}

/**
 * Bind a bank document onto an instantiated root. Thin wrapper that keeps the caller holding
 * {ref, bank} documents rather than raw banks.
 */
export function bindInstanceMotion(root, motionBank, options = {}) {
  if (!motionBank || !motionBank.bank) return null;
  return attestInstanceMotion(root, motionBank, bindAuthoredMotion(root, motionBank.bank, options), options);
}

export function compileInstanceMotion(projection, motionBank) {
  return compileIndexedMotion(projection, freezeMotionDocument(motionBank.bank));
}

// Stepped twin for paced commit legs — the name-map collect yields per 512
// scanned nodes; the controller resolves only after the collect completes.
export function* bindInstanceMotionSteps(root, motionBank, options = {}) {
  if (!motionBank || !motionBank.bank) return null;
  const { motionPlan, planNodes } = options;
  if (motionPlan && (motionPlan.checked !== motionBank.bank || planNodes?.[0] !== root)) {
    throw new Error('Motion plan does not match the package bank or instance root.');
  }
  const controller = motionPlan
    ? instantiateMotion(motionPlan, planNodes)
    : yield* bindAuthoredMotionSteps(root, motionBank.bank, options);
  return attestInstanceMotion(root, motionBank, controller, options);
}
