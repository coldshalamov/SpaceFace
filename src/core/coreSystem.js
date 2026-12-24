// Core system: owns the entity store + lifecycle, the per-step prelude (tick/time/snapshot),
// the end-of-step lifetime sweep, and the cross-cutting helpers exposed via ctx.helpers (§4.3).
import { releaseEntityTransform, ColumnVec3 } from './transformTable.js';
import { bindBoltColumns, freeProjectileSlot, isPlainBoundBullet, makeGunBoltView, projectileStoreFor, projectileStoreOf, releaseProjectileStore, restoreProjectileStore } from './projectileFlight.js';
import { EntityRoster, allocateEntityId, makeEntity, sealFastEntity, stampOccupantGeneration, stampAttackSource, worldLedgerHoldsId, clearEntityRuntime, entityFieldDescriptor, hasBoundLife } from './entity.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from './physicsAuthority.js';
import { mulberry32, hash32, wrapAngle } from './rng.js';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, queryCollidableCenters, recordStepSpatialSpawn,
} from './spatialQuery.js';
import { initializePresentationAdmission } from './presentationAdmission.js';
import { markPlayerVisualRevision } from './playerVisualRevision.js';
import { beginDirtyTick, markDirty, isDirty, collectDirtyIds, ensureDirtyJournal, DIRTY } from './dirtyJournal.js';
import { stampNearWorkBudget, refreshNearWorkAlwaysAwake } from './activityScheduler.js';
import { modelTruthProxyManifest } from '../data/modelTruth.js';
import { measuredSkinAllowedFor } from '../data/collisionProxyManifests.js';
import { handoffAfterKill, forgetSelection } from '../combat/targetSelect.js';
import { resolveAimPoint } from '../combat/aimPoint.js';
import { bindSelection } from '../combat/targetIdentity.js';
import {
  addEntityTypeMember, removeEntityTypeMember, appendEntityTags, removeEntityTags, seedEntityTagSets,
  syncEntityTagsInIndex, entityListPosition, entityTagMaskOf, noteEntityListPush, noteEntityListSwapPop, noteEntityMapAdd, noteEntityMapDelete,
  entityQueryVerifyEnabled, auditEntityQueries, bindTypeLaneSync, syncEntityListPositions,
} from './entityQuery.js';
import {
  noteActivityEntityDied, noteActivityEntityRetired, noteActivityEntitySpawned, noteActivityEntityTypeChangedForIndex,
} from '../world/activityRuntime.js';

// Tag lanes live on the entity index (index.byTag); the registry and query API are entityQuery.js.
export { registerEntityTag, syncEntityTags } from './entityQuery.js';


function shortLivedClockLanesEmpty(index) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || index.ready !== true) return false;
  const empty = (lane) => !lane || lane.length === 0;
  return empty(index.projectiles)
    && empty(index.fx)
    && empty(index.bombs)
    && empty(index.charges)
    && empty(index.pickups)
    && empty(index.payloads)
    && empty(index.mines)
    && empty(index.vectorMines)
    && empty(index.snares);
}

// Only movers can run a clock, and only on their own admission: a deadline
// can be assigned after spawn, including on the last quiet tick before the
// deadline itself. Any mover may carry a direct data.despawnAt edit; finite
// ttl is admitted for the wreck and asteroid types that use it. Untimed
// movers (and their ttl getters) stay untouched — ttl is read only here for
// an admitted wreck or asteroid, or inside advanceLifetime when a clock is
// already running for this mover.
function moverClockAdmitted(e) {
  if (e.data?.despawnAt != null) return true;
  switch (e.type) {
    case 'wreck':
    case 'asteroid':
      return e.ttl !== Infinity;
    default:
      return false;
  }
}

