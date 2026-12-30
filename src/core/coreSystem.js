// Core system: owns the entity store + lifecycle, the per-step prelude (tick/time/snapshot),
// the end-of-step lifetime sweep, and the cross-cutting helpers exposed via ctx.helpers (§4.3).
import {
  ensureEntityIndex, invalidateIndexMask, refreshEntityPhysicsIndex, appendEntityIndex,
  removeEntityIndex, removeEntitiesFromIndex, reconcileEntityIndexSource, entityIndexSourceSynced,
  settleEntityIndexSource, markEntityIndexSourceSynced, refreshVolatileEntityIndex,
  isMovableEntity,
} from './entityIndex.js';
export {
  refreshEntityPhysicsIndex, syncEntityTypeLaneMembership, syncEntityActivitySlotMembership,
  syncEntitySectorMembership, syncEntityCollisionIndexMembership, VOLATILE_INDEX_PERIOD_TICKS,
} from './entityIndex.js';
import { bindEntityTransform, releaseEntityTransform, ColumnVec3 } from './transformTable.js';
import {
  bindBoltColumns, freeProjectileSlot, makeGunBoltView, projectileStoreFor, releaseProjectileStore,
  restoreProjectileStore,
} from './projectileFlight.js';
import { EntityRoster, allocateEntityId, makeEntity, stampOccupantGeneration, stampAttackSource, worldLedgerHoldsId, liveEncounterHoldsId, clearEntityRuntime } from './entity.js';

import { mulberry32, hash32, wrapAngle } from './rng.js';
import { isRunSealed } from './runSeal.js';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, queryCollidableCenters, queryCraftAndPayloadCenters,
} from './spatialQuery.js';
import { initializePresentationAdmission } from './presentationAdmission.js';
import { bindDressingPresentation } from '../world/dressingTable.js';
import { markPlayerVisualRevision } from './playerVisualRevision.js';
import { beginDirtyTick, markSnapshotPose, markDirty, isDirty, collectDirtyIds, ensureDirtyJournal, DIRTY } from './dirtyJournal.js';
import { stampNearWorkBudget } from './activityScheduler.js';
import { modelTruthProxyManifest } from '../data/modelTruth.js';
import { measuredSkinAllowedFor } from '../data/collisionProxyManifests.js';
import { handoffAfterKill, forgetSelection } from '../combat/targetSelect.js';
import { resolveAimPoint } from '../combat/aimPoint.js';
import { bindSelection } from '../combat/targetIdentity.js';
import {
  syncEntityTagsInIndex, noteEntityListPush, noteEntityListSwapPop, noteEntityMapAdd,
  noteEntityMapDelete, entityQueryVerifyEnabled, auditEntityQueries,
} from './entityQuery.js';
import { recordStepSpatialSpawn } from './spatialStep.js';
import { dedupError } from './warnDedup.js';
import { noteActivityEntityDied, noteActivityEntityRetired, noteActivityEntitySpawned } from '../world/activityJournal.js';

// Tag lanes live on the entity index (index.byTag); the registry and query API are entityQuery.js.
export { registerEntityTag, syncEntityTags } from './entityQuery.js';


function emptyLane(lane) { return !lane || lane.length === 0; }

function shortLivedClockLanesEmpty(index) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || index.ready !== true) return false;
  return emptyLane(index.projectiles)
    && emptyLane(index.fx)
    && emptyLane(index.bombs)
    && emptyLane(index.charges)
    && emptyLane(index.pickups)
    && emptyLane(index.payloads)
    && emptyLane(index.mines)
    && emptyLane(index.vectorMines)
    && emptyLane(index.snares);
}

// Snapshot before publishing removals. Event handlers can kill another body
// during publication, which retires at the next boundary. Reverse order gives
// the swap-pop consumer sorted positions without allocating or sorting.
function collectDeathIndices(state, indices) {
  const { entityList, playerId, entities } = state;
  indices.length = 0;
  for (let i = entityList.length - 1; i >= 0; i--) {
    const e = entityList[i];
    if (!e || e.alive || e.id === playerId) continue;
    const occupant = entities?.get(e.id);
    if (occupant === undefined || occupant === e) indices.push(i);
  }
}

const DAY_SECONDS = 600; // 10 sim-minutes per in-game "day" (faction decay/conflict cadence)

// The spawn ledger: ONE per-tick budget of spawn UNITS that every burst pays through, so a
// wave arriving, a pack dying and a wreck splitting are paid out over a few ticks instead of
// landing on one. A hull costs SPAWN_HULL_UNITS, a chip, shard or decoration SPAWN_CHIP_UNITS;
// SPAWN_UNITS_PER_TICK is the whole tick's allowance (12 hulls = 3 ticks, 60 chips = 4).
// The count is units and the tick is state.tick, never wall time, so it is deterministic.
// Owe, never drop: the wave director keeps a shaved tail in its pending list (which it already
// counts as alive, so the pack is never spawned twice) and the deferred lane below keeps its
// jobs queued FIFO. Pending work reserves the first job's cost before wave admission.
//
// Kill listeners (wreck and shard mints, sector top-offs, manifest pods, tear-off chips) used
// to call spawnEntity recursively inside the kill emit, so a wave wipeout minted every
// decoration inside the routeDamage stack that billed it. They now enqueue a job with
// helpers.deferEntitySpawnJob; lifetimeSweep drains it against what the ledger has left.
export const SPAWN_UNITS_PER_TICK = 16;
export const SPAWN_HULL_UNITS = 4;
export const SPAWN_CHIP_UNITS = 1;
// A job that throws is tried again on later steps up to this many tries in all before it is
// dropped, so one bad thunk can neither lose its decoration to a passing fault nor stall the lane.
const SPAWN_JOB_MAX_ATTEMPTS = 3;

// A locked hostile died or its id was recycled: the kill hand-off (feel-frame 31) blooms the lock
// on the next hostile near the sim aim point the same instant. Objects (and an unknown kind) clear
// without a hand-off. One rule, shared with tickSelection through combat/targetSelect.handoffAfterKill.
function clearPlayerLockOnRecycle(state, deadId) {
  const player = state && state.player;
  if (!player || player.targetId !== deadId) return;
  // A known hostile hands off; an object or an unset kind (a UI-lane write the tick has not
  // classified yet) clears without a hand-off. No Tab cycle is started: the next Tab is a fresh
  // pick from the pointer, not a walk of the hand-off's frozen list.
  const wasHostile = player.targetKind === 'hostile';
  player.targetId = null;
  player.targetKind = null;
  player.selectCycle = null;
  forgetSelection(state, deadId);
  if (!wasHostile) return;
  const pick = handoffAfterKill(state, deadId, resolveAimPoint(state));
  if (!pick) return;
  player.targetId = pick.id;
  player.targetKind = pick.kind;
  bindSelection(state);
}

export function clearRecycledEntityPointers(state, id) {
  if (state && id != null) clearRecycledPointers(state, id, null);
}

function recycled(value, id, ids) {
  return ids ? value != null && ids.has(value) : value === id;
}

function clearRecycledPointers(state, id, ids) {
  const player = state.player;
  if (player) {
    if (recycled(player.targetId, id, ids)) clearPlayerLockOnRecycle(state, player.targetId);
    if (recycled(player.miningTargetId, id, ids)) player.miningTargetId = null;
    if (recycled(player.flybyFocus?.targetId, id, ids)) player.flybyFocus.targetId = null;
  }
  const nav = state.nav;
  if (recycled(nav?.waypoint?.targetEntityId, id, ids)) nav.waypoint.targetEntityId = null;
  if (recycled(nav?.autopilot?.targetEntityId, id, ids)) nav.autopilot.targetEntityId = null;
  const bridle = state.masslineBridle;
  if (bridle && typeof bridle === 'object') {
    if (recycled(bridle.sourceId, id, ids)) bridle.sourceId = null;
    if (recycled(bridle.targetId, id, ids)) bridle.targetId = null;
  }
  const list = state.entityList;
  if (!Array.isArray(list)) return;
  // Singles still occupy the list. Batches have already swap-popped every corpse.
  for (let n = 0; n < list.length; n++) {
    const other = list[n];
    if (!other || (!ids && other.id === id)) continue;
    if (recycled(other.ownerId, id, ids) && other.ownerId !== other.id) other.ownerId = null;
    const combat = other.data?.combat;
    if (!combat) continue;
    if (recycled(combat.targetId, id, ids) && combat.targetId !== other.id) combat.targetId = null;
    if (recycled(combat.lockTarget, id, ids) && combat.lockTarget !== other.id) combat.lockTarget = null;
  }
}

