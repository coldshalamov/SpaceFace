// Observes completed evasions from fixed-tick body trajectories. Never writes physics or input.
import { isHostileForAI } from '../ai/hostility.js';
import { orderedProjectileStoreFor } from '../core/projectileFlight.js';
import { bodyLife, journalFor, observeAppliedImpulse, angleBetween } from './stuntEvidence.js';
import { entityIndexFresh, queryLooseAndStations, queryMapCandidates, stationsNear } from '../core/entityQuery.js';
import { distXZ } from '../core/math.js';

const pt=p=>({x:p.x,z:p.z});
function interceptSecondsScalar(dx, dz, rvx, rvz, radius) {
  const c = dx * dx + dz * dz - radius * radius;
  if (c <= 0) return 0;
  const b = 2 * (dx * rvx + dz * rvz);
  if (b >= 0) return Infinity;
  const a = rvx * rvx + rvz * rvz;
  const d = b * b - 4 * a * c;
  if (!(a > 0) || d < 0) return Infinity;
  const t = (-b - Math.sqrt(d)) / (2 * a);
  return t >= 0 ? t : Infinity;
}

export function interceptSeconds(relative,velocity,radius) {
  return interceptSecondsScalar(relative.x, relative.z, velocity.x, velocity.z, radius);
}
// Threat scan only needs bodies that can close in the 2s intercept window. Far rocks/pickups
// and opposite-hemisphere traffic were paying isHostileForAI on every entity every tick.
const THREAT_SCAN_RANGE_WU = 2400;
const THREAT_SCAN_RANGE_SQ = THREAT_SCAN_RANGE_WU * THREAT_SCAN_RANGE_WU;
// Ships are considered in Map order before the projectile store's admission order.
const threatShipScratch = [];

// The first 32 neighbours in Map order include bodies awaiting removal. Live
// spatial queries omit those bodies. The room's distant steel is never asked.
const HISTORY_LENGTH = 121;
const nearKeeps = new WeakMap(), neighbours = [];
function witnessFrame(state, playerId, px, pz, pvx, pvz, radius, frame) {
  frame ??= { tick: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, bodies: [] };
  frame.tick = state.tick;
  frame.pos.x = px;
  frame.pos.z = pz;
  frame.vel.x = pvx;
  frame.vel.z = pvz;
  const nearSq = radius * radius, bodies = frame.bodies;
  let count = 0;
  queryLooseAndStations(state, stationsNear(nearKeeps, state, px - radius, pz - radius, px + radius, pz + radius), (e) => {
    if (e.collides === false || !e.pos || e.id === playerId) return false;
    const dx = e.pos.x - px;
    if (dx * dx >= nearSq) return false;
    const dz = e.pos.z - pz;
    return dx * dx + dz * dz < nearSq && !!e.vel;
  }, neighbours);
  for (const e of neighbours) {
    const { x, z } = e.pos;
    const body = bodies[count] ??= { id: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 0 };
    body.id = e.id;
    body.pos.x = x;
    body.pos.z = z;
    body.vel.x = e.vel.x;
    body.vel.z = e.vel.z;
    body.radius = e.radius ?? 0;
    if (++count === 32) break;
  }
  neighbours.length = 0;
  bodies.length = count;
  return frame;
}

// First observation of a body assigns a serializable life number. The original
// ordered pair walk touches 0..n-2, and the last row only if some earlier
// boundary is free. Preserve that order even when a turn cannot earn a needle.
function freeBoundary(row, state, bodies) {
  if (row.lifeId === undefined) {
    row.lifeId = bodyLife(row.e, state)?.id ?? null;
    row.free = !bodies.has(row.lifeId);
  }
  return row.free;
}

function touchBoundaries(frame, state, bodies) {
  if (frame.touched) return;
  const rows = frame.rows;
  let count = rows.length - 1;
  for (let i = 0; i < count; i++) {
    if (freeBoundary(rows[i], state, bodies)) count = rows.length;
  }
  frame.touched = true;
}

function wouldHit(body, track, radius) {
  return interceptSecondsScalar(body.pos.x - track.playerPos.x, body.pos.z - track.playerPos.z,
    body.vel.x - track.playerVel.x, body.vel.z - track.playerVel.z, radius + (body.radius ?? 0)) <= 3;
}