// Resolve positions at the consumer boundary: an immediate removal may have
// swapped a pending body since it died. A death stays pending until retirement
// or revival, so changing pilots also releases the previous dead hull.
function collectDeathIndices(state, unbound, indices) {
  const list = state.entityList, deaths = state.transforms?.deaths;
  const entities = state.entities;
  indices.length = 0;
  if (deaths?.size) {
    for (const e of deaths) {
      if (!e || e.alive || e.id === state.playerId || state.entities.get(e.id) !== e) continue;
      const i = entityListPosition(list, e);
      if (i >= 0) indices.push(i);
    }
  }
  // Only plain bolts, table overflow and foreign inserts lack a write owner.
  if (unbound.size) {
    for (const e of unbound) {
      if (!e || e.alive || e.id === state.playerId) continue;
      const occupant = entities && typeof entities.get === 'function' ? entities.get(e.id) : undefined;
      if (occupant !== undefined && occupant !== e) continue;
      const i = entityListPosition(list, e);
      if (i >= 0) indices.push(i);
    }
  }
  if (indices.length > 1) {
    indices.sort((a, b) => b - a);
    // A body can sit in both sets across a foreign bind; removal is one swap-pop per index.
    let write = 1;
    for (let read = 1; read < indices.length; read++) {
      if (indices[read] !== indices[write - 1]) indices[write++] = indices[read];
    }
    indices.length = write;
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
  if (!state || id == null) return;
  const player = state.player;
  if (player) {
    if (player.targetId === id) clearPlayerLockOnRecycle(state, id);
    if (player.miningTargetId === id) player.miningTargetId = null;
    if (player.flybyFocus && player.flybyFocus.targetId === id) player.flybyFocus.targetId = null;
  }
  const nav = state.nav;
  if (nav) {
    if (nav.waypoint && nav.waypoint.targetEntityId === id) nav.waypoint.targetEntityId = null;
    if (nav.autopilot && nav.autopilot.targetEntityId === id) nav.autopilot.targetEntityId = null;
  }
  const bridle = state.masslineBridle;
  if (bridle && typeof bridle === 'object') {
    if (bridle.sourceId === id) bridle.sourceId = null;
    if (bridle.targetId === id) bridle.targetId = null;
  }
  const list = state.entityList;
  if (!Array.isArray(list)) return;
  for (let n = 0; n < list.length; n++) {
    const other = list[n];
    if (!other || other.id === id) continue;
    if (other.ownerId === id) other.ownerId = null;
    const combat = other.data && other.data.combat;
    if (!combat) continue;
    if (combat.targetId === id) combat.targetId = null;
    if (combat.lockTarget === id) combat.lockTarget = null;
  }
}

function clearRecycledEntityPointersBatch(state, recycledIds) {
  if (!state || !recycledIds || recycledIds.size === 0) return;
  if (recycledIds.size === 1) {
    for (const id of recycledIds) { clearRecycledEntityPointers(state, id); return; }
  }
  const player = state.player;
  if (player) {
    if (player.targetId != null && recycledIds.has(player.targetId)) clearPlayerLockOnRecycle(state, player.targetId);
    if (recycledIds.has(player.miningTargetId)) player.miningTargetId = null;
    if (player.flybyFocus && recycledIds.has(player.flybyFocus.targetId)) player.flybyFocus.targetId = null;
  }
  const nav = state.nav;
  if (nav) {
    if (nav.waypoint && recycledIds.has(nav.waypoint.targetEntityId)) nav.waypoint.targetEntityId = null;
    if (nav.autopilot && recycledIds.has(nav.autopilot.targetEntityId)) nav.autopilot.targetEntityId = null;
  }
  const bridle = state.masslineBridle;
  if (bridle && typeof bridle === 'object') {
    if (recycledIds.has(bridle.sourceId)) bridle.sourceId = null;
    if (recycledIds.has(bridle.targetId)) bridle.targetId = null;
  }
  const list = state.entityList;
  if (!Array.isArray(list)) return;
  for (let n = 0; n < list.length; n++) {
    const other = list[n];
    if (!other) continue;
    if (other.ownerId != null && other.ownerId !== other.id && recycledIds.has(other.ownerId)) other.ownerId = null;
    const combat = other.data && other.data.combat;
    if (!combat) continue;
    if (combat.targetId != null && combat.targetId !== other.id && recycledIds.has(combat.targetId)) combat.targetId = null;
    if (combat.lockTarget != null && combat.lockTarget !== other.id && recycledIds.has(combat.lockTarget)) combat.lockTarget = null;
  }
}

// Staged publication supports ordinary core-created storage. Classification runs on a
// private copy through the existing classifier; its completed delta has no source reads.
// Proxy storage and replaced global JS intrinsics are outside this bounded core contract.
const STAGED_STORAGE_UNSUPPORTED = Symbol('unsupported-staged-storage');
function stagedOwnValue(object, key) {
  const d=object && entityFieldDescriptor(object,key);
  return d && 'value' in d ? d.value : undefined;
}
function captureStagedIndexInputs(entity, transition = false) {
  const rows=[],keySets=[];
  const retain=(object,keys)=>{
    if(!object || typeof object!=='object')return false;
    for(const key of keys){
      const d=entityFieldDescriptor(object,key);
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
    && rows.every(([object,key,d])=>same(d,entityFieldDescriptor(object,key)));
}
function prepareStagedPublication(state,entities,list,index,entity,transitionBody = null) {
  const journal=ensureDirtyJournal(state),nodes=[],copies=new Map(),originals=new Map();
  const ownKeys=Reflect.ownKeys,desc=Object.getOwnPropertyDescriptor;
  const mapEntries=object=>{const out=[];Map.prototype.forEach.call(object,(v,k)=>out.push([k,v]));return out;};
  const setValues=object=>{const out=[];Set.prototype.forEach.call(object,v=>out.push(v));return out;};
  const sameDescriptor=(a,b)=>!!a && !!b && 'value' in a && 'value' in b && Object.is(a.value,b.value)
    && a.writable===b.writable && a.enumerable===b.enumerable && a.configurable===b.configurable;
  const capture=(source,kind)=>{
    if(copies.has(source))return copies.get(source);
    const proto=Object.getPrototypeOf(source),keys=ownKeys(source),descriptors=keys.map(k=>desc(source,k));
    let copy,values;
    if(kind==='array'){
      if(proto!==Array.prototype || !Object.isExtensible(source) || !desc(source,'length')?.writable
        || keys.some(k=>k!=='length' && (typeof k!=='string' || !/^(0|[1-9]\d*)$/.test(k))))throw STAGED_STORAGE_UNSUPPORTED;
      copy=[];values=[];
      for(let i=0;i<source.length;i++){
        const d=desc(source,String(i));if(!d || !('value' in d) || !d.writable || !d.configurable)throw STAGED_STORAGE_UNSUPPORTED;
        values.push(d.value);copy.push(d.value);
      }
    }else if(kind==='map' || kind==='set'){
      const roster = source === entities && proto === EntityRoster.prototype;
      if (keys.length || (!roster && proto !== (kind === 'map' ? Map.prototype : Set.prototype))) throw STAGED_STORAGE_UNSUPPORTED;
      copy=kind==='map'?new Map():new Set();values=kind==='map'?mapEntries(source):setValues(source);
    }else if(kind==='typed'){
      if(proto!==Uint32Array.prototype || keys.length!==source.length)throw STAGED_STORAGE_UNSUPPORTED;
      copy=new Uint32Array(source.length);Uint32Array.prototype.set.call(copy,source);values=new Uint32Array(copy);
    }else{
      if((proto!==Object.prototype && proto!==null) || !Object.isExtensible(source)
        || descriptors.some(d=>!d || !('value' in d) || !d.writable || !d.configurable))throw STAGED_STORAGE_UNSUPPORTED;
      copy=Object.create(proto);
    }
    copies.set(source,copy);originals.set(copy,source);nodes.push({source,copy,kind,keys,descriptors,values,proto});
    if(kind==='map')for(const [k,v] of values)copy.set(k,v instanceof Set?capture(v,'set'):v);
    else if(kind==='set')for(const v of values)copy.add(v);
    else if(kind==='index' || kind==='record' || kind==='journal')for(let i=0;i<keys.length;i++){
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
    markEntityIndexSourceSynced(copiedIndex,copiedList);
  }
  markDirty({dirtyJournal:copiedJournal,entities:copiedEntities},entity.id,DIRTY.MEMBERSHIP|DIRTY.POSE);
  const storageCurrent=()=>nodes.every(n=>{
    if(Object.getPrototypeOf(n.source)!==n.proto)return false;
    const keys=ownKeys(n.source);
    if(keys.length!==n.keys.length || keys.some((k,i)=>k!==n.keys[i] || !sameDescriptor(n.descriptors[i],desc(n.source,k))))return false;
    if(n.kind==='array')return Object.isExtensible(n.source);
    if(n.kind==='map'){
      const now=mapEntries(n.source);return now.length===n.values.length && now.every(([k,v],i)=>Object.is(k,n.values[i][0]) && v===n.values[i][1]);
    }
    if(n.kind==='set'){
      const now=setValues(n.source);return now.length===n.values.length && now.every((v,i)=>Object.is(v,n.values[i]));
    }
    if(n.kind==='typed')return n.source.length===n.values.length && n.values.every((v,i)=>n.source[i]===v);
    return Object.isExtensible(n.source);
  });
  const stateRefs=['entities','entityList','entityIndex','dirtyJournal'].map((key,i)=>[key,[entities,list,index,journal][i]]);
  const current=()=>stateRefs.every(([key,value])=>stagedOwnValue(state,key)===value) && inputs() && projectedInputs() && storageCurrent();
  const original=v=>originals.get(v)||v,actions=[];
  for(const n of nodes){
    if(n.kind==='array'){
      if(transitionBody){
        for(let i=0;i<n.copy.length;i++)if(n.copy[i]!==n.values[i]){const value=n.copy[i];actions.push(()=>Object.defineProperty(n.source,String(i),{value,writable:true,enumerable:true,configurable:true}));}
        if(n.copy.length!==n.values.length){const length=n.copy.length;actions.push(()=>Object.defineProperty(n.source,'length',{value:length}));}
      }else for(let i=n.values.length;i<n.copy.length;i++){const value=n.copy[i];actions.push(()=>Array.prototype.push.call(n.source,value));}
    }else if(n.kind==='map'){
      Map.prototype.forEach.call(n.copy,(value,key)=>{value=original(value);if(!Map.prototype.has.call(n.source,key) || Map.prototype.get.call(n.source,key)!==value)actions.push(()=>Map.prototype.set.call(n.source,key,value));});
    }else if(n.kind==='set'){
      Set.prototype.forEach.call(n.copy,value=>{if(!Set.prototype.has.call(n.source,value))actions.push(()=>Set.prototype.add.call(n.source,value));});
    }else if(n.kind==='typed'){
      for(let i=0;i<n.copy.length;i++)if(n.copy[i]!==n.values[i]){const value=n.copy[i];actions.push(()=>{n.source[i]=value;});}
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
      && Map.prototype.get.call(entities,id)===entity && plan.current(),publish(){if(published)return false;published=true;plan.publish();ENTITY_INDEX_MASK.set(entity,IDX_MASK_ALL);return true;}});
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
  const vel = e.vel;
  const vx = vel ? (+vel.x || 0) : 0;
  const vz = vel ? (+vel.z || 0) : 0;
  const prev = e.prevPos;
  const poseStill = !!(prev && prev.x === x && prev.z === z && e.prevRot === e.rot);
  const speed2 = vx * vx + vz * vz;
  if (e.physicsSleeping === true && !e.flags?.noInterp) {
    const swy = +e.angVel || 0;
    if (speed2 <= 1e-8 && swy * swy <= 1e-8 && poseStill) return;
  }
  prev.copy(pos);
  e.prevRot = e.rot;
  e.prevBank = e.bank;
  e.prevPitch = e.pitch;
  if (speed2 > 1e-8 || !poseStill) markDirty(state, e.id, DIRTY.POSE);
}

// Both the ordered projectile iterator and the mover loop admit only live bodies.
// Only a clock reaching its deadline can turn this visit into a removal.
function advanceLifetime(state, e, store, slot, dt) {
  const life = slot >= 0 ? store.life[slot] : e.ttl;
  let expired = false;
  if (life !== Infinity) {
    const remaining = life - dt;
    if (slot >= 0) store.life[slot] = remaining;
    else e.ttl = remaining;
    expired = remaining <= 0;
  }
  if (!expired) {
    const data = e.data, due = data?.despawnAt;
    if (due == null || !(state.simTime >= due)) return;
    const release = data.despawnAtReason;
    if (release?.at === due && typeof release.reason === 'string') deferredRemovalReasons.set(e, release.reason);
  }
  e.alive = false;
  if (e.type === 'projectile') store.retire(e);
  noteActivityEntityDied(state, e);
  markDirty(state, e.id, DIRTY.MEMBERSHIP);
}

function markMovedPose(state, e, transforms) {
  // A body can start moving even when no expiry clock is running.
  // Column writes are stamped; replaced and plain vectors still compare.
  if (!isDirty(state, e.id, DIRTY.POSE)) {
    const pos = e.pos, prev = e.prevPos;
    const moved = pos && prev && !ColumnVec3.poseUnwritten(transforms, pos, prev)
      && (pos.x !== prev.x || pos.z !== prev.z);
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
    const publishPresentation = (method, entity) => {
      const journal = this.presentationJournal;
      if (!journal || typeof journal[method] !== 'function') return 0;
      try {
        return journal[method](state.tick, entity);
      } catch (error) {
        this._presentationJournalErrorCount++;
        try { journal.requestRebuild?.('owner-publication-error'); } catch (_) { /* derived only */ }
        if (this._presentationJournalErrorCount <= 3) {
          console.error(`[core] presentation journal ${method} failed:`, error);
        }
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

    let privateSpawnEpoch = {};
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
      // Reseat onto a fresh literal after the id and occupant stamp. makeEntity's map is shared
      // with every other spec shape; once that transition tree deprecates, the next read of a
      // station migrates it to dictionary mode. The sealed literal is not part of that tree.
      return sealFastEntity(e, state.transforms, ColumnVec3.slotOf(e.pos));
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
      recordStepSpatialSpawn(state, e);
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
      reconcileEntityIndexSource(index, state.entityList, state);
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
      reconcileEntityIndexSource(index, state.entityList, state);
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
      const index=ensureEntityIndex(state);reconcileEntityIndexSource(index,state.entityList,state);
      const entities=state.entities,list=state.entityList,epoch=privateSpawnEpoch,laneEpoch=index.laneEpoch;
      const context=()=>stagedOwnValue(this,'state')===state && privateSpawnEpoch===epoch && stagedOwnValue(state,'entities')===entities
        && stagedOwnValue(state,'entityList')===list && stagedOwnValue(state,'entityIndex')===index && stagedOwnValue(index,'laneEpoch')===laneEpoch;
      const entity=constructEntity(spec,context),id=entity.id,life=entity.occupantGeneration;
      let phase='pending',prepared=null,abortAttempted=false;
      const current=()=>phase!=='aborted' && context() && stagedOwnValue(entity,'id')===id && stagedOwnValue(entity,'occupantGeneration')===life && stagedOwnValue(entity,'alive')===true
        && (phase==='committed'?Map.prototype.get.call(entities,id)===entity:!Map.prototype.has.call(entities,id))
        && (()=>{const length=stagedOwnValue(list,'length');let present=false;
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
          if(!publication || !current() || !publication.current()
            || Reflect.apply(prepared.preflight,prepared.receiver,[])!==true || !current() || !publication.current()
            || Reflect.apply(prepared.commit,prepared.receiver,[])!==true || !current() || !publication.current()){abort();return false;}
          // Native commit and this delta are a callback-free publication boundary. The
          // existing classifier and all growth/allocation already ran on private storage.
          publication.publish();phase='committed';
          // Nested predicate reads (e.g. weapons[0] fit) cannot be fenced by the
          // top-level retention above; resync tag lanes from the live entity so
          // membership reflects post-callback values, not the prepared snapshot.
          syncEntityTagsInIndex(index,entity);
          bindBoltColumns(entity, state.tick, projectileStoreFor(state));
          recordStepSpatialSpawn(state,entity);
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
    const queryRadius = (pos, r, out) => queryCollidableCenters(state, pos, r, out);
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
      bus.on('save:restoring', () => {privateSpawnEpoch={};clearDeferredSpawnJobs();requestPresentationRebuild('save-restoring');}),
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
        requestPresentationRebuild('save-loaded');
      }),
      // A same-sector teleport (world.relocatePlayerInSector) writes pos and prevPos together, so
      // the per-tick recordTransformIfChanged never sees it, and the render pose blend has no
      // continuous source across it. A parked hull stayed at the old spot with the camera on it
      // (measured: Helios capture 1915 WU from the sim pose for 55 s). Re-seed like a sector entry.
      bus.on('world:playerRelocated', () => requestPresentationRebuild('player-relocated')),
      bus.on('game:new', () => {privateSpawnEpoch={};clearDeferredSpawnJobs();requestPresentationRebuild('game-new');}),
      bus.on('game:newGame', () => {privateSpawnEpoch={};clearDeferredSpawnJobs();requestPresentationRebuild('game-new');}),
      bus.on('game:started', () => requestPresentationRebuild('game-started')),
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
    reconcileEntityIndexSource(index, state.entityList, state);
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
      if (elapsed > 0) {
        this.bus.emit('day:tick', { days: day, elapsed });
      }
    }
  },

  _removeEntityAtIndex(i, state, opts) {
    const list = state.entityList;
    const e = list[i];
    if (!e) return false;
    const wasSynced = entityIndexSourceSynced(state.entityIndex, list);
    e.alive = false;
    noteActivityEntityRetired(state, e);
    clearEntityRuntime(e);
    this._publishPresentation?.('recordDestroy', e);
    markDirty(state, e.id, DIRTY.MEMBERSHIP);
    removeEntityIndex(state.entityIndex, e);
    // The entity ref rides the receipt because ids recycle — a queued receipt can flush
    // after a different occupant took the id, and identity subscribers (spawnBudget's slot
    // release) compare this ref, not the id alone.
    const destroyed = { id: e.id, type: e.type, pos: { x: e.pos.x, z: e.pos.z }, radius: e.radius, factionId: e.factionId, entity: e };
    noteRemovalReason(destroyed, e, opts);
    this.bus.queue('entity:destroyed', destroyed);
    noteEntityMapDelete(state.entities, e, state.entities.delete(e.id));
    freeProjectileSlot(e, projectileStoreFor(state));
    releaseEntityTransform(state.transforms, e);
    // Far shelving writes its row before removing the body, and dressing/field rows can hold an
    // id too. Recycling a held id let the next spawn or row take it, so two world objects shared
    // one mesh and presentation slot. The id comes back once that row promotes and the body dies.
      if (!worldLedgerHoldsId(state.world, e.id)) {
      clearRecycledEntityPointers(state, e.id);
      state.freeIds.push(e.id);
    }
    const last = list.pop();
    if (i < list.length) list[i] = last;
    noteEntityListSwapPop(list, e, i);
    settleEntityIndexSource(state.entityIndex, list, wasSynced);
    return true;
  },

  // Batch twin of _removeEntityAtIndex for multi-corpse ticks: same per-corpse bookkeeping and
  // the same swap-pop applied highest-index-first, but the index strip runs once via
  // removeEntitiesFromIndex instead of re-scanning every bucket per corpse.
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
      e.alive = false;
      noteActivityEntityRetired(state, e);
      clearEntityRuntime(e);
      this._publishPresentation?.('recordDestroy', e);
      markDirty(state, e.id, DIRTY.MEMBERSHIP);
      // Same literal receipt (and same generation ref) as the single path: ids recycle, and a
      // queued receipt that flushes after a new occupant took the id must not release that
      // occupant's binding.
      const destroyed = { id: e.id, type: e.type, pos: { x: e.pos.x, z: e.pos.z }, radius: e.radius, factionId: e.factionId, entity: e };
      noteRemovalReason(destroyed, e, opts);
      this.bus.queue('entity:destroyed', destroyed);
      noteEntityMapDelete(state.entities, e, state.entities.delete(e.id));
      freeProjectileSlot(e, projectileStoreFor(state));
      releaseEntityTransform(state.transforms, e);
      // Same recycle guard as the single path: ledger-held ids come back when the row dies.
      if (!worldLedgerHoldsId(state.world, e.id)) {
        recycledIds.add(e.id);
        state.freeIds.push(e.id);
      }
      const last = list.pop();
      if (i < list.length) list[i] = last;
      noteEntityListSwapPop(list, e, i);
      corpses.push(e);
    }
    if (recycledIds.size > 0) {
      clearRecycledEntityPointersBatch(state, recycledIds);
      recycledIds.clear();
    }
    if (corpses.length === 0) return 0;
    removeEntitiesFromIndex(state.entityIndex, corpses);
    settleEntityIndexSource(state.entityIndex, list, wasSynced);
    return corpses.length;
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
            console.error(`[core] deferred spawn job failed (try ${tries} of ${SPAWN_JOB_MAX_ATTEMPTS}; retried next step):`, err);
            ran += 1;
            break;
          }
          job.cancel?.();
          console.error(`[core] deferred spawn job failed ${tries} times and is dropped:`, err);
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
    const index = state.entityIndex?.unbound ? state.entityIndex : ensureEntityIndex(state);
    // A list someone else pushed into stays unsynced here; the next preStep rebuilds it.
    if (!index.ready) reconcileEntityIndexSource(index, list, state);
    const clocks = index.movables;
    // One walk of the mover lane carries both clocks and pose marks. A
    // short-lived lane runs every mover clock as before; otherwise a mover
    // clocks only on its own admission (moverClockAdmitted), so a stationary
    // craft still wakes on its deadline while untimed ttl stays unread.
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
        if (slot < 0) return;
        advanceLifetime(state, e, store, slot, dt);
        markMovedPose(state, e, transforms);
      });
    }
    for (let i = 0; i < clocks.length; i++) {
      const e = clocks[i];
      if (!e || e.id === state.playerId) continue;
      if (e.alive && (clocksRunning || moverClockAdmitted(e))) {
        advanceLifetime(state, e, store, -1, dt);
      }
      markMovedPose(state, e, transforms);
    }
    const corpseIndices = this._lifetimeCorpseIndices || (this._lifetimeCorpseIndices = []);
    collectDeathIndices(state, index.unbound, corpseIndices);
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
      tier1.countEntityVisits(clocks.length + index.unbound.size + (transforms?.deaths?.size || 0), 'lifetime-sweep');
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

function ensureEntityIndex(state) {
  const existing = state.entityIndex;
  if (existing && existing.__spacefaceEntityIndexV1) {
    repairEntityIndex(existing);
    // Creation/hydrate or a lost freshness stamp: build the lanes once from the live list
    // instead of leaving a marked index claiming to describe entities it never tracked.
    if (Array.isArray(state.entityList) && !entityIndexFullySynced(existing, state.entityList)) {
      reconcileEntityIndexSource(existing, state.entityList, state);
    }
    return existing;
  }
  const index = {
    __spacefaceEntityIndexV1: true,
    version: 0,
    // Classifier-domain membership: every `version` bump except bare projectile
    // append/remove. The activity classifier's discovery paths (unstamped rescan,
    // shelved-member cell map) can never find anything new when only projectiles
    // churned — the projectiles lane already visits every live round — so its
    // staleness gates latch this counter instead of the global version.
    classifiableVersion: 0,
    // Per-lane membership counters: the global version dies on every projectile/fx churn,
    // so readers whose domain is a fixed lane set latch the laneVersions sum instead.
    laneVersions: Object.create(null),
    // Bumped on every clear: lane counters reset to zero and can re-accrue to the identical
    // sum while membership differs — the epoch fold keeps lane-version latches honest.
    laneEpoch: 0,
    ready: false,
    ships: [],
    drones: [],
    shipLike: [],
    projectiles: [],
    pickups: [],
    payloads: [],
    containers: [],
    movables: [],
    unbound: new Set(),
    stations: [],
    dockStations: [],
    gates: [],
    asteroids: [],
    mineables: [],
    wrecks: [],
    fauna: [],
    fx: [],
    mines: [],
    vectorMines: [],
    snares: [],
    charges: [],
    bombs: [],
    statics: [],
    damageables: [],
    aiShips: [],
    weaponShips: [],
    collidables: [],
    spatialStatics: [],
    spatialDynamics: [],
    // Raw field queries also see stationary non-colliders. They belong to neither
    // the static collision cover nor the interpolation lane.
    spatialPassive: [],
    _numericSpatialIds: true,
    spatialStaticVersion: 0,
    spatialDynamicsVersion: 0,
    physicsBodies: [],
    physicsStatics: [],
    physicsDynamics: [],
    physicsStaticVersion: 0,
    radarContacts: [],
    radarAsteroids: [],
    byStationId: new Map(),
    byRoomSolidId: new Map(),
    byWorldSiteId: new Map(),
    // Ceres activity slot ids: slotId -> Set<entity>. Spawn literals carry them, and the
    // durable-identity stamp helpers write them post-append via
    // syncEntityActivitySlotMembership — the same coverage contract byWorldRecordId keeps.
    byActivityObjectSlotId: new Map(),
    byActivityActorSlotId: new Map(),
    capitalBossCast: new Set(),
    byWorldRecordId: new Map(),
    // Parallel carrier count for byWorldRecordId: O(1) "exactly one carrier" answers — any
    // ambiguity (0, ≥2, or a missing count) keeps the entityList walk callers already run.
    byWorldRecordIdCount: new Map(),
    // Canonical sector key -> Set<entity> under entitySectorIndexKey. Spawn literals
    // index at append; post-append re-homes re-key through syncEntitySectorMembership.
    // Entities with no sector stamp live in the null bucket — they are global,
    // on-stage in every sector, and must stay in every sector-scoped roster.
    bySectorId: new Map(),
    // Query lanes (entityQuery.js): type -> Set<entity> keyed on the indexed type, and
    // tag -> Set<entity> for registered tag predicates. Maps of Sets so staged spawn publication
    // captures them like bySectorId.
    byType: new Map(),
    byTag: new Map(),
    _indexedIds: new Set(),
    _sourceList: null,
    _sourceLength: -1,
  };
  state.entityIndex = index;
  seedEntityTagSets(index);
  if (Array.isArray(state.entityList) && state.entityList.length > 0) {
    // Hydrated state (save restore / fixture): the first full stepping state is immediately
    // reconciled and ready rather than waiting for a step or spawn.
    reconcileEntityIndexSource(index, state.entityList, state);
  } else if (Array.isArray(state.entityList)) {
    // Fresh empty stepping state: empty lanes already describe its empty list.
    markEntityIndexSourceSynced(index, state.entityList);
    syncEntityListPositions(state.entityList);
    index.ready = true;
  }
  return index;
}

function repairEntityIndex(index) {
  if (!index || !index.__spacefaceEntityIndexV1) return index;
  if (!Array.isArray(index.ships)) index.ships = [];
  if (!Array.isArray(index.drones)) index.drones = [];
  if (!Array.isArray(index.shipLike)) index.shipLike = [];
  if (!Array.isArray(index.projectiles)) index.projectiles = [];
  if (!Array.isArray(index.pickups)) index.pickups = [];
  if (!Array.isArray(index.payloads)) index.payloads = [];
  if (!Array.isArray(index.containers)) index.containers = [];
  if (!Array.isArray(index.movables)) index.movables = [];
  if (!(index.unbound instanceof Set)) {
    index.unbound = new Set();
    index.ready = false;
  }
  if (!Array.isArray(index.stations)) index.stations = [];
  if (!Array.isArray(index.dockStations)) index.dockStations = [];
  if (!Array.isArray(index.gates)) index.gates = [];
  if (!Array.isArray(index.asteroids)) index.asteroids = [];
  if (!Array.isArray(index.mineables)) index.mineables = [];
  if (!Array.isArray(index.wrecks)) index.wrecks = [];
  if (!Array.isArray(index.fx)) {
    index.fx = [];
    index.ready = false;
  }
  if (!Array.isArray(index.mines)) {
    index.mines = [];
    index.ready = false;
  }
  if (!Array.isArray(index.vectorMines)) {
    index.vectorMines = [];
    index.ready = false;
  }
  if (!Array.isArray(index.snares)) index.snares = [];
  if (!Array.isArray(index.fauna)) index.fauna = [];
  if (!Array.isArray(index.charges)) {
    index.charges = [];
    index.ready = false;
  }
  if (!Array.isArray(index.bombs)) {
    index.bombs = [];
    index.ready = false;
  }
  if (!Array.isArray(index.statics)) index.statics = [];
  if (!Array.isArray(index.damageables)) index.damageables = [];
  // Repairing a volatile lane leaves it valid-but-empty; force the next refresh
  // to rebuild rather than wait out the cadence on a corrupt index.
  if (!index.laneVersions) index.laneVersions = Object.create(null);
  if (!Number.isFinite(index.laneEpoch)) index.laneEpoch = 0;
  // A pre-field index keeps counting projectile churn as classifier membership —
  // never a missed rescan, only the old wasted one.
  if (!Number.isFinite(index.classifiableVersion)) {
    index.classifiableVersion = Number.isFinite(index.version) ? index.version : 0;
  }
  if (!Array.isArray(index.aiShips)) { index.aiShips = []; index._volatileReady = false; }
  if (!Array.isArray(index.weaponShips)) { index.weaponShips = []; index._volatileReady = false; }
  if (!Array.isArray(index.collidables)) index.collidables = [];
  if (!Array.isArray(index.spatialStatics)) index.spatialStatics = [];
  if (!Array.isArray(index.spatialDynamics)) index.spatialDynamics = [];
  if (!Array.isArray(index.spatialPassive)) index.spatialPassive = [];
  if (!Number.isFinite(index.spatialStaticVersion)) index.spatialStaticVersion = 0;
  if (!Number.isFinite(index.spatialDynamicsVersion)) index.spatialDynamicsVersion = 0;
  if (!Array.isArray(index.physicsBodies)) index.physicsBodies = [];
  if (!Array.isArray(index.physicsStatics)) index.physicsStatics = [];
  if (!Array.isArray(index.physicsDynamics)) index.physicsDynamics = [];
  if (!Number.isFinite(index.physicsStaticVersion)) index.physicsStaticVersion = 0;
  if (!Array.isArray(index.radarContacts)) index.radarContacts = [];
  if (!Array.isArray(index.radarAsteroids)) index.radarAsteroids = [];
  if (!(index.byStationId instanceof Map)) index.byStationId = new Map();
  if (!(index.byRoomSolidId instanceof Map)) {
    index.byRoomSolidId = new Map();
    index.ready = false;
  }
  if (!(index.byWorldSiteId instanceof Map)) index.byWorldSiteId = new Map();
  if (!(index.byActivityObjectSlotId instanceof Map)) index.byActivityObjectSlotId = new Map();
  if (!(index.byActivityActorSlotId instanceof Map)) index.byActivityActorSlotId = new Map();
  if (!(index.capitalBossCast instanceof Set)) index.capitalBossCast = new Set();
  if (!(index.byWorldRecordId instanceof Map)) {
    index.byWorldRecordId = new Map();
    index.ready = false;
  }
  if (!(index.byWorldRecordIdCount instanceof Map)) {
    index.byWorldRecordIdCount = new Map();
    index.ready = false;
  }
  // A missing sector lane means members were appended without it — the map alone
  // is not coverage. Force the rebuild so bucket readers never serve a partial set.
  if (!(index.bySectorId instanceof Map)) {
    index.bySectorId = new Map();
    index.ready = false;
  }
  if (!(index._indexedIds instanceof Set)) {
    index._indexedIds = new Set();
    index.ready = false;
  }
  if (!('_sourceList' in index)) index._sourceList = null;
  if (!Number.isFinite(index._sourceLength)) index._sourceLength = -1;
  return index;
}

function clearEntityIndex(index) {
  if (!index || !index.__spacefaceEntityIndexV1) return;
  repairEntityIndex(index);
  // Membership may already be gone when this runs (entities.clear() precedes the index wipe on
  // the wholesale-save path). Version-latched caches must see a bump so no stale row outlives
  // the wipe — an extra bump only costs a re-walk, a missed one leaks a dead entity.
  index.version = (Number.isFinite(index.version) ? index.version : 0) + 1;
  index.classifiableVersion = (Number.isFinite(index.classifiableVersion) ? index.classifiableVersion : 0) + 1;
  index.ships.length = 0;
  index.drones.length = 0;
  index.shipLike.length = 0;
  index.projectiles.length = 0;
  index.pickups.length = 0;
  index.payloads.length = 0;
  index.containers.length = 0;
  index.movables.length = 0;
  index.unbound.clear();
  index.stations.length = 0;
  index.dockStations.length = 0;
  index.gates.length = 0;
  index.asteroids.length = 0;
  index.mineables.length = 0;
  index.wrecks.length = 0;
  index.fauna.length = 0;
  index.fx.length = 0;
  index.mines.length = 0;
  index.vectorMines.length = 0;
  index.snares.length = 0;
  index.charges.length = 0;
  index.bombs.length = 0;
  index.statics.length = 0;
  index.damageables.length = 0;
  index.aiShips.length = 0;
  index.weaponShips.length = 0;
  index.collidables.length = 0;
  index.spatialStatics.length = 0;
  index.spatialDynamics.length = 0;
  index.spatialPassive.length = 0;
  index._numericSpatialIds = true;
  index.spatialDynamicsVersion++;
  index.physicsBodies.length = 0;
  index.physicsStatics.length = 0;
  index.physicsDynamics.length = 0;
  index.radarContacts.length = 0;
  index.radarAsteroids.length = 0;
  index.byStationId.clear();
  index.byRoomSolidId.clear();
  index.byWorldSiteId.clear();
  index.byActivityObjectSlotId.clear();
  index.byActivityActorSlotId.clear();
  index.capitalBossCast.clear();
  index.byWorldRecordId.clear();
  index.byWorldRecordIdCount.clear();
  index.bySectorId.clear();
  // Created here when a hand-built index lacks them: a cleared index is empty, so empty query
  // lanes are exact, and the re-append that follows every clear repopulates them.
  if (index.byType instanceof Map) index.byType.clear();
  else index.byType = new Map();
  seedEntityTagSets(index);
  index._indexedIds.clear();
  index.laneEpoch = (Number.isFinite(index.laneEpoch) ? index.laneEpoch : 0) + 1;
  index.laneVersions = Object.create(null);
  index._volatileReady = false;
}

const PHYSICS_INDEX_REFRESH = new WeakMap();

// Monotonic superset bitmask of index array buckets each entity has entered.
// Eliminates scanning 25+ unrelated buckets (e.g. asteroids/mineables/statics/collidables)
// whenever a projectile or fx entity expires. Unknown entities fall back to IDX_MASK_ALL.
const ENTITY_INDEX_MASK = new WeakMap();
const IDX_M_COLLIDABLE      = 1 << 0;
const IDX_M_SPATIAL_STATIC  = 1 << 1;
const IDX_M_SPATIAL_DYNAMIC = 1 << 2;
const IDX_M_PHYSICS         = 1 << 3;
const IDX_M_PHYSICS_STATIC  = 1 << 4;
const IDX_M_PHYSICS_DYNAMIC = 1 << 5;
const IDX_M_MOVABLE         = 1 << 6;
const IDX_M_RADAR_CONTACT   = 1 << 7;
const IDX_M_RADAR_ASTEROID  = 1 << 8;
const IDX_M_SHIP            = 1 << 9;
const IDX_M_DRONE           = 1 << 10;
const IDX_M_PROJECTILE      = 1 << 11;
const IDX_M_PICKUP          = 1 << 12;
const IDX_M_PAYLOAD         = 1 << 13;
const IDX_M_CONTAINER       = 1 << 14;
const IDX_M_STATION         = 1 << 15;
const IDX_M_ASTEROID        = 1 << 16;
const IDX_M_WRECK           = 1 << 17;
const IDX_M_FAUNA           = 1 << 18;
const IDX_M_FX              = 1 << 19;
const IDX_M_MINE            = 1 << 20;
const IDX_M_VECTOR_MINE     = 1 << 21;
const IDX_M_SNARE           = 1 << 22;
const IDX_M_CHARGE          = 1 << 23;
const IDX_M_BOMB            = 1 << 24;
const IDX_M_DAMAGEABLE_MISC = 1 << 25;
const IDX_M_SPATIAL_PASSIVE = 1 << 26;
const IDX_MASK_ALL          = (1 << 27) - 1;

function typedLaneMaskBit(type) {
  switch (type) {
    case 'ship': return IDX_M_SHIP;
    case 'drone': return IDX_M_DRONE;
    case 'projectile': return IDX_M_PROJECTILE;
    case 'pickup': return IDX_M_PICKUP;
    case 'payload': return IDX_M_PAYLOAD;
    case 'container': return IDX_M_CONTAINER;
    case 'station': return IDX_M_STATION;
    case 'asteroid': return IDX_M_ASTEROID;
    case 'wreck': return IDX_M_WRECK;
    case 'fauna': return IDX_M_FAUNA;
    case 'fx': return IDX_M_FX;
    case 'mine': return IDX_M_MINE;
    case 'vectormine': return IDX_M_VECTOR_MINE;
    case 'masslineSnare': return IDX_M_SNARE;
    case 'charge': return IDX_M_CHARGE;
    case 'bomb': return IDX_M_BOMB;
    case 'massSeed':
    case 'fieldEmitter':
    case 'masslineSnareAnchor':
      return IDX_M_DAMAGEABLE_MISC;
    default: return 0;
  }
}

// Rare same-life body publication. Preserve row order in unchanged lanes and invalidate
// cached static geometry once; the next normal classify pass batches all changed owners.
export function refreshEntityPhysicsIndex(state, entity, occupantGeneration) {
  const index=state?.entityIndex;
  if (!entity || !index?.__spacefaceEntityIndexV1 || state.entities?.get(entity?.id)!==entity
      || entity?.alive===false || entity.occupantGeneration!==occupantGeneration
      || !index._indexedIds.has(entity.id)) return false;
  const body=entity.physicsBody, previous=PHYSICS_INDEX_REFRESH.get(entity);
  if(previous?.index===index && previous.life===occupantGeneration && previous.body===body
      && previous.revision===body?.revision && previous.proxy===body?.collisionProxyManifest
      && previous.collides===entity.collides)return false;
  PHYSICS_INDEX_REFRESH.set(entity,{index,life:occupantGeneration,body,revision:body?.revision,
    proxy:body?.collisionProxyManifest,collides:entity.collides});
  const movable=isMovableEntity(entity), physical=shouldSyncPhysicsBodyEntity(entity);
  const dynamic=isDynamicPhysicsBodyEntity(entity), collides=entity.collides===true;
  let membershipChanged=false;
  const set=(rows,wanted)=>{
    const at=rows.indexOf(entity);
    if(wanted && at<0){rows.push(entity);membershipChanged=true;}
    else if(!wanted && at>=0){removeFromIndexArray(rows,entity);membershipChanged=true;}
  };
  set(index.collidables,collides);
  set(index.spatialStatics,collides&&!movable);set(index.spatialDynamics,collides&&movable);
  set(index.spatialPassive,!collides&&!movable);
  set(index.physicsBodies,physical);
  set(index.physicsStatics,physical&&!dynamic);set(index.physicsDynamics,physical&&dynamic);
  set(index.movables,movable&&!isBoundShotEntity(entity));
  const prevMask = ENTITY_INDEX_MASK.get(entity);
  if (prevMask !== undefined) {
    let addMask = 0;
    if (collides) addMask |= IDX_M_COLLIDABLE | (movable ? IDX_M_SPATIAL_DYNAMIC : IDX_M_SPATIAL_STATIC);
    else if (!movable) addMask |= IDX_M_SPATIAL_PASSIVE;
    if (physical) addMask |= IDX_M_PHYSICS | (dynamic ? IDX_M_PHYSICS_DYNAMIC : IDX_M_PHYSICS_STATIC);
    if (movable && !isBoundShotEntity(entity)) addMask |= IDX_M_MOVABLE;
    ENTITY_INDEX_MASK.set(entity, prevMask | addMask);
  }
  if(membershipChanged){index.version++;index.classifiableVersion++;}
  index.physicsStaticVersion++;
  index.spatialStaticVersion++;
  return true;
}

// One mask for every plain bullet this append admits: the exact buckets below
// and nothing else. Removal specialises on this mask (plus the absence of the
// bucket stamps the generic path would have written), so a shot that gained a
// body, a sector home or a world record after spawn falls back to generic.
const PLAIN_BULLET_MASK = IDX_M_COLLIDABLE | IDX_M_SPATIAL_DYNAMIC
  | IDX_M_PHYSICS | IDX_M_PHYSICS_DYNAMIC | IDX_M_PROJECTILE;

function isPlainBulletIndexShot(e, bindingShot) {
  if (e.type !== 'projectile' || e.data?.kind !== 'bullet' || e.collides !== true) return false;
  if (!(Number.isFinite(e.radius) && e.radius > 0) || e.physicsBody != null) return false;
  if (!bindingShot && !isPlainBoundBullet(e)) return false;
  const d = e.data;
  return e.homeSectorId == null && d.homeSectorId == null && d.sectorId == null
    && d.worldRecordId == null && d.roomSolidId == null && d.worldSiteId == null
    && d.capitalBossActorKey == null && d.capitalBossWingKey == null
    && d.activityObjectSlotId == null && d.activityActorSlotId == null
    && !d.machine && d.flavorTargetRef == null && d.flavorSourceId == null
    && d.role !== 'world_site_root';
}

// The plain-bullet append: only the memberships a bound shot actually joins
// (collidables/spatial-dynamics for the fallback hash and radius queries, the
// physics lanes, the projectiles lane and its type set) and only their
// versions. No sector bucket, no data-keyed buckets, no radar or mover
// evaluation — a volley no longer invalidates sector-latched rosters.
function appendPlainBulletIndex(index, e) {
  index.collidables.push(e);
  bumpLaneVersion(index, 'collidables');
  index.spatialDynamics.push(e);
  index.spatialDynamicsVersion++;
  index.physicsBodies.push(e);
  index.physicsDynamics.push(e);
  index.projectiles.push(e);
  bumpLaneVersion(index, 'projectiles');
  addEntityTypeMember(index, e);
  e._indexType = 'projectile';
  appendEntityTags(index, e);
  ENTITY_INDEX_MASK.set(e, PLAIN_BULLET_MASK);
  index.version++;
}

function isPlainBulletMaskCorpse(e, m) {
  return m === PLAIN_BULLET_MASK && e._indexType === 'projectile'
    && e._indexSectorKey === undefined && e._wrIndexStamp === undefined
    && e._indexActivityObjectSlotId === undefined && e._indexActivityActorSlotId === undefined;
}

function appendEntityIndex(index, e, bindingShot = false) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e) return;
  if (!hasBoundLife(e)) index.unbound.add(e);
  if (!e.alive) return;
  if (e.id != null) {
    if (index._indexedIds.has(e.id)) return;
    index._indexedIds.add(e.id);
  }
  let mask = 0;
  if (!Number.isFinite(e.id)) index._numericSpatialIds = false;
  if (isPlainBulletIndexShot(e, bindingShot)) { appendPlainBulletIndex(index, e); return; }
  const movable = isMovableEntity(e);
  if (e.collides) {
    index.collidables.push(e);
    bumpLaneVersion(index, 'collidables');
    mask |= IDX_M_COLLIDABLE;
    if (movable) {
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
      mask |= IDX_M_SPATIAL_DYNAMIC;
    } else {
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
      mask |= IDX_M_SPATIAL_STATIC;
    }
  }
  if (shouldSyncPhysicsBodyEntity(e)) {
    index.physicsBodies.push(e);
    mask |= IDX_M_PHYSICS;
    if (isDynamicPhysicsBodyEntity(e)) {
      index.physicsDynamics.push(e);
      mask |= IDX_M_PHYSICS_DYNAMIC;
    } else {
      index.physicsStatics.push(e);
      index.physicsStaticVersion++;
      mask |= IDX_M_PHYSICS_STATIC;
    }
  }
  if (movable) {
    // Bound shots ride their store rows; the mixed mover lane only carries
    // body-driven ordnance and ordinary movers.
    if (!bindingShot && !isBoundShotEntity(e)) {
      index.movables.push(e);
      mask |= IDX_M_MOVABLE;
    }
  } else if (!e.collides) {
    index.spatialPassive.push(e);
    mask |= IDX_M_SPATIAL_PASSIVE;
  }
  if (e.type !== 'projectile' && e.type !== 'fx'
      && e.type !== 'masslineSnare' && e.type !== 'masslineSnareAnchor') {
    if (e.type === 'asteroid') {
      index.radarAsteroids.push(e);
      mask |= IDX_M_RADAR_ASTEROID;
    } else {
      index.radarContacts.push(e);
      mask |= IDX_M_RADAR_CONTACT;
    }
  }
  // Freighters carry no dedicated bucket (radarContacts only) — a counter-only lane lets
  // remote-engine-type readers latch shipLike+freighters instead of the whole version.
  if (e.type === 'freighter') bumpLaneVersion(index, 'freighters');
  // Machines stay counter-only — their member sets are data predicates readers latch on
  // (fauna graduated to a member lane in appendTypedLaneMembership).
  if (e.data && e.data.machine) bumpLaneVersion(index, 'machines');
  // Band-landmark carriers stamp flavor refs in their spawn-time data literal — append-time
  // decidable, so a counter-only lane lets the proximity sampler ignore projectile churn.
  if (e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)) {
    bumpLaneVersion(index, 'flavorCarriers');
  }
  // world_site_root entities carry their role in the spawn literal — append-time decidable,
  // so the markerless-POI carrier lookup latches this lane instead of the whole version.
  if (e.data && e.data.role === 'world_site_root') bumpLaneVersion(index, 'worldSiteRoots');
  // First holder wins, matching the entities-map walk every worldRecordId lookup used to run.
  const worldRecordId = e.data && e.data.worldRecordId;
  if (worldRecordId != null) {
    if (!index.byWorldRecordId.has(worldRecordId)) {
      index.byWorldRecordId.set(worldRecordId, e);
    }
    if (index.byWorldRecordIdCount instanceof Map) {
      index.byWorldRecordIdCount.set(worldRecordId, (index.byWorldRecordIdCount.get(worldRecordId) || 0) + 1);
    }
    // Same stamp registerEntityWorldRecordId reads: the id this entity is counted under, so a
    // post-spawn re-stamp decrements the right lane and remove decrements what was incremented.
    e._wrIndexStamp = worldRecordId;
    bumpLaneVersion(index, 'worldRecordIds');
  }
  // The room key is authored at spawn and survives promotion to a dynamic
  // body. Keep the common single-owner case a single reference, so a staged
  // spawn need not copy a Set per wall. Only overlapping live keys share a set.
  const solidId = e.data?.roomSolidId;
  if (solidId != null) {
    const owner = index.byRoomSolidId.get(solidId);
    if (!owner || owner.alive === false) index.byRoomSolidId.set(solidId, e);
    else if (owner instanceof Set) owner.add(e);
    else index.byRoomSolidId.set(solidId, new Set([owner, e]));
  }
  // worldSiteId lives only in the spawn literal — append-time decidable, so site
  // materialization syncs read one bucket instead of walking the whole entity map.
  const worldSiteId = e.data && e.data.worldSiteId;
  if (worldSiteId != null) {
    let bucket = index.byWorldSiteId.get(worldSiteId);
    if (!bucket) { bucket = new Set(); index.byWorldSiteId.set(worldSiteId, bucket); }
    if (!bucket.has(e)) { bucket.add(e); bumpLaneVersion(index, 'worldSites'); }
  }
  // Capital-boss cast keys are also spawn-literal only; the reconcile event walks
  // this handful instead of the whole entity map per boss fight.
  if (e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey)) {
    if (!index.capitalBossCast.has(e)) { index.capitalBossCast.add(e); bumpLaneVersion(index, 'capitalBossCast'); }
  }
  // Ceres activity slot ids — spawn-literal carriers index here; post-append writers
  // (durable-identity stamps, ore-carrier reclassify, faction presence, helios starters)
  // sync through syncEntityActivitySlotMembership. The stamp on the entity records the
  // indexed key so removal vacates the same slot a later re-stamp moved it out of.
  const activityObjectSlotId = e.data && e.data.activityObjectSlotId;
  if (activityObjectSlotId != null) {
    indexSlotMember(index.byActivityObjectSlotId, activityObjectSlotId, e);
    e._indexActivityObjectSlotId = activityObjectSlotId;
  }
  const activityActorSlotId = e.data && e.data.activityActorSlotId;
  if (activityActorSlotId != null) {
    indexSlotMember(index.byActivityActorSlotId, activityActorSlotId, e);
    e._indexActivityActorSlotId = activityActorSlotId;
  }
  // Sector claim — spawn literals land in their bucket here; post-append re-homes
  // (traffic assignment, activity adoption, aftermath/materialize restamps) re-key
  // through syncEntitySectorMembership. The stamp records the indexed key so removal
  // vacates the same bucket a later re-stamp moved it out of. Appends count as sector-
  // membership changes — the lane bumps here too or sector-scoped rosters serve stale.
  e._indexSectorKey = entitySectorIndexKey(e);
  indexSlotMember(index.bySectorId, e._indexSectorKey, e);
  bumpLaneVersion(index, 'sectorMemberships');

  appendTypedLaneMembership(index, e);
  appendEntityTags(index, e);
  ENTITY_INDEX_MASK.set(e, mask | typedLaneMaskBit(e.type));
  index.version++;
  // Projectiles are the one member the classifier never needs discovery for — the
  // live lane is visited every pass — so their churn stays off classifiableVersion.
  if (e.type !== 'projectile') index.classifiableVersion++;
}