// Staged publication supports ordinary core-created storage. Classification runs on a
// private copy through the existing classifier; its completed delta has no source reads.
// Proxy storage and replaced global JS intrinsics are outside this bounded core contract.
const STAGED_STORAGE_UNSUPPORTED = Symbol('unsupported-staged-storage');
function stagedOwnValue(object, key) {
  const d=object && Object.getOwnPropertyDescriptor(object,key);
  return d && 'value' in d ? d.value : undefined;
}
function captureStagedIndexInputs(entity, transition = false) {
  const rows=[],keySets=[];
  const retain=(object,keys)=>{
    if(!object || typeof object!=='object')return false;
    for(const key of keys){
      const d=Object.getOwnPropertyDescriptor(object,key);
      if(d && !('value' in d))return false;
      rows.push([object,key,d]);
    }
    return true;
  };
  // Dynamic top-level retention: every own enumerable key at capture is retained
  // (descriptor value + key set), so any add/remove/change in-window busts inputs()
  // exactly like the fixed classifier fields. Feature tag predicates read data keys
  // and entity fields (e.g. e.factionId) outside the fixed lists, and append runs
  // every registered predicate. Excluded from the entity rows, with reasons:
  // - the fixed list itself (already retained above, incl. pos/prevPos/vel identity);
  // - the five classifier stamps appendEntityIndex writes onto the entity during
  //   prepare itself (_indexType, _indexSectorKey, _wrIndexStamp,
  //   _indexActivityObjectSlotId, _indexActivityActorSlotId) — retaining them would
  //   bust every prepare at its own post-classify inputs() check. Their key-set
  //   presence is still captured, so deleting/adding one busts.
  // Non-enumerable entity slots (hp/maxHp accessors delegating to hull/hullMax,
  // activity, occupantGeneration) are outside Object.keys; occupantGeneration is
  // fixed-retained, and hp/maxHp writes bust through the hull/hullMax fields.
  // Nested reads inside a retained object are not fenced here; the staged commit
  // resyncs tag lanes from the live entity after publish (see stageEntitySpawn).
  const retainDynamic=(object,exclude)=>{
    if(!object || typeof object!=='object')return false;
    const keys=Object.keys(object);
    keySets.push([object,new Set(keys)]);
    return retain(object,keys.filter(key=>!exclude.has(key)));
  };
  const ENTITY_FIXED=['id','occupantGeneration','alive','pos','prevPos','vel','type','collides','radius','physicsBody','data','homeSectorId'];
  if(!retain(entity,ENTITY_FIXED))return null;
  if(!retainDynamic(entity,new Set([...ENTITY_FIXED,'_indexType','_indexSectorKey','_wrIndexStamp','_indexActivityObjectSlotId','_indexActivityActorSlotId'])))return null;
  const data=stagedOwnValue(entity,'data'),body=stagedOwnValue(entity,'physicsBody');
  if(data && (Object.getPrototypeOf(data)!==Object.prototype && Object.getPrototypeOf(data)!==null))return null;
  const DATA_FIXED=['machine','flavorTargetRef','flavorSourceId','role','worldRecordId','worldSiteId',
    'capitalBossActorKey','capitalBossWingKey','activityObjectSlotId','activityActorSlotId','ai','weapons',
    'isGate','dockless','stationId','roomSolidId','respawnAt','isWormhole','placeId','isLandmark','isLandmarkRock',
    'landmark','archetype','archetypeGlb','homeSectorId','sectorId','kind','roomOwner','roomDynamic','detonator'];
  if(data && !retain(data,DATA_FIXED))return null;
  if(data && !retainDynamic(data,new Set(DATA_FIXED)))return null;
  const weapons=data && stagedOwnValue(data,'weapons');
  if(weapons && !retain(weapons,['length']))return null;
  if(body && typeof body==='object'){
    if(Object.getPrototypeOf(body)!==Object.prototype && Object.getPrototypeOf(body)!==null)return null;
    if(!retain(body,['radius','dynamic','material','shape',...(transition?['revision','collisionProxyManifest']:[])]))return null;
    for(const key of ['material','shape']){
      const value=stagedOwnValue(body,key);
      if(value && (typeof value==='object' || typeof value==='function'))return null;
    }
  }
  const same=(a,b)=>a===undefined?b===undefined:!!b && 'value' in b && Object.is(a.value,b.value)
    && a.writable===b.writable && a.enumerable===b.enumerable && a.configurable===b.configurable;
  return ()=>keySets.every(([object,keys])=>{const now=Object.keys(object);return now.length===keys.size && now.every(key=>keys.has(key));})
    && rows.every(([object,key,d])=>same(d,Object.getOwnPropertyDescriptor(object,key)));
}
// A staged classifier appends to lane tails and can only add or replace
// keyed members. The native storage is still private until both authorizers
// accept. Reads see old entries, iteration emits only the publication delta.
class StagedMembers extends Set {
  constructor(source) { super(); this.source = source; }
  has(value) { return super.has(value) || Set.prototype.has.call(this.source, value); }
}

class StagedKeys extends Map {
  constructor(source, copies) { super(); this.source = source; this.copies = copies; }
  has(key) { return super.has(key) || Map.prototype.has.call(this.source, key); }
  get(key) {
    if (super.has(key)) return super.get(key);
    const value = Map.prototype.get.call(this.source, key);
    return this.copies.get(value) || value;
  }
}

// A callback can mutate unrelated storage directly, bypassing lane versions.
// Retain ordered references for that fence without rebuilding the map, its
// nested sets, or entry tuples on every preflight/commit check.
function stagedEntriesCurrent({ source, kind, values }) {
  let at = 0, valid = true;
  if (kind === 'map') {
    Map.prototype.forEach.call(source, (value, key) => {
      if (!Object.is(values[at++], key) || values[at++] !== value) valid = false;
    });
  } else {
    Set.prototype.forEach.call(source, value => { if (!Object.is(values[at++], value)) valid = false; });
  }
  return valid && at === values.length;
}

