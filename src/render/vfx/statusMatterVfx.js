// Admitted status receivers keep their material between cadence pulses. Combat remains
// the sole source of duration, stacks and the Momentum Sink reference frame.
import * as THREE from 'three';
import { SHIPS } from '../../data/ships.js';
import { modelTruthRow } from '../../data/modelTruth.js';
import { mountDrawScale } from '../../data/modelTruthMounts.js';
import { MOMENTUM_SINK_STATUS_ID } from '../../data/combatDefs.js';
import {
  STATUS_ATTACHED_BURN_ID, STATUS_ATTACHED_GOO_ID, STATUS_ATTACHED_GRAVITY_ID,
  STATUS_ATTACHED_PINNED_ID, STATUS_ATTACHED_UNMOORED_ID,
  STATUS_ATTACHED_VENT_ID, matterKindForStatusId,
} from '../statusAttachedVfx.js';
import { motionReducedFromSettings } from '../vfxAccessibility.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { createActionSurfaceBatch, ActionPrimitiveComposer } from './actionPrimitives.js';
import { ForceParticleFlow } from './forceParticleFlow.js';
import { ASTEROID_FIELD_CELL, queryGridDisc } from '../../world/fieldGridDisc.js';
import { worldNowFor } from '../worldFrame.js';
import { visitAuthoredInstancePoolOwnerSlots } from '../partsLibrary.js';
import { setRockFrost } from '../forceLanguage/plowRim.js';
import { finite } from '../../core/math.js';

const TAU=Math.PI*2, STATUS_CAP=8, SINK_CAP=6;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
const SHAPES=new Map(SHIPS.map(row=>[row.id,row.visuals?.proportions]));
const RECIPES=Object.freeze({
  burn:Object.freeze({color:new THREE.Color(0xff823b),life:.32}),
  // Brighter wet chartreuse: dark olive on a dark hull reads only as a faint tinge at the
  // chase camera; the deposit must announce itself as matter sitting on the plating.
  goo:Object.freeze({color:new THREE.Color(0xa4d457),life:.48}),
  sink:Object.freeze({color:new THREE.Color(0xfeb669),life:.20}),
  gravity:Object.freeze({color:new THREE.Color(0x7ee7ff),life:.42}),
  pinned:Object.freeze({color:new THREE.Color(0x3d63d6),life:.5}),
  unmoored:Object.freeze({color:new THREE.Color(0xffd9a0),life:.5}),
  ionized:Object.freeze({color:new THREE.Color(0xbfe6ff),life:0}),
  cryo:Object.freeze({color:new THREE.Color(0xd8f3ff),life:0}),
  crystalHeat:Object.freeze({color:new THREE.Color(0xb0e5ee),life:.38}),
  fuelHeat:Object.freeze({color:new THREE.Color(0xf7a14f),life:.46}),
  metalHeat:Object.freeze({color:new THREE.Color(0x996440),life:.38}),
  // PIC-31 — hurt-hull vent gas: pale steel, exhaled not burning.
  vent:Object.freeze({color:new THREE.Color(0xcfe0ee),life:.7}),
});
function seedOf(id,status){
  const value=String(id)+status;let h=2166136261;
  for(let i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619);
  return (h>>>0)/4294967296;
}
function getEntity(state,id){return state.entities?.get?.(id)||state.entities?.get?.(Number(id))||state.world?.asteroidField?.byId?.get?.(id);}
const HEAT_STATUS='environment_heat';
const HEAT_ACTIVE=Object.freeze({expiresTick:Infinity,stacks:1});
// PIC-31 — the vent latch carries no expiry of its own; admission plus the
// _source branch below bound it to the live hull band instead.
const VENT_ACTIVE=Object.freeze({expiresTick:Infinity,stacks:1});
const materialHeat=body=>Math.max(0,finite(body?.data?.materialCondition?.heat,finite(body?.data?.heat)));

const ION_ARCS=3, ION_SEGMENTS=4, CRYO_SPARKLES=4;
function detailMaterials(){
  return {
    arc:new THREE.MeshBasicMaterial({color:0xbfe6ff,transparent:true,blending:THREE.AdditiveBlending,
      // Every arc segment lies on the same plane. Keep both views in one draw.
      depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,toneMapped:false,fog:false}),
    tint:new THREE.MeshBasicMaterial({color:0xd8f3ff,transparent:true,opacity:.25,depthWrite:true,depthFunc:THREE.LessDepth,
      polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:-1,toneMapped:false,fog:false}),
    sparkle:new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false,fog:false}),
  };
}

/** The ordinary precompile keepalive warms the same material variants used by live slots. */
export function createStatusMatterPrewarmGroup(){
  const group=new THREE.Group();group.name='SF_Precompile_StatusIonCryo';
  const materials=detailMaterials();
  for(const material of Object.values(materials)){
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,.1),material);
    mesh.frustumCulled=false;group.add(mesh);
  }
  return group;
}

function ionHash(id,bucket,salt){
  let h=Math.imul((id|0)^0x9e3779b9,0x85ebca6b)^Math.imul(bucket+salt*97,0xc2b2ae35);
  h=Math.imul(h^(h>>>16),0x7feb352d);return ((h^(h>>>15))>>>0)/4294967296;
}