// Type-keyed lane membership for appendEntityIndex — extracted so post-spawn type flips
// (syncEntityTypeLaneMembership) re-derive it without duplicating the switch. Every append
// records the type it was indexed under as _indexType; removal keys on that stamp so a
// drifted entity still vacates the lanes it actually occupies.
function appendTypedLaneMembership(index, e) {
  switch (e.type) {
    case 'ship':
      index.ships.push(e);
      index.shipLike.push(e);
      bumpLaneVersion(index, 'shipLike');
      index.damageables.push(e);
      if (e.data && e.data.ai) index.aiShips.push(e);
      if (e.data && e.data.weapons && e.data.weapons.length) index.weaponShips.push(e);
      break;
    case 'drone':
      index.drones.push(e);
      index.shipLike.push(e);
      bumpLaneVersion(index, 'shipLike');
      index.damageables.push(e);
      break;
    case 'projectile':
      index.projectiles.push(e);
      bumpLaneVersion(index, 'projectiles');
      break;
    case 'pickup':
      index.pickups.push(e);
      bumpLaneVersion(index, 'pickups');
      break;
    case 'payload':
      index.payloads.push(e);
      bumpLaneVersion(index, 'payloads');
      break;
    case 'container':
      index.containers.push(e);
      break;
    case 'station': {
      index.stations.push(e);
      bumpLaneVersion(index, 'stations');
      index.statics.push(e);
      index.damageables.push(e);
      const data = e.data || {};
      if (data.isGate) index.gates.push(e);
      else if (data.dockless !== true) index.dockStations.push(e);
      if (data.stationId && !index.byStationId.has(data.stationId)) index.byStationId.set(data.stationId, e);
      break;
    }
    case 'asteroid':
      index.asteroids.push(e);
      bumpLaneVersion(index, 'asteroids');
      index.statics.push(e);
      if (!(e.data && e.data.respawnAt != null)) index.mineables.push(e);
      break;
    case 'wreck':
      index.wrecks.push(e);
      bumpLaneVersion(index, 'wrecks');
      index.mineables.push(e);
      break;
    case 'fauna':
      index.fauna.push(e);
      bumpLaneVersion(index, 'fauna');
      break;
    case 'fx':
      index.fx.push(e);
      break;
    case 'mine':
      // W03 physical mines: shootable (damageables) so clearing a wake is counterplay.
      index.damageables.push(e);
      index.mines.push(e);
      break;
    case 'vectormine':
      index.vectorMines.push(e);
      break;
    case 'masslineSnare':
      index.snares.push(e);
      break;
    case 'charge':
      index.charges.push(e);
      break;
    case 'bomb':
      // Drift bombs: kinematic fuze entities. Collidable for projectile sweeps (PQ-205.02)
      // while physicsBody stays false — bombs own their pose. Not a combat damageable;
      // projectile:hit is retired by the bombs owner exactly once.
      index.bombs.push(e);
      bumpLaneVersion(index, 'bombs');
      break;
    case 'massSeed':
      // PQ-011 anchor seeds: damageable in every phase (counterplay — hostile fire and stray
      // blasts can destroy the anchor; there is no protected window).
      index.damageables.push(e);
      break;
    case 'fieldEmitter':
      // PQ-012 deployed Well/Repulsor devices: damageable so shooting one down unregisters its
      // field the same tick (counterplay + destruction cleanup). The Cone has no emitter entity.
      index.damageables.push(e);
      break;
    case 'masslineSnareAnchor':
      // PQ-030: visible snare endpoints are fixed ghost bodies but remain projectile-damageable;
      // destroying either endpoint cleanly breaks the authority-owned line.
      index.damageables.push(e);
      break;
  }
  addEntityTypeMember(index, e);
  e._indexType = e.type;
}