// All threats share the same two physical frames. Advance the ordered search
// only as far as each threat needs so an early success never claims extra lives.
function* crossingPairs(frame, state, player, life, bodies) {
  const { rows, previous, old } = frame;
  const diameter = 2 * life.radius;
  const oldById = new Map();
  for (const body of old.bodies) oldById.set(body.id, body);
  for (const row of rows) {
    const e = row.e;
    row.old = oldById.get(e.id);
    row.moving = row.old && !(distXZ(e.vel, player.vel) < 0.1 * life.cruise);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const ra = rows[i], a = ra.e;
    if (!freeBoundary(ra, state, bodies)) continue;
    const px = player.pos.x - a.pos.x, pz = player.pos.z - a.pos.z;
    const prevX = previous.pos.x - ra.prev.x, prevZ = previous.pos.z - ra.prev.z;
    for (let k = i + 1; k < rows.length; k++) {
      const rb = rows[k], b = rb.e;
      if (!freeBoundary(rb, state, bodies) || !ra.moving || !rb.moving) continue;
      const x = b.pos.x - a.pos.x, z = b.pos.z - a.pos.z;
      const side = px * z - pz * x;
      const oldSide = prevX * (rb.prev.z - ra.prev.z) - prevZ * (rb.prev.x - ra.prev.x);
      if (side * oldSide > 0) continue;
      const along = (px * x + pz * z) / (x * x + z * z);
      if (along <= 0 || along >= 1) continue;
      const width = distXZ(a.pos, b.pos) - (a.radius ?? 0) - (b.radius ?? 0);
      if (width < 1.1 * diameter || width > 1.6 * diameter) continue;
      const priorWidth = distXZ(ra.old.pos, rb.old.pos) - ra.old.radius - rb.old.radius;
      if (Math.abs(priorWidth - width) < 0.2 * diameter) continue;
      yield { ra, rb, width, priorWidth };
    }
  }
  frame.touched = true;
}