/** Five points make exactly four segments; each complete arc is 6–10 WU long. */
export function writeIonizedArcPoints(out,entityId,tick,arcIndex){
  const bucket=Math.floor(tick/6),id=Math.floor(seedOf(entityId,'ionized')*0x7fffffff);
  const length=6+4*ionHash(id,bucket,arcIndex*7+1);
  for(let i=0;i<=ION_SEGMENTS;i++){
    out[i*2]=i/ION_SEGMENTS-.5;
    out[i*2+1]=(i===0||i===ION_SEGMENTS)?0:(ionHash(id,bucket,arcIndex*7+i+2)-.5)*.42;
  }
  let measured=0;
  for(let i=0;i<ION_SEGMENTS;i++)measured+=Math.hypot(out[(i+1)*2]-out[i*2],out[(i+1)*2+1]-out[i*2+1]);
  for(let i=0;i<out.length;i++)out[i]*=length/measured;
  return length;
}

function ionizedArcGeometry() {
  const segmentCount = ION_ARCS * ION_SEGMENTS;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segmentCount * 12), 3)
    .setUsage(THREE.DynamicDrawUsage));
  const indices = [];
  for (let i = 0; i < segmentCount; i++) {
    const vertex = i * 4;
    indices.push(vertex, vertex + 1, vertex + 2, vertex + 2, vertex + 1, vertex + 3);
  }
  geometry.setIndex(indices);
  return geometry;
}

function visibleTo(object,boundary){
  // The rock batch parks the source mesh but keeps its posed matrix current.
  if(object.userData?.asteroidInstanceAdopted && object.userData.poolLeafVisible!==false)object=object.parent;
  for(let node=object;node;node=node.parent){if(!node.visible)return false;if(node===boundary)return true;}
  return false;
}

function newDetails(parent,materials){
  const root=new THREE.Group();root.name='status-ion-cryo';root.visible=false;parent.add(root);
  // The three ribbons share a receiver transform, blend state and update cadence.
  const arcMesh = new THREE.Mesh(ionizedArcGeometry(), materials.arc);
  arcMesh.name = 'ionized-arcs';
  arcMesh.frustumCulled = false;
  arcMesh.renderOrder = 8;
  root.add(arcMesh);
  const sparkleGeometry=new THREE.OctahedronGeometry(.7,0);
  const sparkles=Array.from({length:CRYO_SPARKLES},(_,i)=>{
    const mesh=new THREE.Mesh(sparkleGeometry,materials.sparkle);mesh.name=`cryo-sparkle-${i}`;
    mesh.scale.y=.52;mesh.renderOrder=8;root.add(mesh);return mesh;
  });
  return {root,arcMesh,sparkles,sparkleGeometry,overlays:new Map(),owner:null,seated:false,bucket:-1,
    points:new Float32Array(10),seats:Array.from({length:CRYO_SPARKLES},()=>new THREE.Vector3()),
    inverse:new THREE.Matrix4(),ray:new THREE.Raycaster(),hits:[],position:new THREE.Vector3(),
    direction:new THREE.Vector3(0,-1,0)};
}

function clearDetails(s){
  if(s.frozenRoot){
    setRockFrost(s.frozenRoot,s.generation,0);
    s.frozenRoot=null;
  }
  if(!s.detail)return;
  const d=s.detail;d.root.visible=false;d.owner=null;d.seated=false;d.bucket=-1;
  for(const entry of d.overlays.values())d.root.remove(entry.mesh);
  d.overlays.clear();
}

const HEAT_RADIUS = 650;
const HEATED_MATERIAL_TYPES = new Set(['asteroid', 'wreck', 'prop', 'payload', 'cargo_pod', 'pickup']);
const heatDistances = new Float64Array(STATUS_CAP);

function heated(body) {
  return body && body.alive !== false && HEATED_MATERIAL_TYPES.has(body.type)
    && !body.data?.materialCondition?.reacted && materialHeat(body) >= .5 && valid(body.pos);
}

// The grid contains mostly cold, dormant rocks. Only stage hot ones and
// retain the field's squared reach test and exclusion of promoted bodies.
function heatedRocks(bucket, x, z, radius, rocks) {
  for (let i = 0; i < bucket.length; i++) {
    const rock = bucket[i];
    if (rock?.liveEntityId != null || !heated(rock)) continue;
    const dx = rock.pos.x - x, dz = rock.pos.z - z;
    const reach = radius + finite(rock.radius);
    if (dx * dx + dz * dz <= reach * reach) rocks.push(rock);
  }
}

// This synchronous selection also keeps the exact hypot cutoff and stable
// order for ties (live entities first, then grid order). No retained bodies.
function admitHeatedMaterial(body, pos, out) {
  const distance = Math.hypot(body.pos.x - pos.x, body.pos.z - pos.z);
  if (distance > HEAT_RADIUS + finite(body.radius)
      || (out.length === STATUS_CAP && distance >= heatDistances[STATUS_CAP - 1])
      || out.includes(body)) return;
  let i = Math.min(out.length, STATUS_CAP - 1);
  while (i && distance < heatDistances[i - 1]) {
    heatDistances[i] = heatDistances[i - 1];
    out[i] = out[i - 1];
    i--;
  }
  heatDistances[i] = distance;
  out[i] = body;
}

export function collectHeatedMaterialBodies(state, out, rocks) {
  out.length = 0;
  const pos = getEntity(state, state.playerId)?.pos;
  if (!valid(pos)) return out;
  const list = state.entityList;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      if (heated(list[i])) admitHeatedMaterial(list[i], pos, out);
    }
  }
  queryGridDisc(state.world?.asteroidField?.grid, ASTEROID_FIELD_CELL, pos.x, pos.z, HEAT_RADIUS, rocks, heatedRocks);
  for (let i = 0; i < rocks.length; i++) admitHeatedMaterial(rocks[i], pos, out);
  rocks.length = 0;
  return out;
}