function removeEntityIndex(index, e) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e) return;
  repairEntityIndex(index);
  index.unbound.delete(e);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  if (e.id != null) index._indexedIds.delete(e.id);
  // Capture before the stamps clear below: the type the entity was indexed under
  // decides whether its removal ever mattered to classifier discovery.
  const stampedType = e._indexType !== undefined ? e._indexType : e.type;
  const mask = ENTITY_INDEX_MASK.get(e);
  const m = mask !== undefined ? mask : IDX_MASK_ALL;
  ENTITY_INDEX_MASK.delete(e);
  if (isPlainBulletMaskCorpse(e, m)) {
    if (removeFromIndexArray(index.collidables, e)) bumpLaneVersion(index, 'collidables');
    if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
    removeFromIndexArray(index.physicsBodies, e);
    removeFromIndexArray(index.physicsDynamics, e);
    if (removeFromIndexArray(index.projectiles, e)) bumpLaneVersion(index, 'projectiles');
    removeEntityTypeMember(index, e, 'projectile');
    if (entityTagMaskOf(e)) removeEntityTags(index, e);
    e._indexType = undefined;
    index.version++;
    return;
  }
  if ((m & IDX_M_COLLIDABLE) && removeFromIndexArray(index.collidables, e)) bumpLaneVersion(index, 'collidables');
  const removedSpatialStatic = (m & IDX_M_SPATIAL_STATIC) ? removeFromIndexArray(index.spatialStatics, e) : false;
  if ((m & IDX_M_SPATIAL_DYNAMIC) && removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
  if (m & IDX_M_PHYSICS) removeFromIndexArray(index.physicsBodies, e);
  const removedPhysicsStatic = (m & IDX_M_PHYSICS_STATIC) ? removeFromIndexArray(index.physicsStatics, e) : false;
  if (m & IDX_M_PHYSICS_DYNAMIC) removeFromIndexArray(index.physicsDynamics, e);
  if (m & IDX_M_MOVABLE) removeFromIndexArray(index.movables, e);
  if (m & IDX_M_SPATIAL_PASSIVE) removeFromIndexArray(index.spatialPassive, e);
  if (m & IDX_M_RADAR_CONTACT) removeFromIndexArray(index.radarContacts, e);
  if (m & IDX_M_RADAR_ASTEROID) removeFromIndexArray(index.radarAsteroids, e);
  removeTypedLaneMembership(index, e, m);
  removeEntityTags(index, e);
  if (e.data?.roomSolidId != null) unindexRoomSolid(index, e);
  if (e.data && e.data.machine) bumpLaneVersion(index, 'machines');
  if (e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)) {
    bumpLaneVersion(index, 'flavorCarriers');
  }
  if (e.data && e.data.role === 'world_site_root') bumpLaneVersion(index, 'worldSiteRoots');
  const removedWorldSiteId = e.data && e.data.worldSiteId;
  if (removedWorldSiteId != null) {
    const bucket = index.byWorldSiteId.get(removedWorldSiteId);
    if (bucket && bucket.delete(e)) {
      if (bucket.size === 0) index.byWorldSiteId.delete(removedWorldSiteId);
      bumpLaneVersion(index, 'worldSites');
    }
  }
  if (e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey)
      && index.capitalBossCast.delete(e)) {
    bumpLaneVersion(index, 'capitalBossCast');
  }
  if (e._indexActivityObjectSlotId !== undefined) {
    unindexSlotMember(index.byActivityObjectSlotId, e._indexActivityObjectSlotId, e);
    e._indexActivityObjectSlotId = undefined;
  }
  if (e._indexActivityActorSlotId !== undefined) {
    unindexSlotMember(index.byActivityActorSlotId, e._indexActivityActorSlotId, e);
    e._indexActivityActorSlotId = undefined;
  }
  if (e._indexSectorKey !== undefined) {
    unindexSlotMember(index.bySectorId, e._indexSectorKey, e);
    e._indexSectorKey = undefined;
    bumpLaneVersion(index, 'sectorMemberships');
  }
  // Vacated worldRecordId slots remap to the next live holder so map lookups answer the same
  // entity the entityList walk would have found (duplicate keepers exist for malformed rows).
  // Decrement the id the entity was COUNTED under — a post-spawn re-stamp can leave
  // data.worldRecordId pointing at a later id than the one the count incremented.
  const worldRecordId = e.data && e.data.worldRecordId;
  const countedWorldRecordId = e && e._wrIndexStamp !== undefined ? e._wrIndexStamp : worldRecordId;
  if (countedWorldRecordId != null && index.byWorldRecordIdCount instanceof Map) {
    const n = (index.byWorldRecordIdCount.get(countedWorldRecordId) || 0) - 1;
    if (n > 0) index.byWorldRecordIdCount.set(countedWorldRecordId, n);
    else index.byWorldRecordIdCount.delete(countedWorldRecordId);
  }
  if (countedWorldRecordId != null) {
    bumpLaneVersion(index, 'worldRecordIds');
    e._wrIndexStamp = undefined;
  }
  e._indexType = undefined;
  if (countedWorldRecordId != null && index.byWorldRecordId.get(countedWorldRecordId) === e) {
    index.byWorldRecordId.delete(countedWorldRecordId);
    const source = index._sourceList;
    if (Array.isArray(source)) {
      for (const survivor of source) {
        if (survivor && survivor !== e && survivor.alive !== false
          && survivor.data && survivor.data.worldRecordId === countedWorldRecordId) {
          index.byWorldRecordId.set(countedWorldRecordId, survivor);
          break;
        }
      }
    }
  }
  if (removedSpatialStatic) index.spatialStaticVersion++;
  if (removedPhysicsStatic) index.physicsStaticVersion++;
  index.version++;
  if (stampedType !== 'projectile') index.classifiableVersion++;
}

