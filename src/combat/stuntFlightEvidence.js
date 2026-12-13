// Observes completed evasions from fixed-tick body trajectories. Never writes physics or input.
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { projectileStore } from '../core/projectileFlight.js';
import { bodyLife, journalFor, observeAppliedImpulse, angleBetween } from './stuntEvidence.js';
import { collidesFlipEpoch, entityIndexLaneVersion, entityIndexVersion } from '../world/livingWorldViews.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';

const pt=p=>({x:p.x,z:p.z});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
// Quiet history skip: with no open tracks and an empty projectile lane, the
// nearby-body history ring only serves needle-gap detection (needs open tracks).
// Skip the frame alloc + near-body walk while quiet; threat discovery and
// j.pressure keep master's every-tick cadence. Bench can disable to restore
// always-record history.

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
function isThreatCandidateType(type) {
  return type === 'ship' || type === 'projectile' || type === 'drone';
}

// Threat candidate types are spawn-fixed, so the subset is latched on the entity-index
// version (rebuilt once per spawn/despawn bump, walked in entities-Map order to keep
// track-creation order identical) instead of re-walking every entity every sim tick.
const _threatCandidates = { version: null, source: null, list: [] };
// Members are ship|projectile|drone — shipLike+projectiles lanes cover them exactly, so
// wreck/station/payload churn during stunt windows can't rebuild the list. -1 (index
// unready) falls back to the whole-version contract.
const THREAT_CANDIDATE_LANES = ['shipLike', 'projectiles'];
function threatCandidatesFor(state) {
  const laneVersion = entityIndexLaneVersion(state, THREAT_CANDIDATE_LANES);
  const version = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
  const cache = _threatCandidates;
  if (version == null || cache.version !== version || cache.source !== state.entities) {
    cache.version = version;
    cache.source = state.entities;
    cache.list.length = 0;
    for (const e of state.entities.values()) {
      if (e && isThreatCandidateType(e.type)) cache.list.push(e);
    }
  }
  return cache.list;
}
// Near-body history candidates have the same shape: pos/vel/collides-stable subset latched
// on the collidables lane version plus the collides-flip epoch — post-spawn `collides`
// writes that skip syncEntityCollisionIndexMembership bump no lane, so without the epoch a
// flipped body keeps its stale membership until the next spawn sweep. -1 (index unready)
// falls back to the whole-version contract. The cheap volatile checks (pos/vel alive/
// deleted) stay per tick.
const NEAR_BODY_LANES = ['collidables'];
const _nearBodyCandidates = { version: null, epoch: -1, source: null, list: [] };
function nearBodyCandidatesFor(state) {
  const laneVersion = entityIndexLaneVersion(state, NEAR_BODY_LANES);
  const version = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
  const epoch = collidesFlipEpoch();
  const cache = _nearBodyCandidates;
  if (version == null || cache.version !== version || cache.epoch !== epoch
    || cache.source !== state.entities) {
    cache.version = version;
    cache.epoch = epoch;
    cache.source = state.entities;
    cache.list.length = 0;
    for (const e of state.entities.values()) {
      if (e && e.collides !== false) cache.list.push(e);
    }
  }
  return cache.list;
}
function hostileThreat(state,e,player,ownerId) {
  const owner=ownerId!=null?state.entities.get(ownerId):e;
  if(!owner||!isHostileForAI(state,owner,player))return false;
  return e.type==='projectile'||e.data?.ai?.activity?.targetId===player.id||e.data?.combat?.targetId===player.id;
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
    // entityIndex.projectiles is the live append/remove lane — a zero-length read
    // is the cheap "empty projectile lane" test the exported package took from its
    // threat-index lanes (#40). No open tracks + no live projectiles → history is
    // only needle-gap input, which needs open tracks.
    const index = state.entityIndex;
    const hasIndex = entityIndexMarked(index);
    const projectileLane = hasIndex ? index.projectiles : null;
    const quietNoAmmo=this.tracks.size===0&&Array.isArray(projectileLane)&&projectileLane.length===0;
    const px = player.pos.x, pz = player.pos.z, pvx = player.vel.x, pvz = player.vel.z, playerId = player.id;
    const scanThreat = (e, slot = -1) => {
      if(!e?.pos||!e.vel||e.alive===false||e.id===playerId||!isThreatCandidateType(e.type))return;
      const ownerId = slot >= 0 ? projectileStore.owner[slot] : e.ownerId;
      if(ownerId===playerId)return;
      const flown = slot >= 0 && projectileStore.flightReady[slot];
      const dx=(flown ? projectileStore.x[slot]+projectileStore.ox : e.pos.x)-px;
      const dz=(flown ? projectileStore.z[slot]+projectileStore.oz : e.pos.z)-pz;
      if(dx*dx+dz*dz>THREAT_SCAN_RANGE_SQ)return;
      if(!hostileThreat(state,e,player,ownerId))return;
      const radius=pr+(slot>=0 ? projectileStore.radius[slot] : e.radius??0);
      const rvx=(flown ? projectileStore.vx[slot] : e.vel.x)-pvx;
      const rvz=(flown ? projectileStore.vz[slot] : e.vel.z)-pvz;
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
    if (hasIndex && index.ready === true && Array.isArray(index.shipLike) && Array.isArray(index.projectiles)) {
      const ships = index.shipLike;
      for (let i = 0; i < ships.length; i++) scanThreat(ships[i]);
      projectileStore.visitActive(index.projectiles, scanThreat);
    } else {
      const list = threatCandidatesFor(state);
      for (let i = 0; i < list.length; i++) scanThreat(list[i]);
    }
    j.pressure={incomingInterception:incoming,tick};
    const controlled=Math.abs(state.input?.turn??0)+Math.abs(state.input?.throttle??0)+Math.abs(state.input?.strafe??0)>0.01
      ||state.input?.brake===true||state.input?.boost===true;
    for(const [key,track] of this.tracks) {
      if(tick-track.tick>300){this.tracks.delete(key);continue;}
      if(track.completed)continue;
      const turn=angleBetween(track.playerVel,player.vel),dv=Math.hypot(player.vel.x-track.playerVel.x,player.vel.z-track.playerVel.z);
      let root=track.rootId?j.roots.get(track.rootId):null;
      if(!root) {
        const influence=j.bodies.get(life.id),physical=influence&&j.roots.get(influence.rootId);
        if(physical&&physical.tick>=track.tick&&physical.tick-track.tick<=120)root=physical;
        else if(controlled&&tick-track.tick<=72&&(turn>=20||dv>=.2*u)) {
          root=observeAppliedImpulse(player,track.playerVel,player.vel,{actorId:player.id},tick,'flight',state);
        }
        if(root){track.rootId=root.id;root.threatAtRoot=track.id;root.threatIds=[track.entityId];}
      }
      if(!root||tick-root.tick>180)continue;
      if(root.kind==='impulse_charge'&&tick-root.tick>=45&&!root.nodes.some(n=>n.kind==='launch_retained')) {
        const speed=Math.hypot(player.vel.x,player.vel.z),exitSpeed=Math.hypot(root.after.x,root.after.z);
        root.nodes.push({kind:'launch_retained',tick,entityId:player.id,lifeId:life.id,deltaV:Math.hypot(root.dv.x,root.dv.z),
          exitSpeed,retainedSpeed:speed,retainedTicks:tick-root.tick});
      }
      this._gap(state,player,life,root,track,previous,this._gapOldFrame(state));
      const escaped=distance(player.pos,track.playerPos)>=3*L&&track.maxSeparation-track.initialSeparation>=2*L
        &&tick-root.tick>=60&&this.lastDamageTick<root.tick&&this.lastContactTick<root.tick&&track.minClearance>0;
      if(!escaped)continue;
      track.completed=true;
      const closeShave=(turn>=20||dv>=.2*u)&&track.minClearance<=.35*pr&&track.relativeSpeed>=.75*u;
      root.escape={completed:true,threatIds:[track.entityId],threatLifeIds:[track.lifeId],boundaryIds:root.needle?.boundaryIds??[],boundaryLifeIds:root.needle?.boundaryLifeIds??[],completedTick:tick,
        threatEpisodeId:track.id,displacement:distance(player.pos,track.playerPos),separationGain:track.maxSeparation-track.initialSeparation,
        damageFreeTicks:tick-Math.max(root.tick,this.lastDamageTick),closestClearance:track.minClearance,closeShave};
      root.nodes.push({kind:'escape',tick,entityId:player.id,lifeId:life.id,threatId:track.entityId,...root.escape});
      results.push({tick,targetId:track.entityId,targetHostile:true,escape:root.escape,
        victimLife:{lifeId:track.lifeId,threatClass:'none',dead:false},
        stuntEvidence:structuredClone({revision:2,root,path:{tick,edges:0,usefulDeltaV:dv,
          momentum:root.kind==='flight'?0:life.mass*Math.hypot(root.dv.x,root.dv.z)},contact:null})});
    }
    // Quiet tick after discovery still empty: history unused until a track opens.
    // Needle-gap needs ~30 prior frames of an open episode; starting history when the
    // first track opens is within the 0.2–1.2 s stunt window. Re-check tracks.size —
    // the threat walk above may have just opened one.
    if(quietNoAmmo&&this.tracks.size===0){
      return results;
    }
    const frame={tick,pos:pt(player.pos),vel:pt(player.vel),bodies:[]};
    // Squared-range prefilter against the player position held in locals: the witness window is
    // ~8 hull lengths, so nearly every entity in a 500-body fight fails it, and the old form paid
    // a Math.hypot per entity per tick to learn that (PQ-210.01 Crucible CPU profile). Same
    // selection, same entity order, same 32-body cap.
    const nearR=L*8,nearSq=nearR*nearR;
    for(const e of nearBodyCandidatesFor(state)){
      if(frame.bodies.length>=32)break;
      if(!e?.pos||!e.vel||e.collides===false||e.id===player.id)continue;
      const dx=e.pos.x-px,dz=e.pos.z-pz;
      if(dx*dx+dz*dz>=nearSq)continue;
      frame.bodies.push({id:e.id,pos:pt(e.pos),vel:pt(e.vel),radius:e.radius??0});
    }
    this.history.push(frame);if(this.history.length>121)this.history.shift();
    return results;
  }
  _gapOldFrame(state) {
    // The reference frame depends only on the tick, so it is resolved once per update instead of
    // once per tracked threat (the history scan was running up to 12x per tick).
    return this.history.find(f=>f.tick<=state.tick-30&&f.tick>=state.tick-31);
  }
  _gap(state,player,life,root,track,previous,old) {
    if(root.needle||!previous||this.lastContactTick>=track.tick||Math.hypot(player.vel.x,player.vel.z)<1.25*life.cruise)return;
    if(!old)return;
    const diameter=2*life.radius,candidates=previous.bodies;
    // The pair loop below used to re-fetch BOTH entities, re-key bodyLife twice and linear-scan
    // the old frame for EVERY pair — O(n^2) entity/journal work per tick, named by the PQ-210.01
    // Crucible CPU profile. The memo keeps the exact call order (lazy, short-circuit-preserving:
    // bodyLife is still first touched at the same pair as before), so journal sequence numbers
    // — which are serialized — and every observable stay identical. Pure reads throughout.
    const bodies=journalFor(state).bodies;
    const oldById=new Map();for(const f of old.bodies)oldById.set(f.id,f);
    const memo=new Array(candidates.length);
    const resolve=(i)=>{
      let r=memo[i];
      if(!r){
        const ent=state.entities.get(candidates[i].id);
        r=memo[i]={ent,ok:!!(ent?.pos&&ent.vel&&ent.alive!==false&&ent.ownerId!==player.id),lifeId:undefined,old:false};
      }
      return r;
    };
    const lifeIdOf=(r)=>{if(r.lifeId===undefined)r.lifeId=bodyLife(r.ent,state)?.id??null;return r.lifeId;};
    const oldOf=(r)=>{if(r.old===false)r.old=oldById.get(r.ent.id);return r.old;};
    for(let i=0;i<candidates.length;i++){
      const ra=resolve(i);if(!ra.ok)continue;
      for(let k=i+1;k<candidates.length;k++) {
        const rb=resolve(k);if(!rb.ok)continue;
        const a=ra.ent,b=rb.ent;
        if(bodies.has(lifeIdOf(ra))||bodies.has(lifeIdOf(rb)))continue;
        const aa=oldOf(ra),bb=oldOf(rb);if(!aa||!bb)continue;
        const gap=distance(a.pos,b.pos)-(a.radius??0)-(b.radius??0),prior=distance(aa.pos,bb.pos)-aa.radius-bb.radius;
        if(gap<1.1*diameter||gap>1.6*diameter||Math.abs(prior-gap)<.2*diameter)continue;
        if(distance(a.vel,player.vel)<.1*life.cruise||distance(b.vel,player.vel)<.1*life.cruise)continue;
        const x=b.pos.x-a.pos.x,z=b.pos.z-a.pos.z,len2=x*x+z*z;
        const along=((player.pos.x-a.pos.x)*x+(player.pos.z-a.pos.z)*z)/len2;
        const side=(player.pos.x-a.pos.x)*z-(player.pos.z-a.pos.z)*x;
        const oldSide=(previous.pos.x-candidates[i].pos.x)*(candidates[k].pos.z-candidates[i].pos.z)
          -(previous.pos.z-candidates[i].pos.z)*(candidates[k].pos.x-candidates[i].pos.x);
        if(along<=0||along>=1||side*oldSide>0||angleBetween(track.playerVel,player.vel)<20)continue;
        const hit=e=>interceptSeconds({x:e.pos.x-track.playerPos.x,z:e.pos.z-track.playerPos.z},
          {x:e.vel.x-track.playerVel.x,z:e.vel.z-track.playerVel.z},life.radius+(e.radius??0))<=3;
        if(!hit(aa)&&!hit(bb))continue;
        root.needle={tick:state.tick,boundaryIds:[a.id,b.id],boundaryLifeIds:[bodyLife(a,state).id,bodyLife(b,state).id],width:gap,priorWidth:prior,speed:Math.hypot(player.vel.x,player.vel.z)};
        root.nodes.push({kind:'needle_crossing',entityId:player.id,...root.needle});return;
      }
    }
  }
  serialize(){return {revision:2,tracks:[...this.tracks],history:this.history,lastTick:this.lastTick,lastDamageTick:Number.isFinite(this.lastDamageTick)?this.lastDamageTick:null,lastContactTick:Number.isFinite(this.lastContactTick)?this.lastContactTick:null};}
  restore(raw){if(raw?.revision!==2)return;this.tracks=new Map((raw.tracks??[]).slice(0,12));this.history=(raw.history??[]).slice(-121);this.lastTick=raw.lastTick??-1;this.lastDamageTick=raw.lastDamageTick??-Infinity;this.lastContactTick=raw.lastContactTick??-Infinity;}
}