export class StatusMatterVfx {
  constructor(scene,{toLocal=null}={}){
    this.batch=createActionSurfaceBatch(scene,{capacity:(STATUS_CAP+SINK_CAP)*8,name:'SF_StatusMatter'});
    this.mesh=this.batch.mesh;this.roots=[this.mesh];
    this.scene=scene;this.detailMaterials=detailMaterials();this.detailLive=0;
    this._activeDetail=null;
    this._visitDirect=node=>{
      if(node.isMesh&&!node.isInstancedMesh)this._overlay(node,node.geometry,node.matrixWorld,visibleTo(node,this._activeDetail.owner),false);
    };
    this._visitPool=(mesh,proxy,index,submitted,eligible)=>{
      this._overlay(proxy,mesh.geometry,proxy.matrixWorld,eligible,true);
    };
    this.particles=new ForceParticleFlow(this.mesh,{capacity:128});
    this.composer=new ActionPrimitiveComposer(this.batch,this.particles,toLocal);
    this.toLocal=toLocal;this.local={x:0,z:0};this.pose={x:0,y:0,z:0,rot:0};
    this.options={reducedMotion:false,reducedFlash:false,deferUpload:true};
    this.burst={kind:'heat',x:0,y:0,z:0,dx:1,dz:0,radius:3,seed:0,count:2,life:.25,strength:.7,deferUpload:true};
    this.slots=Array.from({length:STATUS_CAP+SINK_CAP},()=>({alive:false,id:null,entity:null,statusId:null,
      kind:null,recipe:null,seed:0,born:0,last:0,stopped:-1,expiresTick:0,stacks:1,particlePulse:-1,
      x:0,y:0,z:0,angle:0,hx:1,hz:1,top:0,hullY:0,axis:0,speed:0,opacity:1,truth:null,
      ventSide:0,ventLx:0,ventLz:0,ventTick:null,detail:null}));
    this.live=0;this.time=0;this.disposed=false;
    this.stats={live:0,surfaces:0,particles:0,powered:0,dropped:0};
  }
  _touch(body,statusId,kind,active,state){
    if(this.disposed||!body||body.alive===false||!valid(body.pos)||!(active?.expiresTick>state.tick))return null;
    const now=finite(worldNowFor(state),this.time);
    if(now<this.time){this.clear();this.time=now;}
    const first=kind==='sink'?STATUS_CAP:0,last=kind==='sink'?this.slots.length:STATUS_CAP;
    let slot=null,oldest=null;
    for(let i=first;i<last;i++){
      const s=this.slots[i];
      if(s.alive&&s.entity===body&&s.statusId===statusId){slot=s;break;}
      if(!s.alive&&!slot)slot=s;
      if(!oldest||s.last<oldest.last)oldest=s;
    }
    // Admission already selected these bodies. Replacing the oldest retained residue
    // preserves the existing hard cap when a newly nearby victim takes its place.
    if(!slot){slot=oldest;this.stats.dropped++;}
    if(!slot.alive||slot.entity!==body||slot.generation!==body.occupantGeneration||slot.statusId!==statusId||slot.stopped>=0){
      clearDetails(slot);
      if(!slot.alive)this.live++;
      slot.alive=true;slot.id=body.id;slot.entity=body;slot.generation=body.occupantGeneration;slot.statusId=statusId;slot.kind=kind;
      slot.recipe=RECIPES[kind];slot.seed=seedOf(body.id,statusId);slot.born=now;
      slot.stopped=-1;slot.particlePulse=-1;slot.ventTick=null;
    }
    slot.last=now;slot.expiresTick=active.expiresTick;slot.stacks=clamp(finite(active.stacks,1),1,3);
    const data=body.data;
    slot.truth=modelTruthRow(data?.defId)||modelTruthRow(data?.shipId)||modelTruthRow(data?.typeId)||modelTruthRow(body.id);
    this._pose(slot,state);
    return slot;
  }
  touchStatus(victim,state){
    const id=victim?.statusId,kind=matterKindForStatusId(id);
    if(!kind)return false;
    const body=getEntity(state,victim.entityId);
    // PIC-31 — the vent is not a status-bag entry: its latch lives on the
    // combat runtime (owned by src/combat/damage.js). Admit it while latched;
    // the per-frame _source branch below keeps it truthful to the hull band.
    if(id===STATUS_ATTACHED_VENT_ID){
      const vent=state.combat?.entities?.[victim.entityId]?.hullVent;
      if(!vent||typeof vent!=='object')return false;
      const slot=this._touch(body,id,kind,VENT_ACTIVE,state);
      if(!slot)return false;
      // A renewed receipt still contains the ORIGINAL world hit. Bind its
      // offset once per wound, even when a new worker snapshot copied the latch.
      const started=vent.startedTick??0;
      if(slot.ventTick===started)return true;
      slot.ventTick=started;
      slot.jet=null;
      const c=Math.cos(slot.angle),sn=Math.sin(slot.angle);
      const wx=finite(vent.x,slot.x)-slot.x,wz=finite(vent.z,slot.z)-slot.z;
      slot.ventSide=vent.side===-1?-1:1;
      slot.ventLx=c*wx+sn*wz;slot.ventLz=-sn*wx+c*wz;
      return !!slot;
    }
    const active=state.combat?.entities?.[victim.entityId]?.statuses?.[id];
    return !!this._touch(body,id,kind,active,state);
  }
  touchMomentum(body,active,plan,state){
    if(!plan?.active)return false;
    const s=this._touch(body,MOMENTUM_SINK_STATUS_ID,'sink',active,state);if(!s)return false;
    s.axis=Math.atan2(plan.axisZ,plan.axisX);s.speed=finite(plan.relativeSpeed);
    s.opacity=clamp(finite(plan.opacity,.7),.15,1);return true;
  }
  touchMaterial(body,state){
    const load=materialHeat(body);if(load<.5||body.data?.materialCondition?.reacted)return false;
    const material=body.data?.material,kind=material==='crystal'?'crystalHeat':material==='volatile'||material==='debris'?'fuelHeat':'metalHeat';
    const s=this._touch(body,HEAT_STATUS,kind,HEAT_ACTIVE,state);if(!s)return false;
    s.opacity=clamp(load/(material==='crystal'?48:36),.10,1);return true;
  }
  _pose(s,state){
    const body=s.entity,pose=readPresentedPose(body,state,this.pose);
    s.x=pose.x;s.z=pose.z;s.hullY=pose.y;s.angle=pose.rot;
    const radius=Math.max(.25,finite(body.radius,6)),data=body.data;
    const root=state.render?.meshes?.get?.(body.id)||body.view?.root||body.mesh,hull=root?.userData?.hull;
    const bounds=hull?.userData?.visualBounds||root?.userData?.visualBounds,size=bounds?.size;
    if(size&&size[0]>0&&size[2]>0){
      s.hx=size[0]*.5;s.hz=size[2]*.5;s.top=finite(bounds.center?.[1])+finite(size[1])* .5;
    }else if(s.truth?.bounds?.size){
      const row=s.truth,scale=mountDrawScale(row,body),b=row.bounds;
      s.hx=b.size[0]*scale*.5;s.hz=b.size[2]*scale*.5;
      s.top=(finite(b.center?.[1])+finite(b.size[1])*.5)*scale+finite(row.drawOffset?.[1]);
      const cx=finite(b.center?.[0])*scale+finite(row.drawOffset?.[0]);
      const cz=finite(b.center?.[2])*scale+finite(row.drawOffset?.[2]);
      s.x+=Math.cos(s.angle)*cx-Math.sin(s.angle)*cz;s.z+=Math.sin(s.angle)*cx+Math.cos(s.angle)*cz;
    }else if(body.type==='ship'||body.type==='drone'){
      const p=data?.proportions||SHAPES.get(data?.defId)||SHAPES.get(data?.shipId);
      s.hx=radius*finite(p?.length,1.35)*.5;s.hz=radius*finite(p?.halfWidth,.42);
      s.top=radius*finite(p?.height,.30)*.5;
    }else{s.hx=radius;s.hz=radius;s.top=radius*.40;}
    s.top+=s.hullY;
    s.y=s.top-.95;
  }
  _source(s,state,now){
    const body=getEntity(state,s.id);
    if(body!==s.entity||body?.occupantGeneration!==s.generation||body?.alive===false||!valid(body?.pos))return false;
    // PIC-31 — the vent stays truthful to the live hull, not to a status
    // expiry: latched, alive, and still sitting below the damaged-band edge.
    // Repair above the band and death both end it here (death also clears the
    // latch in damage.js). Same rule the collectors pin.
    if(s.statusId===STATUS_ATTACHED_VENT_ID){
      const vent=state.combat?.entities?.[s.id]?.hullVent;
      if(!vent||typeof vent!=='object')return false;
      const max=finite(body.hullMax,0);
      if(!(max>0)||(Math.max(0,finite(body.hull))/max)>=0.55)return false;
      if(now-s.last>.27)return false;
      return true;
    }
    if(s.statusId===HEAT_STATUS){
      if(body.data?.materialCondition?.reacted||materialHeat(body)<.5||now-s.last>.27)return false;
      s.opacity=clamp(materialHeat(body)/(body.data?.material==='crystal'?48:36),.10,1);return true;
    }
    const active=state.combat?.entities?.[s.id]?.statuses?.[s.statusId];
    if(!(active?.expiresTick>state.tick)||now-s.last>(s.kind==='sink'?.19:.27))return false;
    if(s.kind==='sink'){
      const frame=active.data?.frameVelocity;
      if(active.data?.frameKind!=='attacker_velocity'||active.data?.frameReady!==true||!valid(frame)||!valid(body.vel))return false;
      const dx=body.vel.x-frame.x,dz=body.vel.z-frame.z;s.speed=Math.hypot(dx,dz);
      if(s.speed<=.25)return false;
      s.axis=Math.atan2(-dz,-dx);
    }
    s.expiresTick=active.expiresTick;s.stacks=clamp(finite(active.stacks,1),1,3);return true;
  }
  _at(s,lx,lz){
    const c=Math.cos(s.angle),sn=Math.sin(s.angle);
    this.pose.x=s.x+c*lx-sn*lz;this.pose.z=s.z+sn*lx+c*lz;
  }
  _overlay(source,geometry,matrix,visible,pooled){
    const d=this._activeDetail;if(!d||!geometry)return;
    let entry=d.overlays.get(source);
    if(!entry){
      const mesh=new THREE.Mesh(geometry,this.detailMaterials.tint);
      mesh.name='cryo-hull-tint';mesh.matrixAutoUpdate=false;mesh.frustumCulled=false;mesh.renderOrder=7;
      // Geometry stays owned by the hull; clearing a status only removes this receiver.
      mesh.userData.borrowedGeometryMaterial=true;d.root.add(mesh);
      entry={mesh,source,pooled};d.overlays.set(source,entry);d.seated=false;
    }
    entry.pooled=pooled;entry.mesh.visible=visible;
    entry.mesh.matrix.copy(matrix);entry.mesh.matrixWorldNeedsUpdate=true;entry.mesh.updateMatrixWorld(true);
  }
  _drawDetails(s,state){
    const root=state.render?.meshes?.get?.(s.id)||s.entity.view?.root||s.entity.mesh;
    // An adopted rock already has the exact surface, pigment and draw pose.
    // Never duplicate its geometry or raycast a hidden leaf for a frost shell.
    if(s.frozenRoot&&s.frozenRoot!==root)clearDetails(s);
    if(s.kind==='cryo'&&s.entity.type==='asteroid'
        &&root?.userData?.asteroidInstanceBody?.visible===false
        &&setRockFrost(root,s.generation,.55+.15*s.stacks)){
      if(s.detail?.owner)clearDetails(s);
      s.frozenRoot=root;
      return;
    }
    if(s.frozenRoot)clearDetails(s);
    const d=s.detail||(s.detail=newDetails(this.mesh,this.detailMaterials));
    d.root.visible=true;this.detailLive++;
    const ion=s.kind==='ionized';
    d.arcMesh.visible=ion;
    for(const sparkle of d.sparkles)sparkle.visible=!ion;
    if(ion){
      const bucket=Math.floor(finite(state.tick)/6);
      if(this.toLocal)this.toLocal(s.x,s.z,this.local);else{this.local.x=s.x;this.local.z=s.z;}
      // Motion follows every pose, even while the six-tick arc shape is held.
      d.root.position.set(this.local.x,s.hullY,this.local.z);d.root.rotation.y=-s.angle;
      if(d.bucket===bucket)return;
      d.bucket=bucket;
      const positions = d.arcMesh.geometry.attributes.position;
      for(let a=0;a<ION_ARCS;a++){
        const points=d.points;
        writeIonizedArcPoints(points,s.id,state.tick,a);
        const angle=a*TAU/ION_ARCS+s.seed*TAU;
        const x=Math.cos(angle)*s.hx*.98,z=Math.sin(angle)*s.hz*.98;
        const tx=-Math.sin(angle),tz=Math.cos(angle),nx=-tz,nz=tx;
        for(let i=0;i<ION_SEGMENTS;i++){
          const ax=x+tx*points[i*2]+nx*points[i*2+1],az=z+tz*points[i*2]+nz*points[i*2+1];
          const bx=x+tx*points[i*2+2]+nx*points[i*2+3],bz=z+tz*points[i*2+2]+nz*points[i*2+3];
          const span=Math.hypot(bx-ax,bz-az)||1,wx=-(bz-az)/span*.32,wz=(bx-ax)/span*.32;
          const vertex = (a * ION_SEGMENTS + i) * 4;
          const y = s.top - s.hullY + .8;
          positions.setXYZ(vertex, ax + wx, y, az + wz);
          positions.setXYZ(vertex + 1, ax - wx, y, az - wz);
          positions.setXYZ(vertex + 2, bx + wx, y, bz + wz);
          positions.setXYZ(vertex + 3, bx - wx, y, bz - wz);
        }
      }
      positions.needsUpdate = true;
      return;
    }
    d.root.position.set(0,0,0);d.root.rotation.set(0,0,0);
    if(!root?.isObject3D){d.root.visible=false;return;}
    root.updateWorldMatrix(true,true);
    this._activeDetail=d;
    if(d.owner!==root){
      clearDetails(s);d.owner=root;d.root.visible=true;
      (root.userData.hull||root).traverse(this._visitDirect);
    }
    for(const entry of d.overlays.values()){
      entry.mesh.visible=false;
      if(!entry.pooled)this._overlay(entry.source,entry.source.geometry,entry.source.matrixWorld,visibleTo(entry.source,root),false);
    }
    visitAuthoredInstancePoolOwnerSlots(this.scene,root,this._visitPool);
    if(root.userData.hull&&root.userData.hull!==root)visitAuthoredInstancePoolOwnerSlots(this.scene,root.userData.hull,this._visitPool);
    this._activeDetail=null;
    if(!d.seated){
      d.inverse.copy(root.matrixWorld).invert();
      for(let i=0;i<CRYO_SPARKLES;i++){
        const lx=s.hx*(i<2?-.2:.2),lz=s.hz*(i%2?-.22:.22);
        this._at(s,lx,lz);
        if(this.toLocal)this.toLocal(this.pose.x,this.pose.z,this.local);else{this.local.x=this.pose.x;this.local.z=this.pose.z;}
        d.position.set(this.local.x,s.top+Math.max(s.hx,s.hz)+8,this.local.z);
        d.ray.set(d.position,d.direction);d.hits.length=0;
        for(const entry of d.overlays.values())if(entry.mesh.visible)d.ray.intersectObject(entry.mesh,false,d.hits);
        let top=null;for(const hit of d.hits)if(!top||hit.distance<top.distance)top=hit;
        d.seats[i].set(this.local.x,top?top.point.y+.42:s.top+.42,this.local.z).applyMatrix4(d.inverse);
      }
      d.seated=true;
    }
    for(let i=0;i<CRYO_SPARKLES;i++)d.sparkles[i].position.copy(d.seats[i]).applyMatrix4(root.matrixWorld);
  }
  _draw(s,now,reduced,flash){
    this.composer.slot=s;
    const age=Math.max(0,now-s.born),cold=s.stopped>=0;
    const retired=cold?clamp((now-s.stopped)/s.recipe.life):0;
    const clock=reduced?.31:age,seed=s.seed*TAU,scale=clamp(Math.min(s.hx,s.hz),1.6,18);
    const alpha=smooth(age/.065)*(1-smooth(retired))*(flash?.52:1);
    const heat=cold?.12*(1-retired):1;
    const p=this.composer;
    let wind=s.angle+Math.PI;
    if(s.kind==='burn'){
      const burnLoad = clamp((s.stacks - 1) / 2);
      const burnScale = 0.86 + burnLoad * 0.46;
      // All three vents share the same apparent wind. The otherwise
      // unused reach channel (-1) selects the burning fold or wet patch.
      const vx=finite(s.entity.vel?.x),vz=finite(s.entity.vel?.z);
      if(!cold&&!reduced&&vx*vx+vz*vz>9)wind=Math.atan2(-vz,-vx);
      // Three fixed damage seats feed unequal rolling tongues. A tongue sheds its
      // downstream edge and renews locally; neither the hull mark nor the assembly spins.
      for(let i=0;i<3;i++){
        const side=i===1?-1:1,lx=s.hx*(-.40+i*.32),lz=s.hz*(side*(.26+s.seed*.18));
        this._at(s,lx,lz);const x=this.pose.x,z=this.pose.z;
        const arrival=clamp((age-i*.045)/.17),cut=cold?retired*(1.15+i*.1)-.1:-.1;
        const spread=burnLoad*(.16+i*.095);
        p.piece(3,x,z,s.angle,-scale*.34,scale*(.32+spread),scale*(.24+spread*.42),scale*.075,0,0,0,i*2.3,
          alpha*.84,arrival,cut,heat*.42);
        // A small burn has one main jet and two smouldering seats. More
        // feed opens the other jets without moving the existing wound.
        if(cold)continue;
        const supply=i===0?1:.26+.74*Math.min(1,burnLoad*(i===1?2:1.3));
        const fold=Math.sin(clock*(2.8+i*.57)+seed+i*1.9);
        p.piece(1,x,z,wind+(i-1)*.26,-scale*.08,scale*(1.25+i*.23)*burnScale*supply,
          scale*(.28+i*.035)*burnScale*supply,scale*(.48+i*.07)*burnScale*supply,scale*.21*fold*supply,0,-1,i*2.3,
          alpha*(.74+i*.07)*supply,arrival,-.1,1.15+burnLoad*.44+fold*.14);
      }
    }else if(s.kind==='goo'){
      // Adjacent lenticular deposits have unequal wet rims and redistribute thickness
      // slowly. On cutoff, material drains through local seams in different directions.
      for(let i=0;i<3;i++){
        const side=i===1?-1:1;this._at(s,s.hx*(-.42+i*.36),s.hz*side*.25);
        const arrival=clamp((age-i*.06)/.29),drain=cold?smooth((retired-i*.07)/(1-i*.07)):0;
        const ripple=reduced?0:Math.sin(clock*(.82+i*.19)+seed+i*2.2);
        const spread=(s.stacks-1)*(.075+i*.045);
        const width=scale*(.48+spread)*(1+ripple*.065);
        p.piece(3,this.pose.x,this.pose.z,s.angle+(i===1?Math.PI:0),-s.hx*.29,s.hx*(.23+spread),
          width,scale*(.20+i*.05)*(1+Math.sin(clock*.7+i)*.09),0,side*scale*.10*drain,-1,i*2.3,
          alpha*.97,arrival,drain*(1.2+i*.05)-.1,cold?.03:.44);
        if(i<2)p.piece(2,this.pose.x,this.pose.z,s.angle+side*.75,-scale*.15,scale*(.42+spread),
          scale*.105,scale*.07,scale*.19,side*width*.71,0,i*2.6,
          alpha*.50,arrival,drain*1.4-.1,cold?.03:.18);
      }
    }else if(s.kind==='gravity'){
      // Two staggered paired jaws contract across the visible hull, communicating
      // increased coupling before another field arrives. They are body-seated loads,
      // not a target UI ring or a false area of effect. Cutoff unloads each jaw outward.
      for(let i=0;i<2;i++){
        const phase=seed+i*2.4,stroke=reduced?.5:.5+.5*Math.sin(clock*(1.8+i*.31)+phase);
        const close=.70+.17*stroke,release=cold?retired*scale*.30:0;
        const at=s.hx*(i===0?-.34:.36),arrival=clamp((age-i*.055)/.24);
        for(let side=-1;side<=1;side+=2){
          this._at(s,at,side*(s.hz*close+release));
          p.piece(6,this.pose.x,this.pose.z,s.angle,-s.hx*.20,s.hx*.23,
            scale*.16,scale*.22,side*scale*(.20+.08*stroke),0,0,phase+side,
            alpha*.82,arrival,cold?retired*(1.2+i*.18)-.1:-.1,cold?.09:.68);
        }
      }
    }else if(s.kind==='pinned'){
      // A Well makes the hull heavy: broad flat platens bear down across the plating from both
      // flanks and hold there, one slow settling stroke and no release until the field lets go.
      // Cutoff unloads each platen outward. Cool deep blue, nothing rises.
      for(let i=0;i<3;i++){
        const phase=seed+i*1.7,settle=reduced?.5:.5+.5*Math.sin(clock*(.55+i*.09)+phase);
        const at=s.hx*(-.40+i*.40),arrival=smooth((age-i*.07)/.34),release=cold?retired*scale*.34:0;
        for(let side=-1;side<=1;side+=2){
          this._at(s,at,side*(s.hz*(.60+.05*settle)+release));
          p.piece(6,this.pose.x,this.pose.z,s.angle,-s.hx*.20,s.hx*.20,
            scale*.26,scale*.12,side*scale*.07*settle,0,0,phase+side,
            alpha*.88,arrival,cold?retired*(1.2+i*.12)-.1:-.1,cold?.07:.52);
        }
      }
    }else if(s.kind==='unmoored'){
      // A Repulsor makes the hull light: loose lobes shed off the flanks and drift outward and
      // away, each on its own slow cycle, so the ship reads buoyant and un-tied. Warm pale.
      for(let i=0;i<2;i++){
        const at=s.hx*(i===0?-.30:.32);
        for(let side=-1;side<=1;side+=2){
          const lap=reduced?.35:(clock*(.34+i*.07)+seed+i*.43+(side<0?.5:0))%1,drift=lap*lap*(3-2*lap);
          this._at(s,at+s.hx*.10*drift,side*(s.hz*(.74+.60*drift)));
          p.piece(2,this.pose.x,this.pose.z,s.angle+side*(1.1+.35*drift),-scale*.10,scale*(.46+.14*drift),
            scale*.11,scale*.08,side*scale*.20*drift,0,0,seed+i*2.1+side,
            alpha*(reduced?.52:.68*(1-drift*.78)),smooth((age-i*.06)/.22),cold?retired*1.3-.1:-.1,cold?.05:.34);
        }
      }
    }else if(s.kind==='vent'){
      // The throat turns with the plate. Free gas beyond the lip has a
      // separate world-space endpoint, so a turn shears the stream.
      this._at(s,s.ventLx,s.ventLz);
      const axis=s.angle+Math.atan2(s.ventLz||s.ventSide*.01,s.ventLx);
      const x=this.pose.x,z=this.pose.z;
      const j=s.jet??={x,z,t:now,tailX:x,tailZ:z,axis,run:0,first:true};
      const dt=now-j.t,moved=Math.hypot(x-j.x,z-j.z);
      const jump=dt<0||dt>.25||moved>scale*6||j.first;
      if(!cold){
        if(dt>0||jump)j.run=jump?0:j.run+(Math.min(1,moved/(dt*scale*9))-j.run)*(1-Math.exp(-dt*14));
        const lag=reduced||jump?1:1-Math.exp(-dt*6.7);
        const reach=scale*(1.08+.23*j.run);
        j.tailX+=(x+Math.cos(axis)*reach-j.tailX)*lag;
        j.tailZ+=(z+Math.sin(axis)*reach-j.tailZ)*lag;
        j.x=x;j.z=z;j.axis=axis;j.first=false;
      }
      j.t=now;
      const cutoff=cold?retired*1.42-.1:-.1;
      const pressure=.62+.38*(1-smooth(age/.36));
      const mouth=scale*(reduced?.34:.46);
      if(!cold||retired<.3)p.piece(2,j.x,j.z,j.axis,-scale*.06,mouth,scale*.086,scale*.076,
        scale*.025*s.ventSide,0,0,seed,alpha*pressure*(reduced?.42:.82),smooth(age/.09),
        cold?retired*4-.1:-.1,cold?.05:.45);
      if(!reduced){
        const ox=j.x+Math.cos(j.axis)*mouth*.61,oz=j.z+Math.sin(j.axis)*mouth*.61;
        const tx=j.tailX-ox,tz=j.tailZ-oz;
        const len=Math.min(scale*2.45,Math.hypot(tx,tz));
        const wind=Math.atan2(tz,tx);
        const spread=scale*(.155-.048*j.run);
        const peel=scale*s.ventSide*(.094+.044*Math.sin(clock*3.8+seed));
        if(len>scale*.1)p.piece(2,ox,oz,wind,0,len,spread,spread*.77,peel,0,0,seed+2.1,
          alpha*(.45+.16*j.run),smooth((age-.02)/.18),cutoff,cold?.04:.27);
      }
    }else if(s.kind==='metalHeat'){
      // Low, broken oxide islands. Fixed gaps expose the plating between pits.
      for(let i=0;i<5;i++){
        const phase=seed+i*2.4,load=s.opacity;
        const pit=scale*(.13+.11*load)*(.86+.18*Math.cos(phase));
        this._at(s,s.hx*.49*Math.cos(phase),s.hz*.46*Math.sin(phase));
        p.piece(3,this.pose.x,this.pose.z,s.angle+.34*Math.sin(phase),-pit*.6,pit*1.34,
          pit,scale*.035,0,0,0,phase,alpha*(.46+.33*load),clamp(age/.18),
          cold?retired*(1.12+i*.07)-.1:-.1,.045);
      }
    }else if(s.statusId===HEAT_STATUS){
      // Loaded seams remain seated on the heated body: crystal separates pale fracture
      // planes; fuel develops hot rolling lips. This advertises a real approaching reaction.
      const crystal=s.kind==='crystalHeat',load=s.opacity,cut=cold?retired*1.25-.1:-.1;
      for(let i=0;i<3;i++){
        this._at(s,s.hx*(-.45+i*.40),s.hz*(i===1?-.42:.37));
        const ripple=reduced?0:Math.sin(clock*(1.4+i*.27)+seed+i*2.1);
        p.piece(crystal?6:3,this.pose.x,this.pose.z,s.angle+(i===1?.62:-.42),
          -scale*.5,scale*.65,scale*(crystal?.11:.30)*(0.75+load*.45),
          scale*(crystal?.16:.13),scale*.13*ripple,0,0,seed+i*2.1,
          alpha*(.27+load*.67),clamp((age-i*.04)/.22),cut,cold?.07:.30+load*.9);
      }
    }else{
      // Loaded transverse ribs grip the resisting face of the actual hull ellipse.
      // Differential flex follows the signed stored-frame velocity; there is no halo.
      const local=s.axis-s.angle,c=Math.cos(local),sn=Math.sin(local);
      const reach=1/Math.sqrt(c*c/(s.hx*s.hx)+sn*sn/(s.hz*s.hz));
      const load=clamp(s.speed/90),axis=s.axis+Math.PI/2;
      for(let i=0;i<3;i++){
        const at=reach*(.34+i*.20),x=s.x+Math.cos(s.axis)*at,z=s.z+Math.sin(s.axis)*at;
        const flex=reduced?0:Math.sin(clock*(3.2+i*.67)+seed+i*2.1)*scale*.10*load;
        p.piece(6,x,z,axis,-scale*(.66-i*.08),scale*(.59-i*.04),scale*.105,scale*.17,
          scale*(.20+load*.12)+flex,0,0,i*2.1,alpha*s.opacity,
          clamp((age-i*.03)/.11),cold?retired*(1.27+i*.11)-.1:-.1,cold?.08:.7+load*.7);
      }
    }
    // Small hot parcels leave real burn seats only while the source is fed. Goo stays
    // on the body; sink stress lives in the ribs instead of a generic radial spray.
    if(s.kind==='burn'&&!cold&&!reduced&&age>.06){
      const pulse=Math.floor(age/.16);
      if(pulse>s.particlePulse){
        const seat=s.stacks<2?0:pulse%3;
        s.particlePulse=pulse;this._at(s,s.hx*(-.40+seat*.32),s.hz*(seat===1?-1:1)*(.26+s.seed*.18));
        if(this.toLocal)this.toLocal(this.pose.x,this.pose.z,this.local);else{this.local.x=this.pose.x;this.local.z=this.pose.z;}
        const b=this.burst;b.x=this.local.x;b.z=this.local.z;b.y=s.top+.25;
        b.dx=Math.cos(wind);b.dz=Math.sin(wind);b.radius=scale*.9;
        b.seed=s.seed+pulse*.381966;b.count=flash?1:Math.min(4,1+s.stacks);b.life=.25;b.strength=flash?.32:.64;
        this.particles.emit(b);
      }
    }
  }
  update(state={}){
    if(this.disposed)return 0;
    const now=finite(worldNowFor(state),this.time);if(now<this.time)this.clear();
    const dt=Math.max(0,now-this.time);this.time=now;
    if(!this.live&&!this.particles.live)return 0;
    const video=state.settings?.video,a11y=state.settings?.accessibility;
    const reduced=motionReducedFromSettings(state.settings)||!!(a11y?.reducedMotion||a11y?.motionReduce);
    const flash=!!(video?.flashReduce||a11y?.flashReduce||a11y?.reducedFlash);
    this.options.reducedMotion=reduced;this.options.reducedFlash=flash;
    if(reduced)this.particles.clear();else this.particles.update(dt,this.options);
    this.batch.begin(now,reduced,flash);this.live=0;this.stats.powered=0;this.detailLive=0;
    for(const s of this.slots){
      if(!s.alive)continue;
      const body=getEntity(state,s.id),same=body===s.entity&&body?.occupantGeneration===s.generation&&body?.alive!==false&&valid(body?.pos);
      if(body!==s.entity||body?.occupantGeneration!==s.generation){
        clearDetails(s);s.alive=false;s.entity=null;continue;
      }
      if(s.stopped<0&&!this._source(s,state,now)){
        const expiredBy=Math.max(0,(finite(state.tick)-s.expiresTick)/60);
        s.stopped=Math.max(s.born,Math.min(now-expiredBy,s.last+(s.kind==='sink'?.19:.27)));
      }
      if(s.stopped>=0&&now-s.stopped>=s.recipe.life){clearDetails(s);s.alive=false;s.entity=null;continue;}
      if(same)this._pose(s,state);
      this.live++;if(s.stopped<0)this.stats.powered++;
      if(s.kind==='ionized'||s.kind==='cryo')this._drawDetails(s,state);
      else this._draw(s,now,reduced,flash);
    }
    this.composer.endFrame(this.detailLive > 0);
    this.stats.live=this.live;this.stats.surfaces=this.batch.count;this.stats.particles=this.particles.live;
    return this.live;
  }
  reproject(dx,dz){
    if(this.disposed||(!this.live&&!this.particles.live))return;
    this.batch.reproject(dx,dz);this.particles.reproject(dx,dz);
    for(const s of this.slots)if(s.detail?.root.visible){s.detail.root.position.x+=dx;s.detail.root.position.z+=dz;}
  }
  clear(){
    if(this.disposed)return;
    for(const s of this.slots){clearDetails(s);s.alive=false;s.entity=null;}
    this.live=0;this.particles.clear();this.batch.begin(this.time);this.batch.end();this.mesh.visible=false;
    this.stats.live=this.stats.surfaces=this.stats.particles=this.stats.powered=0;
  }
  dispose(){
    if(this.disposed)return;this.clear();
    for(const s of this.slots)if(s.detail){
      s.detail.arcMesh.geometry.dispose();s.detail.sparkleGeometry.dispose();
      this.mesh.remove(s.detail.root);s.detail=null;
    }
    for(const material of Object.values(this.detailMaterials))material.dispose();
    this.particles.dispose();this.batch.dispose();this.disposed=true;
  }
}