function bumpLaneVersion(index, lane) {
  const laneVersions = index.laneVersions;
  if (laneVersions) laneVersions[lane] = (laneVersions[lane] || 0) + 1;
}

// Canonical sector identity — first non-null of homeSectorId, data.homeSectorId,
// data.sectorId (the same chain the scoped-despawn and kill-capture readers run).
// The index does NOT apply a current-sector default: no stamp means the entity is
// global and belongs in every sector-scoped roster via the null bucket.
function entitySectorIndexKey(e) {
  if (!e) return null;
  const data = e.data;
  return e.homeSectorId || (data && (data.homeSectorId || data.sectorId)) || null;
}

// Multi-member keyed maps (slotId -> Set<entity>) — the ceres activity predicates require
// an exactly-one answer, so a key keeps every carrier, not just the first holder.
function unindexRoomSolid(index, e) {
  const key = e.data.roomSolidId;
  const owner = index.byRoomSolidId.get(key);
  // A same-wave replacement can already own this tag before its predecessor's sweep.
  if (owner === e) index.byRoomSolidId.delete(key);
  else if (owner instanceof Set) unindexSlotMember(index.byRoomSolidId, key, e);
}

function indexSlotMember(map, key, e) {
  let bucket = map.get(key);
  if (!bucket) { bucket = new Set(); map.set(key, bucket); }
  bucket.add(e);
}