function prepareStagedPublication(state,entities,list,index,entity,transitionBody = null) {
  const journal=ensureDirtyJournal(state),nodes=[],copies=new Map(),originals=new Map();
  const dirtyId = Number(stagedOwnValue(entity, 'id')), dirtyTail = stagedOwnValue(journal, 'count');
  if (!Number.isSafeInteger(dirtyTail) || dirtyTail < 0) throw STAGED_STORAGE_UNSUPPORTED;
  const ownKeys=Reflect.ownKeys,desc=Object.getOwnPropertyDescriptor;
  const sameDescriptor=(a,b)=>!!a && !!b && 'value' in a && 'value' in b && Object.is(a.value,b.value)
    && a.writable===b.writable && a.enumerable===b.enumerable && a.configurable===b.configurable;
  const capture=(source,kind)=>{
    if(copies.has(source))return copies.get(source);
    const proto=Object.getPrototypeOf(source);
    let copy,values,keys,descriptors;
    if(kind==='typed'){
      // Integer-indexed properties have fixed attributes. Never allocate a
      // property descriptor for every unused slot of a long-lived save.
      if(proto!==Uint32Array.prototype || ownKeys(source).length!==source.length)throw STAGED_STORAGE_UNSUPPORTED;
      // One mark can change its three id cells and the next packed ID.
      // Keep those originals so the working copy can double as the baseline.
      copy = new Uint32Array(source);
      values = [dirtyId, copy[dirtyId], dirtyTail, copy[dirtyTail]];
    }else if(kind==='map' || kind==='set'){
      const roster = source === entities && proto === EntityRoster.prototype;
      if (ownKeys(source).length || (!roster && proto !== (kind === 'map' ? Map.prototype : Set.prototype))) throw STAGED_STORAGE_UNSUPPORTED;
      values=[];
      if(kind==='map'){
        copy=new StagedKeys(source,copies);
        Map.prototype.forEach.call(source,(v,k)=>{values.push(k,v);if(v instanceof Set)capture(v,'set');});
      }else{
        copy=new StagedMembers(source);
        Set.prototype.forEach.call(source,v=>values.push(v));
      }
    }else{
      keys=ownKeys(source);
      descriptors=keys.map(k=>desc(source,k));
      if(!Object.isExtensible(source))throw STAGED_STORAGE_UNSUPPORTED;
      if(kind==='array'){
        const length=source.length;
        if(proto!==Array.prototype || keys.length!==length+1 || keys[length]!=='length'
          || !descriptors[length]?.writable)throw STAGED_STORAGE_UNSUPPORTED;
        copy=[];
        for(let i=0;i<length;i++){
          const d=descriptors[i];
          if(keys[i]!==String(i) || !d || !('value' in d) || !d.writable || !d.configurable)throw STAGED_STORAGE_UNSUPPORTED;
          // Only a same-life physics transition can splice existing members.
          if(transitionBody)copy.push(d.value);
        }
      }else{
        if((proto!==Object.prototype && proto!==null)
          || descriptors.some(d=>!d || !('value' in d) || !d.writable || !d.configurable))throw STAGED_STORAGE_UNSUPPORTED;
        copy=Object.create(proto);
      }
    }
    copies.set(source,copy);originals.set(copy,source);nodes.push({source,copy,kind,keys,descriptors,values,proto});
    if(kind==='index' || kind==='record' || kind==='journal')for(let i=0;i<keys.length;i++){
      const k=keys[i],v=descriptors[i].value;
      copy[k]=copies.has(v)?copies.get(v):kind==='index' && k!=='_sourceList' && Array.isArray(v)?capture(v,'array')
        :kind==='index' && v instanceof Map?capture(v,'map'):kind==='index' && v instanceof Set?capture(v,'set')
        :kind==='index' && k==='laneVersions'?capture(v,'record'):kind==='journal' && v instanceof Uint32Array?capture(v,'typed'):v;
    }
    return copy;
  };
  const copiedEntities=capture(entities,'map'),copiedList=capture(list,'array'),copiedIndex=capture(index,'index'),copiedJournal=capture(journal,'journal');
  const inputs=captureStagedIndexInputs(entity,!!transitionBody);if(!inputs)return null;
  let projectedInputs=()=>true;
  if(transitionBody){
    const descriptors=Object.getOwnPropertyDescriptors(entity);
    descriptors.physicsBody={...descriptors.physicsBody,value:transitionBody};
    const projected=Object.create(Object.getPrototypeOf(entity),descriptors);
    projectedInputs=captureStagedIndexInputs(projected,true);if(!projectedInputs)return null;
    copiedEntities.set(entity.id,projected);
    for(const n of nodes)if(n.kind==='array')for(let i=0;i<n.copy.length;i++)if(n.copy[i]===entity)n.copy[i]=projected;
    if(!refreshEntityPhysicsIndex({entities:copiedEntities,entityIndex:copiedIndex},projected,entity.occupantGeneration))return null;
    if(!inputs() || !projectedInputs())return null;
    copiedEntities.set(entity.id,entity);
    for(const n of nodes)if(n.kind==='array')for(let i=0;i<n.copy.length;i++)if(n.copy[i]===projected)n.copy[i]=entity;
  }else{
    appendEntityIndex(copiedIndex,entity,entity.type === 'projectile' && entity.data?.kind === 'bullet');
    if(!inputs())return null;
    copiedEntities.set(entity.id,entity);copiedList.push(entity);
    copiedIndex._sourceList=copiedList;
    copiedIndex._sourceLength=list.length+copiedList.length;
  }
  markDirty({dirtyJournal:copiedJournal,entities:copiedEntities},entity.id,DIRTY.MEMBERSHIP|DIRTY.POSE);
  const storageCurrent=()=>nodes.every(n=>{
    if(Object.getPrototypeOf(n.source)!==n.proto)return false;
    const keys=ownKeys(n.source);
    if(n.kind==='typed'){
      if (n.source.length !== n.copy.length || keys.length !== n.copy.length) return false;
      for (let i = 0; i < n.copy.length; i++) if (n.source[i] !== n.copy[i]) return false;
      return true;
    }
    if(n.kind==='map' || n.kind==='set')return keys.length===0 && stagedEntriesCurrent(n);
    if(!Object.isExtensible(n.source) || keys.length!==n.keys.length)return false;
    for(let i=0;i<keys.length;i++){
      if(keys[i]!==n.keys[i] || !sameDescriptor(n.descriptors[i],desc(n.source,keys[i])))return false;
    }
    return true;
  });
  const current=()=>stagedOwnValue(state,'entities')===entities && stagedOwnValue(state,'entityList')===list
    && stagedOwnValue(state,'entityIndex')===index && stagedOwnValue(state,'dirtyJournal')===journal
    && inputs() && projectedInputs() && storageCurrent();
  const original=v=>originals.get(v)||v,actions=[];
  for(const n of nodes){
    if(n.kind==='array'){
      if(transitionBody){
        for(let i=0;i<n.copy.length;i++)if(i>=n.keys.length-1 || n.copy[i]!==n.descriptors[i].value){const value=n.copy[i];actions.push(()=>Object.defineProperty(n.source,String(i),{value,writable:true,enumerable:true,configurable:true}));}
        if(n.copy.length!==n.keys.length-1){const length=n.copy.length;actions.push(()=>Object.defineProperty(n.source,'length',{value:length}));}
      }else for(const value of n.copy)actions.push(()=>Array.prototype.push.call(n.source,value));
    }else if(n.kind==='map'){
      Map.prototype.forEach.call(n.copy,(value,key)=>{value=original(value);if(!Map.prototype.has.call(n.source,key) || Map.prototype.get.call(n.source,key)!==value)actions.push(()=>Map.prototype.set.call(n.source,key,value));});
    }else if(n.kind==='set'){
      Set.prototype.forEach.call(n.copy,value=>{if(!Set.prototype.has.call(n.source,value))actions.push(()=>Set.prototype.add.call(n.source,value));});
    }else if(n.kind==='typed'){
      // Grown columns publish by reference through the parent journal above.
      // Undo the in-place edits here before current() checks every original cell.
      for (let k = 0; k < n.values.length; k += 2) {
        const i = n.values[k], before = n.values[k + 1], value = n.copy[i];
        if (value === before) continue;
        n.copy[i] = before;
        actions.push(() => { n.source[i] = value; });
      }
    }else for(const key of ownKeys(n.copy)){
      const value=original(desc(n.copy,key).value),before=desc(n.source,key);
      if(!before || !Object.is(before.value,value))actions.push(()=>Object.defineProperty(n.source,key,{value,writable:true,enumerable:true,configurable:true}));
    }
  }
  return {current,publish(){for(const action of actions)action();}};
}


/** Prepared same-life physics membership using the existing classifier. The native caller
 * checks current before its final callback-free commit and publishes this retained delta
 * beside its source-body publication. This helper never changes entity/native authoring. */
export function prepareEntityPhysicsIndexPublication(state,entity,nextBody){
  try{
    const entities=stagedOwnValue(state,'entities'),list=stagedOwnValue(state,'entityList'),index=stagedOwnValue(state,'entityIndex');
    const id=stagedOwnValue(entity,'id'),life=stagedOwnValue(entity,'occupantGeneration');
    if(!index || stagedOwnValue(index,'__spacefaceEntityIndexV1')!==true || Map.prototype.get.call(entities,id)!==entity
      || stagedOwnValue(entity,'alive')!==true || !Number.isSafeInteger(life) || life<1
      || !Set.prototype.has.call(stagedOwnValue(index,'_indexedIds'),id) || !nextBody || typeof nextBody!=='object')return null;
    const plan=prepareStagedPublication(state,entities,list,index,entity,nextBody);if(!plan)return null;
    let published=false;
    return Object.freeze({current:()=>!published && stagedOwnValue(entity,'occupantGeneration')===life
      && Map.prototype.get.call(entities,id)===entity && plan.current(),publish(){if(published)return false;published=true;plan.publish();invalidateIndexMask(entity);return true;}});
  }catch(error){if(error===STAGED_STORAGE_UNSUPPORTED)return null;throw error;}
}