export class StuntFlightObserver {
  constructor() {
    this.tracks = new Map();
    this.history = [];
    this._borrowedFrames = 0;
    this.lastTick = -1;
    this.lastDamageTick = this.lastContactTick = -Infinity;
    this._ownerHostility = new Map();
  }
  damage(tick){this.lastDamageTick=Math.max(this.lastDamageTick,tick);}
  contact(tick){this.lastContactTick=Math.max(this.lastContactTick,tick);}
  update(state, j = journalFor(state)) {
    const tick = state.tick, player = state.entities?.get(state.playerId);
    if(!j||!player?.pos||!player.vel||player.alive===false||tick<=this.lastTick)return [];
    this.lastTick=tick;
    const life=bodyLife(player,state),u=life.cruise,L=life.length,pr=life.radius;
    let incoming=false,threatScene=false;const results=[];
    const previous=this.history.at(-1);
    // Threat order determines both life numbers and which twelve tracks are admitted.
    const owners = this._ownerHostility;
    owners.clear();
    const px = player.pos.x, pz = player.pos.z, pvx = player.vel.x, pvz = player.vel.z, playerId = player.id;
    // Map order matters at admission, but only craft targeting the player
    // need insertion stamps, sorting, or a threat test.
    const lane = entityIndexFresh(state) ? state.entityIndex.shipLike : null;
    const ships = queryMapCandidates(state, Array.isArray(lane) ? lane : null, e =>
      (e.type === 'ship' || e.type === 'drone') &&
      (e.data?.ai?.activity?.targetId === playerId || e.data?.combat?.targetId === playerId), threatShipScratch);
    const store = orderedProjectileStoreFor(state);
    const scanThreat = (e, slot = -1) => {
      const ownerId = slot >= 0 ? store.owner[slot] : e.ownerId;
      if (ownerId === playerId || e.id === playerId || !e.pos || !e.vel) return;
      const flown = slot >= 0 && store.flightReady[slot];
      const dx=(flown ? store.x[slot]+store.ox : e.pos.x)-px;
      const dz=(flown ? store.z[slot]+store.oz : e.pos.z)-pz;
      if(dx*dx+dz*dz>THREAT_SCAN_RANGE_SQ)return;
      // In range and not the pilot's own: this scene can hold a track, so its
      // witness frame can be read by _gapRows later.
      threatScene = true;
      if (ownerId == null) {
        if (!isHostileForAI(state, e, player)) return;
      } else {
        // A burst shares one owner and one hostility decision within this scan.
        let hostile = owners.get(ownerId);
        if (hostile === undefined) {
          hostile = !!isHostileForAI(state, state.entities.get(ownerId), player);
          owners.set(ownerId, hostile);
        }
        if (!hostile) return;
      }
      const tl = bodyLife(e, state);
      let track = this.tracks.get(tl.id);
      if (incoming && !track && this.tracks.size >= 12) return;
      const radius=pr+(slot>=0 ? store.radius[slot] : e.radius??0);
      const rvx=(flown ? store.vx[slot] : e.vel.x)-pvx;
      const rvz=(flown ? store.vz[slot] : e.vel.z)-pvz;
      const t = incoming && track ? Infinity : interceptSecondsScalar(dx, dz, rvx, rvz, radius);
      if (t <= 2) incoming = true;
      if(!track&&t>=.2&&t<=1.2&&this.tracks.size<12) {
        track={id:`threat:${tl.id}:${tick}`,lifeId:tl.id,entityId:e.id,ownerId:ownerId??e.id,tick,intercept:t,
          playerPos:pt(player.pos),playerVel:pt(player.vel),threatPos:pt(e.pos),threatVel:pt(e.vel),radius,
          initialSeparation:Math.hypot(dx,dz),maxSeparation:0,minClearance:Infinity,relativeSpeed:0,rootId:null,completed:false};
        this.tracks.set(tl.id,track);
      }
      if(!track)return;
      // Minimum over the actual swept relative segment, not distance at a single frame.
      if(track.lastRelative) {
        const ax=track.lastRelative.x,az=track.lastRelative.z,vx=dx-ax,vz=dz-az;
        const d=vx*vx+vz*vz,tau=d>0?Math.max(0,Math.min(1,-(ax*vx+az*vz)/d)):0;
        const clearance=Math.hypot(ax+tau*vx,az+tau*vz)-radius;
        if(clearance<track.minClearance){track.minClearance=clearance;track.relativeSpeed=Math.hypot(rvx,rvz);}
        track.lastRelative.x = dx;
        track.lastRelative.z = dz;
      } else track.lastRelative = { x: dx, z: dz };
      track.lastSeen = tick;
      track.maxSeparation=Math.max(track.maxSeparation,Math.hypot(dx,dz));
    };
    for (let i = 0; i < ships.length; i++) scanThreat(ships[i]);
    store.visitOrdered(scanThreat);
    j.pressure={incomingInterception:incoming,tick};
    const controlled=Math.abs(state.input?.turn??0)+Math.abs(state.input?.throttle??0)+Math.abs(state.input?.strafe??0)>0.01
      ||state.input?.brake===true||state.input?.boost===true;
    let gapRows, playerSpeed;
    for(const [key,track] of this.tracks) {
      if(tick-track.tick>300){this.tracks.delete(key);continue;}
      if(track.completed)continue;
      let turn, dv;
      let root=track.rootId?j.roots.get(track.rootId):null;
      if(!root) {
        const influence=j.bodies.get(life.id),physical=influence&&j.roots.get(influence.rootId);
        if(physical&&physical.tick>=track.tick&&physical.tick-track.tick<=120)root=physical;
        else if(controlled&&tick-track.tick<=72) {
          turn = angleBetween(track.playerVel, player.vel);
          dv = Math.hypot(pvx-track.playerVel.x, pvz-track.playerVel.z);
          if (turn >= 20 || dv >= .2*u) root=observeAppliedImpulse(player,track.playerVel,player.vel,{actorId:player.id},tick,'flight',state);
        }
        if(root){track.rootId=root.id;root.threatAtRoot=track.id;root.threatIds=[track.entityId];}
      }
      if(!root||tick-root.tick>180)continue;
      if(root.kind==='impulse_charge'&&tick-root.tick>=45&&!root.nodes.some(n=>n.kind==='launch_retained')) {
        playerSpeed ??= Math.hypot(pvx, pvz);
        const exitSpeed = Math.hypot(root.after.x, root.after.z);
        root.nodes.push({kind:'launch_retained',tick,entityId:player.id,lifeId:life.id,deltaV:Math.hypot(root.dv.x,root.dv.z),
          exitSpeed,retainedSpeed:playerSpeed,retainedTicks:tick-root.tick});
      }
      if (!root.needle && previous && this.lastContactTick < track.tick) {
        // Every threat observes the same crossing. Keep the lookup lazy on quiet flights.
        if (gapRows === undefined) gapRows = (playerSpeed ??= Math.hypot(pvx, pvz)) >= 1.25*u
          ? this._gapRows(state, playerId, previous) : null;
        if (gapRows && (!gapRows.done || gapRows.pairs.length)) {
          turn ??= angleBetween(track.playerVel, player.vel);
          this._gap(state, player, life, root, track, gapRows, turn, j.bodies, playerSpeed);
        }
      }
      if (!(tick-root.tick>=60 && this.lastDamageTick<root.tick && this.lastContactTick<root.tick
          && track.minClearance>0 && track.maxSeparation-track.initialSeparation>=2*L)) continue;
      const displacement = distXZ(player.pos,track.playerPos);
      if (!(displacement>=3*L)) continue;
      turn ??= angleBetween(track.playerVel, player.vel);
      dv ??= Math.hypot(pvx-track.playerVel.x, pvz-track.playerVel.z);
      track.completed=true;
      const closeShave=(turn>=20||dv>=.2*u)&&track.minClearance<=.35*pr&&track.relativeSpeed>=.75*u;
      root.escape={completed:true,threatIds:[track.entityId],threatLifeIds:[track.lifeId],boundaryIds:root.needle?.boundaryIds??[],boundaryLifeIds:root.needle?.boundaryLifeIds??[],completedTick:tick,
        threatEpisodeId:track.id,displacement,separationGain:track.maxSeparation-track.initialSeparation,
        damageFreeTicks:tick-Math.max(root.tick,this.lastDamageTick),closestClearance:track.minClearance,closeShave};
      root.nodes.push({kind:'escape',tick,entityId:player.id,lifeId:life.id,threatId:track.entityId,...root.escape});
      results.push({tick,targetId:track.entityId,targetHostile:true,escape:root.escape,
        victimLife:{lifeId:track.lifeId,threatClass:'none',dead:false},
        stuntEvidence:structuredClone({revision:2,root,path:{tick,edges:0,usefulDeltaV:dv,
          momentum:root.kind==='flight'?0:life.mass*Math.hypot(root.dv.x,root.dv.z)},contact:null})});
    }
    // Discovery may have opened a track on an otherwise quiet tick.
    if (this.tracks.size || threatScene) {
      // Refill an expired frame only after every crossing has consumed the
      // old history. Restored rows can belong to a caller's save object.
      let expired;
      if (this.history.length === HISTORY_LENGTH) {
        expired = this.history.shift();
        if (this._borrowedFrames) {
          this._borrowedFrames--;
          expired = undefined;
        }
      }
      this.history.push(witnessFrame(state, playerId, px, pz, pvx, pvz, L * 8, expired));
    }
    return results;
  }
  _gapRows(state, playerId, previous) {
    if (previous.bodies.length < 2) return null;
    // Continuous flight has a direct offset. Gaps and restored histories
    // select the earliest qualifying frame instead.
    const frame = this.history.at(-31);
    const old = frame?.tick === state.tick - 31 ? frame
      : this.history.find(f=>f.tick<=state.tick-30&&f.tick>=state.tick-31);
    if (!old) return null;
    const rows = [];
    for (const body of previous.bodies) {
      const e = state.entities.get(body.id);
      if (e?.pos && e.vel && e.alive !== false && e.ownerId !== playerId)
        rows.push({ e, prev: body.pos, lifeId: undefined, free: false, old: null, moving: false });
    }
    return rows.length > 1 ? { rows, previous, old, touched: false, pairs: [], search: null, done: false } : null;
  }