function unindexSlotMember(map, key, e) {
  const bucket = map.get(key);
  if (!bucket) return;
  bucket.delete(e);
  if (bucket.size === 0) map.delete(key);
}

function removeFromIndexArray(list, e) {
  if (!Array.isArray(list)) return;
  const i = list.indexOf(e);
  if (i >= 0) {
    list.splice(i, 1);
    return true;
  }
  return false;
}

// Inverse of appendTypedLaneMembership for the removal paths — unconditional indexOf splices
// mean the live e.type is irrelevant here; only the counter-only lanes and the byStationId
// remap need the type the entity was actually indexed under (its _indexType stamp).
function removeTypedLaneMembership(index, e, m = IDX_MASK_ALL) {
  const stamped = e._indexType !== undefined ? e._indexType : e.type;
  removeEntityTypeMember(index, e, stamped);
  if (m & IDX_M_SHIP) {
    removeFromIndexArray(index.ships, e);
    if (removeFromIndexArray(index.shipLike, e)) bumpLaneVersion(index, 'shipLike');
    removeFromIndexArray(index.damageables, e);
    removeFromIndexArray(index.aiShips, e);
    removeFromIndexArray(index.weaponShips, e);
  }
  if (m & IDX_M_DRONE) {
    removeFromIndexArray(index.drones, e);
    if (removeFromIndexArray(index.shipLike, e)) bumpLaneVersion(index, 'shipLike');
    removeFromIndexArray(index.damageables, e);
  }
  if ((m & IDX_M_PROJECTILE) && removeFromIndexArray(index.projectiles, e)) bumpLaneVersion(index, 'projectiles');
  if ((m & IDX_M_PICKUP) && removeFromIndexArray(index.pickups, e)) bumpLaneVersion(index, 'pickups');
  if ((m & IDX_M_PAYLOAD) && removeFromIndexArray(index.payloads, e)) bumpLaneVersion(index, 'payloads');
  if ((m & IDX_M_CONTAINER) && stamped === 'container') removeFromIndexArray(index.containers, e);
  if (m & IDX_M_STATION) {
    if (removeFromIndexArray(index.stations, e)) bumpLaneVersion(index, 'stations');
    removeFromIndexArray(index.dockStations, e);
    removeFromIndexArray(index.gates, e);
    removeFromIndexArray(index.statics, e);
    removeFromIndexArray(index.damageables, e);
  }
  if (m & IDX_M_ASTEROID) {
    if (removeFromIndexArray(index.asteroids, e)) bumpLaneVersion(index, 'asteroids');
    removeFromIndexArray(index.statics, e);
    removeFromIndexArray(index.mineables, e);
  }
  if ((m & IDX_M_FAUNA) && removeFromIndexArray(index.fauna, e)) bumpLaneVersion(index, 'fauna');
  if (stamped === 'freighter') bumpLaneVersion(index, 'freighters');
  if (m & IDX_M_WRECK) {
    if (removeFromIndexArray(index.wrecks, e)) bumpLaneVersion(index, 'wrecks');
    removeFromIndexArray(index.mineables, e);
  }
  if (m & IDX_M_FX) removeFromIndexArray(index.fx, e);
  if (m & IDX_M_MINE) {
    removeFromIndexArray(index.mines, e);
    removeFromIndexArray(index.damageables, e);
  }
  if (m & IDX_M_VECTOR_MINE) removeFromIndexArray(index.vectorMines, e);
  if (m & IDX_M_SNARE) removeFromIndexArray(index.snares, e);
  if (m & IDX_M_CHARGE) removeFromIndexArray(index.charges, e);
  if ((m & IDX_M_BOMB) && removeFromIndexArray(index.bombs, e)) bumpLaneVersion(index, 'bombs');
  if (m & IDX_M_DAMAGEABLE_MISC) removeFromIndexArray(index.damageables, e);
  if (stamped === 'station') {
    const stationId = e.data && e.data.stationId;
    if (stationId && index.byStationId.get(stationId) === e) {
      index.byStationId.delete(stationId);
      for (const station of index.stations) {
        if (station && station.alive && station.data && station.data.stationId === stationId) {
          index.byStationId.set(stationId, station);
          break;
        }
      }
    }
  }
}

/**
 * Post-spawn type flips. appendTypedLaneMembership runs the type switch exactly once at
 * spawn and flips never re-key, so a ship rebadged 'wreck'/'anomaly' keeps shipLike and
 * damageables membership while wrecks/mineables readers never see it. Re-keys just the
 * type-derived slice to match e.type — the typed switch plus the verdict lanes it feeds
 * (movables, radar split, spatial/physics static-dynamic tiers); data-keyed buckets and
 * the collidables set itself are untouched.
 */
export function syncEntityTypeLaneMembership(index, e, state = null) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e || e.alive === false) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const prev = e._indexType;
  if (prev === e.type) return;
  // Verdict lanes outside the typed switch key on type too (movables, the radar split, the
  // spatial/physics static-dynamic tiers). Evaluate the append predicates under the stamped
  // type, then the live one — the readers are pure functions of the entity.
  const next = e.type;
  e.type = prev;
  const wasMovable = isMovableEntity(e);
  const wasInMovables = wasMovable && !isBoundShotEntity(e);
  const wasPhysicsSynced = shouldSyncPhysicsBodyEntity(e);
  const wasPhysicsDynamic = wasPhysicsSynced && isDynamicPhysicsBodyEntity(e);
  const wasRadar = radarLaneForEntity(e);
  e.type = next;
  const isMovable = isMovableEntity(e);
  const isInMovables = isMovable && !isBoundShotEntity(e);
  const isPhysicsSynced = shouldSyncPhysicsBodyEntity(e);
  const isPhysicsDynamic = isPhysicsSynced && isDynamicPhysicsBodyEntity(e);
  const isRadar = radarLaneForEntity(e);
  removeTypedLaneMembership(index, e);
  appendTypedLaneMembership(index, e);
  // Counter-only lanes sit outside the switch — mirror the append-time bumps for the new type.
  if (e.type === 'freighter') bumpLaneVersion(index, 'freighters');
  if (wasInMovables !== isInMovables) {
    if (isInMovables) index.movables.push(e);
    else removeFromIndexArray(index.movables, e);
  }
  if (wasMovable !== isMovable && !e.collides) {
    if (isMovable) removeFromIndexArray(index.spatialPassive, e);
    else index.spatialPassive.push(e);
  }
  if (wasRadar !== isRadar) {
    if (wasRadar === 'asteroids') removeFromIndexArray(index.radarAsteroids, e);
    else if (wasRadar === 'contacts') removeFromIndexArray(index.radarContacts, e);
    if (isRadar === 'asteroids') index.radarAsteroids.push(e);
    else if (isRadar === 'contacts') index.radarContacts.push(e);
  }
  if (e.collides && wasMovable !== isMovable) {
    if (isMovable) {
      if (removeFromIndexArray(index.spatialStatics, e)) index.spatialStaticVersion++;
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
    } else {
      if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
    }
  }
  if (wasPhysicsSynced !== isPhysicsSynced) {
    if (isPhysicsSynced) {
      index.physicsBodies.push(e);
      if (isPhysicsDynamic) index.physicsDynamics.push(e);
      else {
        index.physicsStatics.push(e);
        index.physicsStaticVersion++;
      }
    } else {
      removeFromIndexArray(index.physicsBodies, e);
      removeFromIndexArray(index.physicsDynamics, e);
      if (removeFromIndexArray(index.physicsStatics, e)) index.physicsStaticVersion++;
    }
  } else if (isPhysicsSynced && wasPhysicsDynamic !== isPhysicsDynamic) {
    if (isPhysicsDynamic) {
      if (removeFromIndexArray(index.physicsStatics, e)) index.physicsStaticVersion++;
      index.physicsDynamics.push(e);
    } else {
      removeFromIndexArray(index.physicsDynamics, e);
      index.physicsStatics.push(e);
      index.physicsStaticVersion++;
    }
  }
  const prevMask = ENTITY_INDEX_MASK.get(e);
  if (prevMask !== undefined) {
    let addMask = typedLaneMaskBit(e.type);
    if (isInMovables) addMask |= IDX_M_MOVABLE;
    if (isRadar === 'asteroids') addMask |= IDX_M_RADAR_ASTEROID;
    else if (isRadar === 'contacts') addMask |= IDX_M_RADAR_CONTACT;
    if (e.collides) addMask |= IDX_M_COLLIDABLE | (isMovable ? IDX_M_SPATIAL_DYNAMIC : IDX_M_SPATIAL_STATIC);
    else if (!isMovable) addMask |= IDX_M_SPATIAL_PASSIVE;
    if (isPhysicsSynced) addMask |= IDX_M_PHYSICS | (isPhysicsDynamic ? IDX_M_PHYSICS_DYNAMIC : IDX_M_PHYSICS_STATIC);
    ENTITY_INDEX_MASK.set(e, prevMask | addMask);
  }
  // Tag predicates may read the type; re-evaluate them (bumps only the tag lanes).
  syncEntityTagsInIndex(index, e);
  index.version++;
  index.classifiableVersion++;
  // A live type flip can move a body across the shot/solid boundary between
  // two contacts. Reuse the same supplemental slot as a mid-step birth.
  if (state?.mode === 'flight' && (prev === 'projectile') !== (next === 'projectile')) {
    recordStepSpatialSpawn(state, e);
  }
  noteActivityEntityTypeChangedForIndex(index, e);
}
bindTypeLaneSync(syncEntityTypeLaneMembership);