const deferredRemovalReasons = new WeakMap();

function noteRemovalReason(destroyed, entity, opts) {
  const deferredReason = deferredRemovalReasons.get(entity);
  if (deferredReason) {
    deferredRemovalReasons.delete(entity);
    destroyed.occupantGeneration = entity.occupantGeneration;
  }
  const reason = opts?.reason || deferredReason;
  if (reason) destroyed.reason = reason;
}

// Snapshot the mover lane in its original order. Flight also admits this same pose to the
// step grid, including sleeping hulls whose interpolation state can otherwise stay untouched.
function snapshotMovers(state, admitPose = null) {
  const movables = state.entityIndex.movables;
  for (let mi = 0; mi < movables.length; mi++) {
    const e = movables[mi];
    if (!e || !e.alive) continue;
    snapshotMover(state, e, admitPose);
  }
  const store = projectileStoreFor(state);
  if (store.boundCount) store.visitOrdered((e, slot) => {
    if (slot >= 0) snapshotMover(state, e, admitPose);
  });
}

function snapshotMover(state, e, admitPose) {
  const pos = e.pos;
  const x = pos.x, z = pos.z;
  if (admitPose) admitPose(e, x, z);
  const vel = e.vel, prev = e.prevPos;
  const changed = ColumnVec3.planarMotion(vel, prev, x, z) || e.prevRot !== e.rot
    || (e.isPlayer && (prev.y !== pos.y || e.prevPitch !== e.pitch || e.prevBank !== e.bank));
  if (!changed && e.physicsSleeping === true && !e.flags?.noInterp) {
    const swy = +e.angVel || 0;
    if (swy * swy <= 1e-8) return;
  }
  if (prev instanceof ColumnVec3) prev.set(x || 0, pos.y || 0, z || 0);
  else prev.copy(pos);
  e.prevRot = e.rot;
  e.prevBank = e.bank;
  e.prevPitch = e.pitch;
  if (changed) markSnapshotPose(state, e.id);
}

// Both the ordered projectile iterator and the mover loop admit only live bodies.
// Only a clock reaching its deadline can turn this visit into a removal.
function advanceLifetime(state, e, store, slot, dt, life) {
  if (life !== Infinity) {
    const remaining = life - dt;
    if (slot >= 0) store.life[slot] = remaining;
    else e.ttl = remaining;
    if (remaining <= 0) return expireBody(state, e, store);
  }
  const data = e.data, due = data?.despawnAt;
  if (due == null || !(state.simTime >= due)) return false;
  const release = data.despawnAtReason;
  if (release?.at === due && typeof release.reason === 'string') deferredRemovalReasons.set(e, release.reason);
  return expireBody(state, e, store);
}

function expireBody(state, e, store) {
  e.alive = false;
  if (e.type === 'projectile') store.retire(e);
  noteActivityEntityDied(state, e);
  markDirty(state, e.id, DIRTY.MEMBERSHIP);
  return true;
}

function markMovedPose(state, e, transforms) {
  // A body can start moving even when no expiry clock is running.
  // Column writes are stamped; replaced and plain vectors still compare.
  if (!isDirty(state, e.id, DIRTY.POSE)) {
    const pos = e.pos, prev = e.prevPos;
    const moved = pos && prev && !ColumnVec3.poseUnwritten(transforms, pos, prev)
      && (pos.x !== prev.x || pos.z !== prev.z || (e.isPlayer && pos.y !== prev.y));
    if ((moved || (e.prevRot != null && e.rot !== e.prevRot)) && e.alive) markDirty(state, e.id, DIRTY.POSE);
  }
}