  _gap(state, player, life, root, track, frame, turn, bodies, speed) {
    if (turn < 20) return touchBoundaries(frame, state, bodies);
    for (let i = 0; ; i++) {
      if (i === frame.pairs.length) {
        if (frame.done) return;
        frame.search ??= crossingPairs(frame, state, player, life, bodies);
        const next = frame.search.next();
        if (next.done) { frame.done = true; return; }
        frame.pairs.push(next.value);
      }
      const { ra, rb, width, priorWidth } = frame.pairs[i];
      if (!wouldHit(ra.old, track, life.radius) && !wouldHit(rb.old, track, life.radius)) continue;
      root.needle = { tick: state.tick, boundaryIds: [ra.e.id, rb.e.id],
        boundaryLifeIds: [ra.lifeId, rb.lifeId], width, priorWidth, speed };
      root.nodes.push({ kind: 'needle_crossing', entityId: player.id, ...root.needle });
      return;
    }
  }
  serialize(){return {revision:2,tracks:[...this.tracks],history:this.history,lastTick:this.lastTick,lastDamageTick:Number.isFinite(this.lastDamageTick)?this.lastDamageTick:null,lastContactTick:Number.isFinite(this.lastContactTick)?this.lastContactTick:null};}
  restore(raw) {
    if (raw?.revision !== 2) return;
    this.tracks = new Map((raw.tracks ?? []).slice(0, 12));
    this.history = (raw.history ?? []).slice(-HISTORY_LENGTH);
    this._borrowedFrames = this.history.length;
    this.lastTick = raw.lastTick ?? -1;
    this.lastDamageTick = raw.lastDamageTick ?? -Infinity;
    this.lastContactTick = raw.lastContactTick ?? -Infinity;
  }
}