/**
 * Post-spawn activity slot-id writes. data.activityObjectSlotId / data.activityActorSlotId
 * arrive in spawn literals (append-covered) and in the durable-identity stamp helpers that
 * mutate live entity.data — those call sites run this so the keyed maps re-key exactly like
 * the type-lane sync does for type flips. Keys are compared against the indexed stamp the
 * same way removal is, so an entity stamped twice vacates the slot it actually occupies.
 */
export function syncEntityActivitySlotMembership(index, e) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || !e) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const data = e.data;
  const objectSlotId = data ? data.activityObjectSlotId : undefined;
  if (e._indexActivityObjectSlotId !== objectSlotId) {
    if (e._indexActivityObjectSlotId !== undefined) {
      unindexSlotMember(index.byActivityObjectSlotId, e._indexActivityObjectSlotId, e);
    }
    e._indexActivityObjectSlotId = objectSlotId != null ? objectSlotId : undefined;
    if (objectSlotId != null) indexSlotMember(index.byActivityObjectSlotId, objectSlotId, e);
  }
  const actorSlotId = data ? data.activityActorSlotId : undefined;
  if (e._indexActivityActorSlotId !== actorSlotId) {
    if (e._indexActivityActorSlotId !== undefined) {
      unindexSlotMember(index.byActivityActorSlotId, e._indexActivityActorSlotId, e);
    }
    e._indexActivityActorSlotId = actorSlotId != null ? actorSlotId : undefined;
    if (actorSlotId != null) indexSlotMember(index.byActivityActorSlotId, actorSlotId, e);
  }
}

/**
 * Post-spawn sector re-homes. e.homeSectorId / data.homeSectorId / data.sectorId arrive in
 * spawn literals (append-covered) and in the post-append restamps — traffic lane assignment,
 * activity-cast adoption, aftermath/materialize/record re-binds, mission targets, pallet-jack
 * escape. The stamp records the indexed key so a re-stamp vacates the bucket it actually
 * occupies — the same coverage contract the slot sync keeps. Effective changes bump the
 * sectorMemberships lane so (laneVersion, sectorId)-latched caches stop serving pre-move
 * membership, and sector-scoped roster builders read one bucket instead of entityList.
 */
export function syncEntitySectorMembership(index, e) {
  if (!index || index.__spacefaceEntityIndexV1 !== true || !e) return;
  repairEntityIndex(index);
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const key = entitySectorIndexKey(e);
  if (e._indexSectorKey === key) return;
  unindexSlotMember(index.bySectorId, e._indexSectorKey, e);
  e._indexSectorKey = key;
  indexSlotMember(index.bySectorId, key, e);
  bumpLaneVersion(index, 'sectorMemberships');
}

// Radar split at append (excluded types, then asteroid vs everything else) — evaluated under
// whatever type the caller needs so the type-flip sync can diff old vs new membership.
function radarLaneForEntity(e) {
  const t = e && e.type;
  if (t === 'projectile' || t === 'fx' || t === 'masslineSnare' || t === 'masslineSnareAnchor') {
    return null;
  }
  return t === 'asteroid' ? 'asteroids' : 'contacts';
}

/**
 * Post-spawn collides flips. append ran `if (e.collides)` exactly once at spawn and flips
 * never re-key, so an F→T body keeps real Rapier collision (physics syncs entityList) while
 * every bucket consumer — projectile broadphase (spatialStatics/spatialDynamics), autopilot
 * obstacles, optic-lane bodies, framing and spawn clearance �� treats it as absent. The flip
 * sites bump collidesFlipEpoch for the epoch-keyed caches; this re-keys just the collision
 * slice to match e.collides. Direction-agnostic, though today only F→T sites call it:
 * T→F stale presence is the separate, conservative over-inclusion caveat.
 */
export function syncEntityCollisionIndexMembership(index, e) {
  if (!index || !index.__spacefaceEntityIndexV1 || !e || e.alive === false) return;
  repairEntityIndex(index);
  // An entity the index never tracked must not enter a bucket here — removeEntityIndex
  // early-returns on unindexed ids, which would strand the row permanently.
  if (e.id != null && !index._indexedIds.has(e.id)) return;
  const present = index.collidables.indexOf(e) !== -1;
  const want = !!e.collides;
  if (want === present) return;
  bumpLaneVersion(index, 'collidables');
  if (want) {
    index.collidables.push(e);
    removeFromIndexArray(index.spatialPassive, e);
    if (isMovableEntity(e)) {
      index.spatialDynamics.push(e);
      index.spatialDynamicsVersion++;
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_COLLIDABLE | IDX_M_SPATIAL_DYNAMIC);
    } else {
      index.spatialStatics.push(e);
      index.spatialStaticVersion++;
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_COLLIDABLE | IDX_M_SPATIAL_STATIC);
    }
  } else {
    removeFromIndexArray(index.collidables, e);
    if (removeFromIndexArray(index.spatialStatics, e)) {
      index.spatialStaticVersion++;
      index.spatialPassive.push(e);
      const prevMask = ENTITY_INDEX_MASK.get(e);
      if (prevMask !== undefined) ENTITY_INDEX_MASK.set(e, prevMask | IDX_M_SPATIAL_PASSIVE);
    }
    if (removeFromIndexArray(index.spatialDynamics, e)) index.spatialDynamicsVersion++;
  }
  index.version++;
  index.classifiableVersion++;
}