export const core = {
  name: 'core',
  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.presentationJournal = ctx.presentationJournal || null;
    this._lastDay = 0;
    this._presentationPausedForDock = false;
    this._presentationJournalErrorCount = 0;
    if (Array.isArray(this._presentationJournalUnsubscribes)) {
      for (const unsubscribe of this._presentationJournalUnsubscribes) unsubscribe();
    }
    this._presentationJournalUnsubscribes = [];

    const state = this.state, bus = this.bus;
    let privateSpawnEpoch = {};
    let newGameRebuildRequested = false;
    let newGameRebuildGeneration = -1;
    let newGameRebuildFailures = -1;
    const clearNewGameRebuildExpectation = () => {
      newGameRebuildRequested = false;
      newGameRebuildGeneration = -1;
      newGameRebuildFailures = -1;
    };
    const publishPresentation = (method, entity) => {
      const journal = this.presentationJournal;
      if (!journal || typeof journal[method] !== 'function') return 0;
      try {
        return journal[method](state.tick, entity);
      } catch (error) {
        this._presentationJournalErrorCount++;
        try { journal.requestRebuild?.('owner-publication-error'); } catch (_) { /* derived only */ }
        dedupError(`core/journal-${method}`, `[core] presentation journal ${method} failed:`, error);
        return 0;
      }
    };
    const requestPresentationRebuild = (reason) => {
      const journal = this.presentationJournal;
      if (!journal || typeof journal.requestRebuild !== 'function') return;
      try { journal.requestRebuild(reason); }
      catch (_) { this._presentationJournalErrorCount++; }
    };
    this._publishPresentation = publishPresentation;
    if (this.presentationJournal) {
      this._presentationJournalUnsubscribes.push(bindDressingPresentation(state, (method, row) => {
        const journal = this.presentationJournal;
        // A restored actor can reclaim the numeric ID of dormant scenery.
        // Retiring that scenery must never retire the actor. During a rebuild
        // the journal itself handles removals from the in-progress snapshot.
        if (method === 'recordDestroy' && !journal.needsRebuild?.()
            && journal.getActiveGenerationFor?.(row) === 0) return;
        publishPresentation(method, row);
      }));
    }

    const constructEntity = (spec, fence = null) => {
      const e = makeEntity(spec, state.transforms);
      try {
      if(fence && !fence())throw new Error('staged_spawn_superseded');
      // Measured skins ride fixed bodies and eligible solid dynamics alike; authored physicsBody
      // geometry (shape, collisionProxyManifest, useMeasuredSkin:false) opts out — Package C.
      // Survival-room furniture is represented as `station` for shared collision/material rules,
      // but an anonymous room toy has authored primitive geometry rather than station artwork.
      // Do not let modelTruth's default trade-hub identity replace that geometry. Explicit visual
      // station identities still take their measured skins, and body manifests resolve below.
      const anonymousArenaToy = e?.type === 'station'
        && e.data?.roomOwner === 'survival-arena'
        && typeof e.data.roomToyId === 'string'
        && !(e.data.archetypeGlb || e.data.stationTypeId || e.data.placeId);
      if (anonymousArenaToy && e.physicsBody && typeof e.physicsBody === 'object'
        && e.physicsBody.useMeasuredSkin !== false) {
        e.physicsBody = { ...e.physicsBody, useMeasuredSkin: false };
      }
      const measuredSkin = e && e.collides !== false && measuredSkinAllowedFor(e)
        ? modelTruthProxyManifest(e)
        : null;
      if (measuredSkin) {
        const declared = e.data && e.data.collisionProxy;
        if (!declared || declared === 'station_ring_hub' || declared === 'helios_trade_hub' || declared === 'gate_jump_ring') {
          e.data = e.data || {};
          e.data.collisionProxy = measuredSkin.id;
        }
      }
      if(fence && !fence())throw new Error('staged_spawn_superseded');
      initializePresentationAdmission(e);
      if(fence && !fence())throw new Error('staged_spawn_superseded');
      const reserved = Number.isSafeInteger(spec && spec.id) && spec.id > 0 ? spec.id : 0;
      if(fence && !fence())throw new Error('staged_spawn_superseded');
      const id = reserved && !state.entities.has(reserved)
        ? reserved
        : allocateEntityId(state);
      e.id = id;
      // A reserved id and a freeIds recycle are both a new occupant of that number.
      stampOccupantGeneration(state, e);
      stampAttackSource(state, e);
      bindEntityTransform(state.transforms, e, id);
      return e;
      } catch (error) { releaseEntityTransform(state.transforms, e); throw error; }
    };
    const publishIndexed = (index, e, gun = null) => {
      const id = e.id;
      if (e.type === 'projectile') bindBoltColumns(e, state.tick, projectileStoreFor(state), gun);
      if (gun) stampAttackSource(state, e);
      const entities = state.entities, hadKey = entities.has(id);
      entities.set(id, e);
      noteEntityMapAdd(entities, e, hadKey);
      state.entityList.push(e);
      recordStepSpatialSpawn(state, e, true);
      noteEntityListPush(state.entityList, e);
      appendEntityIndex(index, e);
      markEntityIndexSourceSynced(index, state.entityList);
      markDirty(state, e.id, DIRTY.MEMBERSHIP | DIRTY.POSE);
      publishPresentation('recordSpawn', e);
      noteActivityEntitySpawned(state, e);
    };
    const announceSpawn = e => bus.emit('entity:spawned', { id: e.id, type: e.type, entity: e });
    const spawnIndexed = (spec, plainGun) => {
      const index = ensureEntityIndex(state);
      const e = plainGun ? makeGunBoltView(spec, allocateEntityId(state), true) : constructEntity(spec);
      if (plainGun) stampOccupantGeneration(state, e);
      publishIndexed(index, e, plainGun ? spec : null);
      announceSpawn(e);
      return e;
    };
    // Fracture siblings get fresh ids. Construct every body privately, then publish
    // the entire group and settle its reservation before the first spawn listener.
    const spawnEntityBatch = (specs, settle) => {
      const index = ensureEntityIndex(state);
      const bodies = [];
      try {
        for (const spec of specs) {
          if (spec.id != null) throw new TypeError('Batch spawns require fresh ids');
          const body = constructEntity(spec);
          bodies.push(body);
          if (bodies.some(other => other !== body && other.id === body.id)) {
            throw new Error('Duplicate batch entity id');
          }
        }
      } catch (error) {
        for (const body of bodies) releaseEntityTransform(state.transforms, body);
        throw error;
      }
      for (const body of bodies) publishIndexed(index, body);
      settle(bodies);
      for (const body of bodies) announceSpawn(body);
      return bodies;
    };
    const spawnEntity = (spec) => spawnIndexed(spec, false);
    const spawnGunBolt = (spec) => spawnIndexed(spec, true);
    // The normal allocator/constructor is shared; only publication is staged.
    const stageEntitySpawn = (spec) => {
      const index = ensureEntityIndex(state);
      const entities=state.entities,list=state.entityList,epoch=privateSpawnEpoch,laneEpoch=index.laneEpoch;
      const context=()=>stagedOwnValue(this,'state')===state && privateSpawnEpoch===epoch && stagedOwnValue(state,'entities')===entities
        && stagedOwnValue(state,'entityList')===list && stagedOwnValue(state,'entityIndex')===index && stagedOwnValue(index,'laneEpoch')===laneEpoch;
      const entity=constructEntity(spec,context),id=entity.id,life=entity.occupantGeneration;
      let phase='pending',prepared=null,abortAttempted=false;
      const identityCurrent=()=>phase!=='aborted' && context() && stagedOwnValue(entity,'id')===id && stagedOwnValue(entity,'occupantGeneration')===life && stagedOwnValue(entity,'alive')===true
        && (phase==='committed'?Map.prototype.get.call(entities,id)===entity:!Map.prototype.has.call(entities,id));
      const current=()=>identityCurrent() && (()=>{const length=stagedOwnValue(list,'length');let present=false;
          if(!Number.isSafeInteger(length))return false;
          for(let i=0;i<length;i++){const d=Object.getOwnPropertyDescriptor(list,String(i));if(!d || !('value' in d))return false;if(d.value===entity)present=true;}
          return phase==='committed'?present:!present;})();
      const abort=()=>{if(phase==='committed' || abortAttempted)return false;abortAttempted=true;phase='aborted';releaseEntityTransform(state.transforms,entity);if(prepared)Reflect.apply(prepared.abort,prepared.receiver,[]);return true;};
      const commit=(contract)=>{
        if(phase!=='pending')return false;phase='preparing';
        try {
          const methods={};
          for(const key of ['preflight','commit','abort']) {
            const d=Object.getOwnPropertyDescriptor(contract||{},key);
            if(!d || !('value' in d) || typeof d.value!=='function'){abort();return false;}
            methods[key]=d.value;
          }
          prepared={...methods,receiver:contract};
          if(!current()){abort();return false;}
          let publication;
          try {publication=prepareStagedPublication(state,entities,list,index,entity);}
          catch(error){if(error!==STAGED_STORAGE_UNSUPPORTED)throw error;abort();return false;}
          if(!publication || !identityCurrent() || !publication.current()
            || Reflect.apply(prepared.preflight,prepared.receiver,[])!==true || !identityCurrent() || !publication.current()
            || Reflect.apply(prepared.commit,prepared.receiver,[])!==true || !identityCurrent() || !publication.current()){abort();return false;}
          // Native commit and this delta are a callback-free publication boundary. The
          // existing classifier and all growth/allocation already ran on private storage.
          publication.publish();phase='committed';
          // Nested predicate reads (e.g. weapons[0] fit) cannot be fenced by the
          // top-level retention above; resync tag lanes from the live entity so
          // membership reflects post-callback values, not the prepared snapshot.
          syncEntityTagsInIndex(index,entity);
          bindBoltColumns(entity, state.tick, projectileStoreFor(state));
          recordStepSpatialSpawn(state, entity, true);
          // Query side tables (list position, Map sequence) follow the published push/set.
          if(list[list.length-1]===entity)noteEntityListPush(list,entity);
          noteEntityMapAdd(entities,entity,false);
          publishPresentation('recordSpawn',entity);
          noteActivityEntitySpawned(state,entity);
          if(current())bus.emit('entity:spawned',{id,type:entity.type,entity});
          return true;
        } catch(error){if(phase!=='committed' && !abortAttempted)abort();throw error;}
      };
      return Object.freeze({entity,current,commit,abort,get committed(){return phase==='committed';}});
    };
    const getEntity = (id) => state.entities.get(id) || null;
    const removeEntity = (id, opts) => {
      const e = state.entities.get(id);
      if (!e) return false;
      if (e.alive !== false && opts?.immediate !== true && typeof opts?.reason === 'string' && opts.reason) {
        deferredRemovalReasons.set(e, opts.reason);
      }
      e.alive = false;
      if (e.type === 'projectile') projectileStoreFor(state).retire(e);
      noteActivityEntityRetired(state, e);
      if (opts && opts.immediate === true) {
        const hintedIndex = Number.isInteger(opts.index) ? opts.index : -1;
        const index = state.entityList[hintedIndex] === e
          ? hintedIndex
          : state.entityList.indexOf(e);
        if (index >= 0) this._removeEntityAtIndex(index, state, opts);
      }
      return true;
    };
    // Multi-corpse removal for sweep/despawn bursts; indices are list positions, applied
    // highest-first exactly like the callers' reverse walks.
    const removeEntitiesAtIndices = (indices, opts) => this._removeEntitiesAtIndices(indices, state, opts);
    const queryRadius = (pos, r, out, domain) => domain === 'craftAndPayloads'
      ? queryCraftAndPayloadCenters(state, pos, r, out)
      : queryCollidableCenters(state, pos, r, out);
    const player = () => state.entities.get(state.playerId) || null;
    const initialIndex = ensureEntityIndex(state);
    if (!projectileStoreFor(state).adopted) restoreProjectileStore(state, initialIndex.projectiles);

    // INTERIM pacing policy for the nemesis packet (Counterexample), pending the tension-director
    // deliverable. Deterministic, read-only over state: it approves or refuses a reserved
    // named-rival beat and NEVER spawns ships or spends the ship budget itself — the encounter
    // host owns spawning and separately re-checks budget/placement. All time is simulation time.
    // Refusals are fail-closed: the engine waits and retries (15 s) rather than spawning.
    const NEMESIS_MIN_SIM_TIME = 180; // earliest first announcement (LIMITS contract, seconds)
    // The rival wing lands ~1150 WU from the pilot; inside this radius of any station the beat
    // would open on its doorstep.
    const NEMESIS_DOORSTEP_WU = 2000;
    const stationWithin = (s, pos, radius) => {
      if (!pos) return false;
      const index = s.entityIndex;
      const list = index && Array.isArray(index.stations) ? index.stations : (s.entityList || []);
      const r2 = radius * radius;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
        const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z;
        if (dx * dx + dz * dz <= r2) return true;
      }
      return false;
    };
    const canStartNemesisEncounter = (request, currentState) => {
      const s = currentState || state;
      if (!s || s.mode !== 'flight') return false;
      if (!(Number(s.simTime) >= NEMESIS_MIN_SIM_TIME)) return false;
      // Same-sector token: the request is anchored to the sector it was announced in.
      const currentSector = s.world && s.world.currentSectorId || '';
      if (!currentSector || !request || request.sectorId !== currentSector) return false;
      // Living player above the 45% recovery threshold (the host re-checks this independently).
      const self = s.entities && s.entities.get(s.playerId);
      if (!self || self.alive === false) return false;
      const hullMax = Number.isFinite(self.hullMax) && self.hullMax > 0 ? self.hullMax : self.hull;
      if (!(Number(self.hull) > 0) || !(self.hull / Math.max(1, hullMax) > 0.45)) return false;
      // Protected onboarding (read-only check): the tutorial rail owns the opening minutes.
      const onboarding = s.onboarding;
      if (onboarding && onboarding.active && !onboarding.finished) return false;
      // Docked or dock-adjacent: never open a boss beat at the station's doorstep.
      if (self.flags && self.flags.docked) return false;
      if (s.ui && s.ui.docked === true) return false;
      // The corridor readout falls back to 'approach' anywhere in a sector with a manifest station
      // (its far latch then holds it there), so only its engaged phases mean docking; nearness to
      // any station is the doorstep. Vetoing 'approach' kept Orra out of all of Helios Prime.
      const corridor = s.dockingCorridor;
      const dockPhase = corridor && corridor.phase;
      if (dockPhase === 'corridor' || dockPhase === 'capture' || dockPhase === 'berthed') return false;
      if (stationWithin(s, self.pos, NEMESIS_DOORSTEP_WU)) return false;
      // No other major encounter: survival/crucible/swarm runs and an already-live rival beat
      // each veto. Mission-owned set pieces stay authored by their own directors this interim.
      const run = s.run;
      if (run && run.kind && run.phase !== 'inactive') return false;
      // A live rival beat vetoes a second one. The pending request under approval IS this beat:
      // vetoing every pending request refused each deployment, so Orra never arrived and the
      // announcement retried every 15 s forever.
      const rivalMemory = s.nemesis;
      const pending = rivalMemory && rivalMemory.pending;
      if (rivalMemory && (rivalMemory.active
        || (pending && pending.id !== request.requestId))) return false;
      return true;
    };

    const markEntityVisualChanged = (entityOrId) => {
      const entity = typeof entityOrId === 'object'
        ? entityOrId
        : state.entities.get(entityOrId);
      markPlayerVisualRevision(entity);
      return entity ? publishPresentation('recordVisual', entity) : 0;
    };
    // Deferred corpse-decoration spawn jobs (paid from the spawn ledger). A job is a plain
    // thunk that calls helpers.spawnEntity itself; the queue is owned by the step (cleared on
    // state teardown below), FIFO, and never capacity-dropped. stageEntitySpawn was evaluated
    // for this and is not the right tool: its contract is atomic publication inside one
    // synchronous spawn call, not cross-callback deferral.
    const deferredSpawnJobs = [];
    this._deferredSpawnJobs = deferredSpawnJobs;
    // Head-index drain cursor for _drainDeferredSpawnJobs (shift() was O(queue)
    // per job — every call memmoved the tail). The head walks forward; the array
    // retires whole when the drain catches up. Every queue-clear below resets
    // both.
    this._deferredSpawnJobsHead = 0;
    this._drainingDeferredSpawnJobs = false;
    const clearDeferredSpawnJobs = () => {
      for (let i = this._deferredSpawnJobsHead; i < deferredSpawnJobs.length; i++) {
        deferredSpawnJobs[i]?.cancel?.();
      }
      deferredSpawnJobs.length = 0;
      this._deferredSpawnJobsHead = 0;
    };
    this._clearDeferredSpawnJobs = clearDeferredSpawnJobs;
    const deferEntitySpawnJob = (job, units) => {
      if (typeof job !== 'function') return false;
      // An indivisible job never waits for more than a whole tick's available work.
      job._spawnUnits = Number.isFinite(units) && units > 0
        ? Math.min(SPAWN_UNITS_PER_TICK, Math.ceil(units)) : SPAWN_CHIP_UNITS;
      deferredSpawnJobs.push(job);
      return true;
    };
    // The one spawn ledger (see SPAWN_UNITS_PER_TICK). Tick-keyed and transient: it is re-zeroed
    // on the first call of each sim tick and is never saved.
    const spawnLedger = { tick: -1, spent: 0 };
    const touchLedger = () => {
      const tick = state.tick | 0;
      if (spawnLedger.tick !== tick) { spawnLedger.tick = tick; spawnLedger.spent = 0; }
    };
    this._spawnLedger = {
      get spawnUnitsThisTick() { return spawnLedger.tick === (state.tick | 0) ? spawnLedger.spent : 0; },
      unitsLeft: () => { touchLedger(); return Math.max(0, SPAWN_UNITS_PER_TICK - spawnLedger.spent); },
      charge: (units) => { touchLedger(); spawnLedger.spent += Math.max(0, units | 0); },
      chargeHulls: (n) => { touchLedger(); spawnLedger.spent += Math.max(0, n | 0) * SPAWN_HULL_UNITS; },
      // Reserve the head before a wave consumes all the credits. A job born after
      // the last hull was admitted gets first claim next tick instead of an overdraft.
      hullsFit: () => {
        touchLedger();
        const head = deferredSpawnJobs[this._deferredSpawnJobsHead];
        const left = SPAWN_UNITS_PER_TICK - spawnLedger.spent;
        return Math.floor(Math.max(0, left - (head ? head._spawnUnits : 0)) / SPAWN_HULL_UNITS);
      },
    };
    // Destruction receipts stay plain per-corpse literals: the burst fix for this channel is
    // the coalesced entity:destroyedBatch fanout above the queue, not record pooling. A leased
    // record would force every one of the channel's ~80 synchronous subscribers to promise it
    // never holds the receipt past dispatch — an unenforceable contract against feature hosts
    // that legitimately keep receipts for cross-step settlement — for the price of two small
    // allocations per corpse. Fresh literals keep retention safe for every listener.
    Object.assign(ctx.helpers, {
      spawnEntity, spawnEntityBatch, spawnGunBolt, stageEntitySpawn, getEntity, removeEntity, removeEntitiesAtIndices, queryRadius, player,
      entityIndex: () => ensureEntityIndex(state),
      markEntityVisualChanged,
      requestPresentationRebuild,
      mulberry32, hash32, wrapAngle,
      canStartNemesisEncounter,
      deferEntitySpawnJob,
      spawnLedger: Object.freeze({
        unitsPerTick: SPAWN_UNITS_PER_TICK,
        hullUnits: SPAWN_HULL_UNITS,
        chipUnits: SPAWN_CHIP_UNITS,
        unitsLeft: () => this._spawnLedger.unitsLeft(),
        charge: (units) => this._spawnLedger.charge(units),
        chargeHulls: (n) => this._spawnLedger.chargeHulls(n),
        hullsFit: () => this._spawnLedger.hullsFit(),
        // A fracture must mint its first chip to establish the event's live piece id.
        chipsFit: () => Math.max(1, Math.floor(this._spawnLedger.unitsLeft() / SPAWN_CHIP_UNITS)),
      }),
      pendingEntitySpawnJobs: () => deferredSpawnJobs.length - (this._deferredSpawnJobsHead | 0),
      // The lifetimeSweep drain, exposed so harnesses that drive a partial step (tests,
      // headless owners) can materialize owed decoration exactly where the sweep would.
      drainEntitySpawnJobs: () => this._drainDeferredSpawnJobs(),
    });
    this.helpers = ctx.helpers;

    this._presentationJournalUnsubscribes.push(
      // Force-kill command (missions/console).
      bus.on('entity:kill', ({ id, killerId }) => {
        const e = state.entities.get(id);
        if (e && e.alive) {
          e.alive = false; e._killerId = killerId;
          if (e.type === 'projectile') projectileStoreFor(state).retire(e);
          noteActivityEntityRetired(state, e);
        }
      }),
      bus.on('entity:spawnRequest', ({ spec }) => spawnEntity(spec)),
      bus.on('ship:appearanceChanged', ({ id }) => markEntityVisualChanged(id)),
      bus.on('save:restoring', () => {privateSpawnEpoch={};clearNewGameRebuildExpectation();clearDeferredSpawnJobs();requestPresentationRebuild('save-restoring');}),
      // Hard sector exits retire the decoration queue too: a job captured old-sector
      // markers, and the marker row is what rematerializes the body on the next enter.
      // Continuous membership handoffs keep the world (and the queue) intact.
      bus.on('sector:exit', (p) => {
        if (!(p && (p.continuous || p.noTeleport))) clearDeferredSpawnJobs();
      }),
      // Continue restores simTime without reconstructing core. Re-anchor the day boundary so the
      // first preStep cannot invent a multi-day day:tick from _lastDay still sitting at 0.
      bus.on('save:loaded', () => {
        this.syncDayBoundaryFromSimTime(state);
        clearNewGameRebuildExpectation();
        requestPresentationRebuild('save-loaded');
      }),
      bus.on('game:exitToMenu', clearNewGameRebuildExpectation),
      bus.on('game:startFailed', clearNewGameRebuildExpectation),
      // A same-sector teleport (world.relocatePlayerInSector) writes pos and prevPos together, so
      // the per-tick recordTransformIfChanged never sees it, and the render pose blend has no
      // continuous source across it. A parked hull stayed at the old spot with the camera on it
      // (measured: Helios capture 1915 WU from the sim pose for 55 s). Re-seed like a sector entry.
      bus.on('world:playerRelocated', () => requestPresentationRebuild('player-relocated')),
      bus.on('game:new', () => {
        privateSpawnEpoch = {};
        clearNewGameRebuildExpectation();
        clearDeferredSpawnJobs();
        requestPresentationRebuild('game-new');
      }),
      bus.on('game:newGame', () => {
        privateSpawnEpoch = {};
        clearDeferredSpawnJobs();
        requestPresentationRebuild('game-new');
        // Scope game:started suppression to this boot's one successful rebuild.
        // A pending/failed attempt, or an extra rebuild after a later request, must
        // reach game:started instead of being swallowed by an old expectation.
        const journal = this.presentationJournal;
        newGameRebuildRequested = true;
        newGameRebuildGeneration = journal?.getRebuildGeneration?.() ?? -1;
        newGameRebuildFailures = journal?.getRebuildFailureCount?.() ?? -1;
      }),
      bus.on('game:started', () => {
        const journal = this.presentationJournal;
        const pending = journal?.needsRebuild?.() === true;
        const generation = journal?.getRebuildGeneration?.() ?? -1;
        const failures = journal?.getRebuildFailureCount?.() ?? -1;
        const matched = newGameRebuildRequested && !pending
          && generation === newGameRebuildGeneration + 1
          && failures === newGameRebuildFailures;
        clearNewGameRebuildExpectation();
        if (matched) return;
        requestPresentationRebuild('game-started');
      }),
    );
  },

  /**
   * Align the day-boundary cursor with the authoritative sim clock.
   * Used after Continue/load so restored simTime does not look like N days of elapsed time.
   */
  syncDayBoundaryFromSimTime(state = this.state) {
    if (!state) return;
    const day = Math.max(0, Math.floor((Number(state.simTime) || 0) / DAY_SECONDS));
    this._lastDay = day;
    state.days = day;
  },

  destroy() {
    this._clearDeferredSpawnJobs?.();
    releaseProjectileStore(this.state);
    if (Array.isArray(this._presentationJournalUnsubscribes)) {
      for (const unsubscribe of this._presentationJournalUnsubscribes) unsubscribe();
      this._presentationJournalUnsubscribes.length = 0;
    }
    this._publishPresentation = null;
    this.presentationJournal = null;
  },

  // Prelude: advance clocks and snapshot interpolation state. Called by registry.step().
  preStep(dt, state) {
    state.tick++;
    state.simTime += dt;
    state.meta.playtimeS += dt;
    const index = ensureEntityIndex(state);
    refreshVolatileEntityIndex(index, state);
    beginDirtyTick(state, state.tick);
    if (state.mode === 'flight') buildStepSpatialQuery(state, snapshotMovers);
    else snapshotMovers(state);
    // Every mover's prevPos now agrees with pos; table writes from here on are this step's motion.
    state.transforms?.beginPoseBoundary();
    stampNearWorkBudget(state);
    index.ready = true;
    if (entityQueryVerifyEnabled()) auditEntityQueries(state);
    const day = Math.floor(state.simTime / DAY_SECONDS);
    if (day !== this._lastDay) {
      const elapsed = day - this._lastDay;
      this._lastDay = day;
      state.days = day;
      // Forward boundaries notify consumers. A backward jump means the clock was reset (New Game)
      // while core kept the prior cursor — adopt silently instead of emitting a negative/zero catch-up.
      // The arena shares simTime but has no campaign payday, war or sector planning.
      // Keep the cursor above current so leaving a run cannot replay those days.
      if (elapsed > 0 && !isRunSealed(state)) {
        this.bus.emit('day:tick', { days: day, elapsed });
      }
    }
  },

  _removeEntityAtIndex(i, state, opts) {
    const list = state.entityList, e = list[i];
    if (!e) return false;
    const wasSynced = entityIndexSourceSynced(state.entityIndex, list);
    retireEntity(this, state, list, i, e, opts, null);
    settleEntityIndexSource(state.entityIndex, list, wasSynced);
    return true;
  },

  // Defer index and pointer cleanup so a burst of deaths costs one scan per lane.
  _removeEntitiesAtIndices(indices, state, opts) {
    const list = state.entityList;
    if (!Array.isArray(list) || !indices || indices.length === 0) return 0;
    const wasSynced = entityIndexSourceSynced(state.entityIndex, list);
    // Copy before sorting unless caller guarantees strictly descending unique indices
    // (lifetimeSweep after collectDeathIndices; world residency teardown via
    // _destroyEntitiesAtIndices, which normalizes once in the producer). General
    // callers keep this defensive Set+sort and are never mutated.
    if (!(opts && opts.sortedUniqueDesc === true)) {
      indices = [...new Set(indices)].sort((a, b) => b - a);
    }
    const corpses = this._corpseScratch || (this._corpseScratch = []);
    corpses.length = 0;
    const recycledIds = this._recycledIdScratch || (this._recycledIdScratch = new Set());
    recycledIds.clear();
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      const e = list[i];
      if (!e) continue;
      retireEntity(this, state, list, i, e, opts, recycledIds);
      corpses.push(e);
    }
    if (recycledIds.size > 0) {
      if (recycledIds.size === 1) {
        for (const id of recycledIds) clearRecycledEntityPointers(state, id);
      } else clearRecycledPointers(state, null, recycledIds);
      recycledIds.clear();
    }
    const count = corpses.length;
    if (count === 0) return 0;
    removeEntitiesFromIndex(state.entityIndex, corpses);
    corpses.length = 0;
    settleEntityIndexSource(state.entityIndex, list, wasSynced);
    return count;
  },

  // Drain enqueued corpse-decoration spawn jobs against the spawn ledger: each job pays its
  // units (a chip is one). A job that throws goes back to the
  // front and the next step tries it again, up to SPAWN_JOB_MAX_ATTEMPTS tries in all. Only a
  // job that keeps failing is dropped — its caller's durable record (wreck marker, manifest
  // stamp) is what rematerializes the body on the next sector entry.
  _drainDeferredSpawnJobs() {
    const jobs = this._deferredSpawnJobs;
    if (!jobs || jobs.length === 0 || this._drainingDeferredSpawnJobs) return 0;
    const ledger = this._spawnLedger;
    let ran = 0;
    // A callback may append jobs, fail, or synchronously request another drain.
    // One owner advances the cursor, so a failed head never loses its FIFO spot.
    this._drainingDeferredSpawnJobs = true;
    try {
      while (true) {
        const head = this._deferredSpawnJobsHead | 0;
        if (head >= jobs.length) break;
        const job = jobs[head];
        const chargeTo = (ledger?.spawnUnitsThisTick || 0) + job._spawnUnits;
        if (ledger ? chargeTo > SPAWN_UNITS_PER_TICK : ran > 0) break;
        if (job.ready && !job.ready()) break;
        jobs[head] = null;
        this._deferredSpawnJobsHead = head + 1;
        try { job(); }
        catch (err) {
          const tries = (job._spawnJobTries | 0) + 1;
          job._spawnJobTries = tries;
          if (tries < SPAWN_JOB_MAX_ATTEMPTS) {
            // Back to the front, ahead of everything queued behind it. The drain stops here so
            // the job keeps its turn and spends one try per step.
            jobs[head] = job;
            this._deferredSpawnJobsHead = head;
            dedupError('core/spawn-job', `[core] deferred spawn job failed (try ${tries} of ${SPAWN_JOB_MAX_ATTEMPTS}; retried next step):`, err);
            ran += 1;
            break;
          }
          job.cancel?.();
          dedupError('core/spawn-job-dropped', `[core] deferred spawn job failed ${tries} times and is dropped:`, err);
        } finally {
          // A deferred fracture charges its own pieces. Only settle the unpaid
          // part of the job so its first chip is never billed twice.
          if (ledger && ledger.spawnUnitsThisTick < chargeTo) ledger.charge(chargeTo - ledger.spawnUnitsThisTick);
        }
        ran += 1;
      }
    } finally {
      this._drainingDeferredSpawnJobs = false;
    }
    const consumed = this._deferredSpawnJobsHead;
    if (consumed >= jobs.length) {
      jobs.length = 0;
      this._deferredSpawnJobsHead = 0;
    } else if (consumed >= 256 && consumed * 2 >= jobs.length) {
      // A steady drip of kills may never empty the queue. Reclaim the spent
      // prefix only when there are fewer live entries to move than jobs paid.
      jobs.copyWithin(0, consumed);
      jobs.length -= consumed;
      this._deferredSpawnJobsHead = 0;
    }
    return ran;
  },

  // End-of-step: TTL/despawn, sweep dead entities, recycle ids, flush deferred events.
  lifetimeSweep(dt, state) {
    const docked = !!(state.ui && state.ui.docked);
    if (docked !== this._presentationPausedForDock) {
      this._presentationPausedForDock = docked;
      if (!docked) {
        const journal = this.presentationJournal;
        if (journal && typeof journal.requestRebuild === 'function') {
          try { journal.requestRebuild('undock-resume'); }
          catch (_) { this._presentationJournalErrorCount++; }
        }
      }
    }
    const list = state.entityList;
    const transforms = state.transforms;
    // Deferred spawns participate in this step's clocks and death publication.
    this._drainDeferredSpawnJobs();
    const index = state.entityIndex?.__spacefaceEntityIndexV1 ? state.entityIndex : ensureEntityIndex(state);
    // A list someone else pushed into stays unsynced here; the next preStep rebuilds it.
    if (!index.ready) reconcileEntityIndexSource(index, list, state);
    const clocks = index.movables;
    // Detonations, pickups and other short-lived lanes run every mover's
    // clock. Otherwise only wrecks, rocks and explicit deadlines can expire.
    const clocksRunning = !shortLivedClockLanesEmpty(index);
    const store = projectileStoreFor(state);
    if (store.boundCount > 0) {
      // Bound shots own one lifetime boundary here, directly from their live slots,
      // ahead of the mover lane. Expiry hands the same entity to the ordinary
      // removal path below, which frees its slot in corpse order; this pass
      // never frees rows itself. A bound shot sits in the projectiles lane, so
      // its presence already runs the short-lived clocks; boundCount keeps the
      // same clock for a store-only row that lane cannot see.
      store.visitOrdered((e, slot) => {
        if (slot >= 0 && !advanceLifetime(state, e, store, slot, dt, store.life[slot])) markMovedPose(state, e, transforms);
      });
    }
    for (let i = 0; i < clocks.length; i++) {
      const e = clocks[i];
      if (!e || e.id === state.playerId || !e.alive) continue;
      // Inspect late, unjournaled deadlines even on a quiet tick. Leave
      // unrelated ttl getters untouched and read a wreck's clock only once.
      const scheduled = clocksRunning || e.data?.despawnAt != null;
      if (scheduled || e.type === 'wreck' || e.type === 'asteroid') {
        const life = e.ttl;
        if ((scheduled || life !== Infinity) && advanceLifetime(state, e, store, -1, dt, life)) continue;
      }
      markMovedPose(state, e, transforms);
    }
    const corpseIndices = this._lifetimeCorpseIndices || (this._lifetimeCorpseIndices = []);
    collectDeathIndices(state, corpseIndices);
    // The worker table already publishes the poses of every journaled life. Skip the dirty
    // roster and its entity lookups there, but keep gameplay dirty bits and life events intact.
    const journal = this.presentationJournal;
    if (!this._presentationPausedForDock && typeof journal?.recordTransformIfChanged === 'function'
        && (typeof journal.wantsTransformRecords !== 'function' || this._publishPresentation?.('wantsTransformRecords'))) {
      const dirty = collectDirtyIds(
        state,
        DIRTY.MEMBERSHIP | DIRTY.POSE,
        this._lifetimeDirty || (this._lifetimeDirty = []),
      );
      const entities = state.entities;
      const player = entities && typeof entities.get === 'function' ? entities.get(state.playerId) : null;
      if (player && player.alive && isMovableEntity(player)) {
        this._publishPresentation?.('recordTransformIfChanged', player);
      }
      for (let i = 0; i < dirty.length; i++) {
        const e = entities && typeof entities.get === 'function' ? entities.get(dirty[i]) : null;
        if (!e || e.id === state.playerId || !e.alive) continue;
        if (isMovableEntity(e)) this._publishPresentation?.('recordTransformIfChanged', e);
      }
    }
    const tier1 = state.perfRuntime && state.perfRuntime.tier1;
    if (tier1 && tier1.isEnabled()) {
      tier1.countEntityVisits(clocks.length + list.length, 'lifetime-sweep');
    }
    if (corpseIndices.length === 1) this._removeEntityAtIndex(corpseIndices[0], state);
    else if (corpseIndices.length > 1) this._removeEntitiesAtIndices(corpseIndices, state, { sortedUniqueDesc: true });
    // The removal paths settle the source stamp themselves: synced stays synced, and an index a
    // foreign list write left unsynced stays unsynced so the next preStep rebuilds it. Stamping it
    // synced here used to hide a mid-step foreign push from every lane until the next rebuild.
    if (entityQueryVerifyEnabled()) auditEntityQueries(state);
    flushStepSpatialCounters(state, state.perfRuntime);
    this.bus.flush();
  },
};

