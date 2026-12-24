// Observes completed evasions from fixed-tick body trajectories. Never writes physics or input.
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { orderedProjectileStoreFor } from '../core/projectileFlight.js';
import { bodyLife, journalFor, observeAppliedImpulse, angleBetween } from './stuntEvidence.js';
import { queryLane } from '../core/entityQuery.js';

const pt=p=>({x:p.x,z:p.z});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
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
// spatial queries omit those bodies. Walk once, without rebuilding a parallel
// roster on each shot spawn, and reject distant cover on its first axis.
function witnessFrame(state, playerId, px, pz, pvx, pvz, radius) {
  const nearSq = radius * radius, bodies = [];
  for (const e of state.entities.values()) {
    if (!e || e.collides === false || !e.pos || e.id === playerId) continue;
    const pos = e.pos, x = pos.x, dx = x - px;
    if (dx * dx >= nearSq) continue;
    const z = pos.z, dz = z - pz;
    if (dx * dx + dz * dz >= nearSq || !e.vel) continue;
    bodies.push({ id: e.id, pos: { x, z }, vel: pt(e.vel), radius: e.radius ?? 0 });
    if (bodies.length === 32) break;
  }
  return { tick: state.tick, pos: { x: px, z: pz }, vel: { x: pvx, z: pvz }, bodies };
}