// Batch counterpart of removeEntityIndex for multi-corpse ticks (sweep, sector despawn). One
// membership filter per bucket drops the whole corpse set while preserving survivor order
// exactly as the sequential indexOf+splice pass did — same final index state, and the version
// counters keep their exact per-corpse increments.
function removeEntitiesFromIndex(index, corpses) {
  if (!index || !index.__spacefaceEntityIndexV1 || !corpses || corpses.length === 0) return;
  repairEntityIndex(index);
  // Corpses whose id is no longer indexed were already stripped once — same early-return
  // removeEntityIndex applies per entity, so they must not be filtered a second time.
  const removed = new Set();
  const plainShots = new Set();
  let indexed = 0;
  let classifiableIndexed = 0;
  let unionMask = 0;
  for (let i = 0; i < corpses.length; i++) {
    const e = corpses[i];
    index.unbound.delete(e);
    if (!e || (e.id != null && !index._indexedIds.has(e.id))) continue;
    if (e.id != null) index._indexedIds.delete(e.id);
    removed.add(e);
    indexed++;
    const em = ENTITY_INDEX_MASK.get(e);
    unionMask |= (em !== undefined ? em : IDX_MASK_ALL);
    ENTITY_INDEX_MASK.delete(e);
    if (isPlainBulletMaskCorpse(e, em !== undefined ? em : IDX_MASK_ALL)) plainShots.add(e);
    // Same stamp rule as removeEntityIndex, read before the stamps clear below.
    const stampedType = e._indexType !== undefined ? e._indexType : e.type;
    if (stampedType !== 'projectile') classifiableIndexed++;
  }
  if (indexed === 0) return;
  if (unionMask & IDX_M_COLLIDABLE) {
    index.laneVersions.collidables = (index.laneVersions.collidables || 0)
      + removeCorpsesFromIndexArray(index.collidables, removed);
  }
  if (unionMask & IDX_M_SPATIAL_STATIC) index.spatialStaticVersion += removeCorpsesFromIndexArray(index.spatialStatics, removed);
  if (unionMask & IDX_M_SPATIAL_DYNAMIC) index.spatialDynamicsVersion += removeCorpsesFromIndexArray(index.spatialDynamics, removed);
  if (unionMask & IDX_M_PHYSICS) removeCorpsesFromIndexArray(index.physicsBodies, removed);
  if (unionMask & IDX_M_PHYSICS_STATIC) index.physicsStaticVersion += removeCorpsesFromIndexArray(index.physicsStatics, removed);
  if (unionMask & IDX_M_PHYSICS_DYNAMIC) removeCorpsesFromIndexArray(index.physicsDynamics, removed);
  if (unionMask & IDX_M_MOVABLE) removeCorpsesFromIndexArray(index.movables, removed);
  if (unionMask & IDX_M_SPATIAL_PASSIVE) removeCorpsesFromIndexArray(index.spatialPassive, removed);
  if (unionMask & IDX_M_RADAR_CONTACT) removeCorpsesFromIndexArray(index.radarContacts, removed);
  if (unionMask & IDX_M_RADAR_ASTEROID) removeCorpsesFromIndexArray(index.radarAsteroids, removed);
  if (unionMask & IDX_M_SHIP) removeCorpsesFromIndexArray(index.ships, removed);
  if (unionMask & IDX_M_DRONE) removeCorpsesFromIndexArray(index.drones, removed);
  if (unionMask & (IDX_M_SHIP | IDX_M_DRONE)) {
    index.laneVersions.shipLike = (index.laneVersions.shipLike || 0)
      + removeCorpsesFromIndexArray(index.shipLike, removed);
  }
  if (unionMask & IDX_M_PROJECTILE) {
    index.laneVersions.projectiles = (index.laneVersions.projectiles || 0)
      + removeCorpsesFromIndexArray(index.projectiles, removed);
  }
  if (unionMask & IDX_M_PICKUP) {
    index.laneVersions.pickups = (index.laneVersions.pickups || 0)
      + removeCorpsesFromIndexArray(index.pickups, removed);
  }
  if (unionMask & IDX_M_PAYLOAD) {
    index.laneVersions.payloads = (index.laneVersions.payloads || 0)
      + removeCorpsesFromIndexArray(index.payloads, removed);
  }
  if (unionMask & IDX_M_CONTAINER) removeCorpsesFromIndexArray(index.containers, removed);
  if (unionMask & IDX_M_STATION) {
    index.laneVersions.stations = (index.laneVersions.stations || 0)
      + removeCorpsesFromIndexArray(index.stations, removed);
    removeCorpsesFromIndexArray(index.dockStations, removed);
    removeCorpsesFromIndexArray(index.gates, removed);
  }
  if (unionMask & IDX_M_ASTEROID) {
    index.laneVersions.asteroids = (index.laneVersions.asteroids || 0)
      + removeCorpsesFromIndexArray(index.asteroids, removed);
  }
  if (unionMask & IDX_M_FAUNA) {
    index.laneVersions.fauna = (index.laneVersions.fauna || 0)
      + removeCorpsesFromIndexArray(index.fauna, removed);
  }
  for (const e of removed) {
    // Counter/remap lanes key on the stamped type the entity was indexed under — the live
    // type can have flipped (syncEntityTypeLaneMembership leaves the stamp as truth).
    const stampedType = e && e._indexType !== undefined ? e._indexType : (e && e.type);
    if (plainShots.has(e)) {
      // Plain shots joined no data-keyed bucket at append; their bucket filters
      // above already dropped their lane rows with their own version bumps.
      removeEntityTypeMember(index, e, 'projectile');
      if (entityTagMaskOf(e)) removeEntityTags(index, e);
      continue;
    }
    removeEntityTypeMember(index, e, stampedType);
    removeEntityTags(index, e);
    if (e.data?.roomSolidId != null) unindexRoomSolid(index, e);
    if (stampedType === 'freighter') {
      index.laneVersions.freighters = (index.laneVersions.freighters || 0) + 1;
    }
    if (e && e.data && e.data.machine) {
      index.laneVersions.machines = (index.laneVersions.machines || 0) + 1;
    }
    if (e && e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)) {
      index.laneVersions.flavorCarriers = (index.laneVersions.flavorCarriers || 0) + 1;
    }
    if (e && e.data && e.data.role === 'world_site_root') {
      index.laneVersions.worldSiteRoots = (index.laneVersions.worldSiteRoots || 0) + 1;
    }
    if (e && e.data && e.data.worldSiteId != null) {
      const bucket = index.byWorldSiteId.get(e.data.worldSiteId);
      if (bucket && bucket.delete(e)) {
        if (bucket.size === 0) index.byWorldSiteId.delete(e.data.worldSiteId);
        index.laneVersions.worldSites = (index.laneVersions.worldSites || 0) + 1;
      }
    }
    if (e && e.data && (e.data.capitalBossActorKey || e.data.capitalBossWingKey)
        && index.capitalBossCast.delete(e)) {
      index.laneVersions.capitalBossCast = (index.laneVersions.capitalBossCast || 0) + 1;
    }
    if (e && e._indexActivityObjectSlotId !== undefined) {
      unindexSlotMember(index.byActivityObjectSlotId, e._indexActivityObjectSlotId, e);
      e._indexActivityObjectSlotId = undefined;
    }
    if (e && e._indexActivityActorSlotId !== undefined) {
      unindexSlotMember(index.byActivityActorSlotId, e._indexActivityActorSlotId, e);
      e._indexActivityActorSlotId = undefined;
    }
    if (e && e._indexSectorKey !== undefined) {
      unindexSlotMember(index.bySectorId, e._indexSectorKey, e);
      e._indexSectorKey = undefined;
      index.laneVersions.sectorMemberships = (index.laneVersions.sectorMemberships || 0) + 1;
    }
  }
  if (unionMask & (IDX_M_ASTEROID | IDX_M_WRECK)) removeCorpsesFromIndexArray(index.mineables, removed);
  if (unionMask & IDX_M_WRECK) {
    index.laneVersions.wrecks = (index.laneVersions.wrecks || 0)
      + removeCorpsesFromIndexArray(index.wrecks, removed);
  }
  if (unionMask & IDX_M_FX) removeCorpsesFromIndexArray(index.fx, removed);
  if (unionMask & IDX_M_MINE) removeCorpsesFromIndexArray(index.mines, removed);
  if (unionMask & IDX_M_VECTOR_MINE) removeCorpsesFromIndexArray(index.vectorMines, removed);
  if (unionMask & IDX_M_SNARE) removeCorpsesFromIndexArray(index.snares, removed);
  if (unionMask & IDX_M_CHARGE) removeCorpsesFromIndexArray(index.charges, removed);
  if (unionMask & IDX_M_BOMB) {
    index.laneVersions.bombs = (index.laneVersions.bombs || 0)
      + removeCorpsesFromIndexArray(index.bombs, removed);
  }
  if (unionMask & (IDX_M_STATION | IDX_M_ASTEROID)) removeCorpsesFromIndexArray(index.statics, removed);
  if (unionMask & (IDX_M_SHIP | IDX_M_DRONE | IDX_M_STATION | IDX_M_MINE | IDX_M_DAMAGEABLE_MISC)) {
    removeCorpsesFromIndexArray(index.damageables, removed);
  }
  if (unionMask & IDX_M_SHIP) {
    removeCorpsesFromIndexArray(index.aiShips, removed);
    removeCorpsesFromIndexArray(index.weaponShips, removed);
  }
  // Station-slot remap lands on the first surviving live station with the same stationId —
  // the sequential rescans also skipped dead stations, so the outcome is identical.
  for (let i = 0; i < corpses.length; i++) {
    const e = corpses[i];
    const stampedType = e && e._indexType !== undefined ? e._indexType : (e && e.type);
    if (!e || stampedType !== 'station' || !removed.has(e)) continue;
    const stationId = e.data && e.data.stationId;
    if (stationId && index.byStationId.get(stationId) === e) {
      index.byStationId.delete(stationId);
      for (const station of index.stations) {
        if (station && station.alive && station.data && station.data.stationId === stationId) {
          index.byStationId.set(stationId, station);
          break;
        }
      }
    }
  }
  // Same remap for worldRecordId slots, one shared rescan for the whole corpse set — the
  // sequential path re-scanned the list per vacated key, the batch scans it once. Decrement
  // the id each corpse was counted under (the _wrIndexStamp lane), not its current stamp.
  let vacatedWorldRecordIds = null;
  for (let i = 0; i < corpses.length; i++) {
    const e = corpses[i];
    if (!e || !removed.has(e)) continue;
    if (plainShots.has(e)) { e._indexType = undefined; continue; }
    const worldRecordId = e.data && e.data.worldRecordId;
    const countedId = e._wrIndexStamp !== undefined ? e._wrIndexStamp : worldRecordId;
    if (countedId != null && index.byWorldRecordIdCount instanceof Map) {
      const n = (index.byWorldRecordIdCount.get(countedId) || 0) - 1;
      if (n > 0) index.byWorldRecordIdCount.set(countedId, n);
      else index.byWorldRecordIdCount.delete(countedId);
    }
    if (countedId != null) {
      bumpLaneVersion(index, 'worldRecordIds');
      e._wrIndexStamp = undefined;
    }
    e._indexType = undefined;
    if (countedId != null && index.byWorldRecordId.get(countedId) === e) {
      index.byWorldRecordId.delete(countedId);
      (vacatedWorldRecordIds || (vacatedWorldRecordIds = new Set())).add(countedId);
    }
  }
  if (vacatedWorldRecordIds && Array.isArray(index._sourceList)) {
    for (const survivor of index._sourceList) {
      if (!survivor || survivor.alive === false || !survivor.data) continue;
      const key = survivor.data.worldRecordId;
      if (key != null && vacatedWorldRecordIds.has(key) && !index.byWorldRecordId.has(key)) {
        index.byWorldRecordId.set(key, survivor);
      }
    }
  }
  index.version += indexed;
  index.classifiableVersion += classifiableIndexed;
}

// In-place order-preserving removal of every corpse in `removed` from one index bucket.
// Returns the dropped count so the version counters keep sequential semantics.
function removeCorpsesFromIndexArray(list, removed) {
  if (!Array.isArray(list)) return 0;
  let w = 0, dropped = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (removed.has(e)) { dropped++; continue; }
    list[w++] = e;
  }
  if (dropped) list.length = w;
  return dropped;
}

function entityIndexFullySynced(index, list) {
  return !!(index && index.__spacefaceEntityIndexV1 === true && index.ready === true
    && Array.isArray(list) && index._sourceList === list && index._sourceLength === list.length
    && index.byType instanceof Map && index.byTag instanceof Map
    && index._indexedIds instanceof Set && index.unbound instanceof Set);
}

function reconcileEntityIndexSource(index, list, state) {
  repairEntityIndex(index);
  if (entityIndexFullySynced(index, list)) return;
  clearEntityIndex(index);
  for (const e of list) appendEntityIndex(index, e);
  syncEntityListPositions(list);
  markEntityIndexSourceSynced(index, list);
  index.ready = true;
  restoreProjectileStore(state, index.projectiles);
}

// Core list writes keep the source stamp only when it was already true: after a foreign push or
// splice the lanes no longer describe the list, and re-stamping would make the mismatch permanent.
function entityIndexSourceSynced(index, list) {
  return !!(index && index.__spacefaceEntityIndexV1 && index._sourceList === list
    && index._sourceLength === list.length);
}

function settleEntityIndexSource(index, list, wasSynced) {
  if (!index || !index.__spacefaceEntityIndexV1) return;
  if (wasSynced) markEntityIndexSourceSynced(index, list);
  else index._sourceLength = -1;
}

function markEntityIndexSourceSynced(index, list) {
  if (!index || !index.__spacefaceEntityIndexV1) return;
  index._sourceList = list;
  index._sourceLength = list.length;
}

// Mid-life ai/weapons attach without a spawn/despawn is rare. append/remove already keep
// aiShips/weaponShips correct for membership. Rebuilding every preStep was O(ships) on the
// quiet registry pole; catch up on a fixed cadence so a hot attach still lands within a few
// ticks without paying the walk 60 Hz. Exported so contract checks (check-gameplay-core)
// bound their wait by the real window instead of a stale constant.
export const VOLATILE_INDEX_PERIOD_TICKS = 8;

function refreshVolatileEntityIndex(index, stateOrTick = 0) {
  if (!index || !index.__spacefaceEntityIndexV1) return false;
  const state = stateOrTick && typeof stateOrTick === 'object' ? stateOrTick : null;
  const tick = state ? (state.tick | 0) : (Number.isInteger(stateOrTick) ? stateOrTick : Math.floor(Number(stateOrTick) || 0));
  if (index._volatileReady === true) {
    const period = VOLATILE_INDEX_PERIOD_TICKS;
    if (((tick % period) + period) % period !== 0) return false;
  }
  index.aiShips.length = 0;
  index.weaponShips.length = 0;
  const ships = index.ships;
  for (let i = 0; i < ships.length; i++) {
    const e = ships[i];
    if (!e || !e.alive || e.type !== 'ship') continue;
    if (e.data && e.data.ai) index.aiShips.push(e);
    if (e.data && e.data.weapons && e.data.weapons.length) index.weaponShips.push(e);
  }
  // Mid-life combatant / activity-slot attach shares this cadence. Refresh the
  // near-work always-awake cache here so stampNearWorkBudget stays a boolean
  // read on the quiet 60 Hz path (same staleness window as aiShips).
  const shipLike = index.shipLike;
  for (let i = 0; i < shipLike.length; i++) {
    refreshNearWorkAlwaysAwake(shipLike[i], state);
  }
  index._volatileReady = true;
  return true;
}

// A rehydrated body can be a bullet without a bound flight row.
function isBoundShotEntity(e) {
  return e?.type === 'projectile' && projectileStoreOf(e)?.boundSlot(e) >= 0;
}

function isMovableEntity(e) {
  switch (e.type) {
    case 'ship':
    case 'drone':
    case 'projectile':
    case 'pickup':
    case 'payload':
    case 'fx':
      return true;
    // PQ-011: a Mass Seed's Rapier body stays FIXED (physicsStatics), but the entity itself moves
    // kinematically during travel — and the spatial-hash STATIC layer caches positions by version,
    // so classing it static would leave it bucketed at its spawn point and unacquirable at its lock
    // point. Movable membership puts it in the incremental dynamic layer (rehash follows pos) and
    // earns prevPos snapshots so renderer interpolation doesn't judder the travel animation.
    case 'massSeed':
      return true;
    // Alien Ecology: fauna are kinematic (physicsBody:false, collides:false) but move every
    // tick — movable membership keeps their spatial bucket + prevPos interpolation honest.
    case 'fauna':
      return true;
    // PQ-205.02: kinematic drift bombs participate in the spatial-dynamic layer so the
    // projectile-sweep hash follows the capsule. Pose is still bomb-owned (physicsBody:false).
    case 'bomb':
      return true;
    default:
      // A wreck stuck to a haul has no body of its own, and is carried every tick.
      if (e._haul) return true;
      // Wrecks and fracture chunks still follow the live physics authority so their
      // render interpolation snapshots stay current as the bodies move.
      return isDynamicPhysicsBodyEntity(e);
  }
}