function retireEntity(owner, state, list, i, e, opts, recycledIds) {
  e.alive = false;
  noteActivityEntityRetired(state, e);
  clearEntityRuntime(e);
  owner._publishPresentation?.('recordDestroy', e);
  markDirty(state, e.id, DIRTY.MEMBERSHIP);
  if (!recycledIds) removeEntityIndex(state.entityIndex, e);
  // A queued receipt can outlive the numeric id. Subscribers need this exact occupant.
  const destroyed = { id: e.id, type: e.type, pos: { x: e.pos.x, z: e.pos.z }, radius: e.radius, factionId: e.factionId, entity: e };
  noteRemovalReason(destroyed, e, opts);
  owner.bus.queue('entity:destroyed', destroyed);
  noteEntityMapDelete(state.entities, e, state.entities.delete(e.id));
  freeProjectileSlot(e, projectileStoreFor(state));
  releaseEntityTransform(state.transforms, e);
  // Shelved, field and dressing rows retain their ids until those rows die.
  if (!worldLedgerHoldsId(state.world, e.id)) {
    if (recycledIds) recycledIds.add(e.id);
    else clearRecycledEntityPointers(state, e.id);
    if (!liveEncounterHoldsId(state, e)) state.freeIds.push(e.id);
  }
  const last = list.pop();
  if (i < list.length) list[i] = last;
  noteEntityListSwapPop(list, e, i);
}