export class StuntFlightObserver {
  constructor(){this.tracks=new Map();this.history=[];this.lastTick=-1;this.lastDamageTick=-Infinity;this.lastContactTick=-Infinity;}
  damage(tick){this.lastDamageTick=Math.max(this.lastDamageTick,tick);}
  contact(tick){this.lastContactTick=Math.max(this.lastContactTick,tick);}
  update(state) {
    const tick=state.tick,player=state.entities?.get(state.playerId),j=journalFor(state);
    if(!j||!player?.pos||!player.vel||player.alive===false||tick<=this.lastTick)return [];
    this.lastTick=tick;
    const life=bodyLife(player,state),u=life.cruise,L=life.length,pr=life.radius;
    let incoming=false;const results=[];
    const previous=this.history.at(-1);
    // No open tracks + no live projectiles → history is only needle-gap input, which needs
    // open tracks. Ships keep the shared index query; projectiles use the store's ordered span.
    const ships = queryLane(state, 'shipLike', threatShipScratch, 'map');
    const tracksEmpty = this.tracks.size === 0;
    const store = orderedProjectileStoreFor(state);
    const px = player.pos.x, pz = player.pos.z, pvx = player.vel.x, pvz = player.vel.z, playerId = player.id;
    const scanThreat = (e, slot = -1) => {
      if(!e.pos||!e.vel||e.id===playerId)return;
      if (e.type !== 'projectile' && e.data?.ai?.activity?.targetId !== playerId
          && e.data?.combat?.targetId !== playerId) return;
      const ownerId = slot >= 0 ? store.owner[slot] : e.ownerId;
      if(ownerId===playerId)return;
      const flown = slot >= 0 && store.flightReady[slot];
      const dx=(flown ? store.x[slot]+store.ox : e.pos.x)-px;
      const dz=(flown ? store.z[slot]+store.oz : e.pos.z)-pz;
      if(dx*dx+dz*dz>THREAT_SCAN_RANGE_SQ)return;
      if (!isHostileForAI(state, ownerId != null ? state.entities.get(ownerId) : e, player)) return;
      const radius=pr+(slot>=0 ? store.radius[slot] : e.radius??0);
      const rvx=(flown ? store.vx[slot] : e.vel.x)-pvx;
      const rvz=(flown ? store.vz[slot] : e.vel.z)-pvz;
      const t=interceptSecondsScalar(dx,dz,rvx,rvz,radius);
      if(t<=2)incoming=true;
      const tl=bodyLife(e,state);let track=this.tracks.get(tl.id);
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
      }
      track.lastRelative={x:dx,z:dz};track.lastSeen=tick;
      track.maxSeparation=Math.max(track.maxSeparation,Math.hypot(dx,dz));
    };
    for (let i = 0; i < ships.length; i++) scanThreat(ships[i]);
    const shots = store.visitOrdered(scanThreat);
    const quietNoAmmo = tracksEmpty && shots === 0;
    j.pressure={incomingInterception:incoming,tick};
    const controlled=Math.abs(state.input?.turn??0)+Math.abs(state.input?.throttle??0)+Math.abs(state.input?.strafe??0)>0.01
      ||state.input?.brake===true||state.input?.boost===true;
    let gapRows;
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
        const speed=Math.hypot(player.vel.x,player.vel.z),exitSpeed=Math.hypot(root.after.x,root.after.z);
        root.nodes.push({kind:'launch_retained',tick,entityId:player.id,lifeId:life.id,deltaV:Math.hypot(root.dv.x,root.dv.z),
          exitSpeed,retainedSpeed:speed,retainedTicks:tick-root.tick});
      }
      if (!root.needle && previous && this.lastContactTick < track.tick) {
        // Every threat observes the same crossing. Keep the lookup lazy on quiet flights.
        if (gapRows === undefined) gapRows = Math.hypot(pvx,pvz) >= 1.25*u
          ? this._gapRows(state, playerId, previous) : null;
        if (gapRows) {
          turn ??= angleBetween(track.playerVel, player.vel);
          this._gap(state,player,life,root,track,previous,gapRows,turn);
        }
      }
      if (!(tick-root.tick>=60 && this.lastDamageTick<root.tick && this.lastContactTick<root.tick
          && track.minClearance>0 && track.maxSeparation-track.initialSeparation>=2*L)) continue;
      const displacement = distance(player.pos,track.playerPos);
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
    if (!quietNoAmmo || this.tracks.size) {
      this.history.push(witnessFrame(state, playerId, px, pz, pvx, pvz, L * 8));
      if (this.history.length > 121) this.history.shift();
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
    const oldById = new Map(), rows = [];
    for (const body of old.bodies) oldById.set(body.id, body);
    for (const body of previous.bodies) {
      const e = state.entities.get(body.id);
      if (e?.pos && e.vel && e.alive !== false && e.ownerId !== playerId)
        rows.push({ e, prev: body.pos, old: oldById.get(e.id), lifeId: undefined });
    }
    return rows.length > 1 ? rows : null;
  }
  _gap(state,player,life,root,track,previous,rows,turn) {
    const diameter=2*life.radius, bodies=journalFor(state).bodies;
    // First use of a life allocates a serialized sequence number. Keep the
    // pair order and short circuit even for a turn too small to cross.
    for (let i=0;i<rows.length-1;i++) {
      const ra=rows[i],a=ra.e,aa=ra.old;
      if (bodies.has(ra.lifeId ??= bodyLife(a,state)?.id ?? null)) continue;
      for (let k=i+1;k<rows.length;k++) {
        const rb=rows[k],b=rb.e,bb=rb.old;
        if (bodies.has(rb.lifeId ??= bodyLife(b,state)?.id ?? null) || !aa || !bb || turn<20) continue;
        const gap=distance(a.pos,b.pos)-(a.radius??0)-(b.radius??0),prior=distance(aa.pos,bb.pos)-aa.radius-bb.radius;
        if(gap<1.1*diameter||gap>1.6*diameter||Math.abs(prior-gap)<.2*diameter)continue;
        if(distance(a.vel,player.vel)<.1*life.cruise||distance(b.vel,player.vel)<.1*life.cruise)continue;
        const x=b.pos.x-a.pos.x,z=b.pos.z-a.pos.z,len2=x*x+z*z;
        const along=((player.pos.x-a.pos.x)*x+(player.pos.z-a.pos.z)*z)/len2;
        const side=(player.pos.x-a.pos.x)*z-(player.pos.z-a.pos.z)*x;
        const oldSide=(previous.pos.x-ra.prev.x)*(rb.prev.z-ra.prev.z)
          -(previous.pos.z-ra.prev.z)*(rb.prev.x-ra.prev.x);
        if(along<=0||along>=1||side*oldSide>0)continue;
        const hit=e=>interceptSecondsScalar(e.pos.x-track.playerPos.x,e.pos.z-track.playerPos.z,
          e.vel.x-track.playerVel.x,e.vel.z-track.playerVel.z,life.radius+(e.radius??0))<=3;
        if(!hit(aa)&&!hit(bb))continue;
        root.needle={tick:state.tick,boundaryIds:[a.id,b.id],boundaryLifeIds:[ra.lifeId,rb.lifeId],width:gap,priorWidth:prior,speed:Math.hypot(player.vel.x,player.vel.z)};
        root.nodes.push({kind:'needle_crossing',entityId:player.id,...root.needle});return;
      }
    }
  }
  serialize(){return {revision:2,tracks:[...this.tracks],history:this.history,lastTick:this.lastTick,lastDamageTick:Number.isFinite(this.lastDamageTick)?this.lastDamageTick:null,lastContactTick:Number.isFinite(this.lastContactTick)?this.lastContactTick:null};}
  restore(raw){if(raw?.revision!==2)return;this.tracks=new Map((raw.tracks??[]).slice(0,12));this.history=(raw.history??[]).slice(-121);this.lastTick=raw.lastTick??-1;this.lastDamageTick=raw.lastDamageTick??-Infinity;this.lastContactTick=raw.lastContactTick??-Infinity;}
}
