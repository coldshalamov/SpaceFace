// Receipted action responses share one bounded surface batch and transported mesh matter.
// Source/contact ownership lives here; reusable physical constructions live in actionPrimitives.
import * as THREE from 'three';
import { ReceiptBounds } from './vfx/receiptBounds.js';
import { ForceParticleFlow } from './vfx/forceParticleFlow.js';
import { ContactEffects } from './vfx/contactEffects.js';
import { createActionSurfaceBatch, ActionPrimitiveComposer, actionPrimitiveForVerb } from './vfx/actionPrimitives.js';
import { ADDITIONAL_ACTION_VFX_RECIPES, resolveAdditionalActionVfxReceipt, committedAttackLaneReceipt } from './vfx/actionEventRecipes.js';
import { presentedAnchorXZ } from './presentedAnchor.js';
import { presentedAlpha, readPresentedLinePose } from './presentedFrameRecord.js';
import { readFrameOrigin } from './frameCoordinates.js';
import { modelTruthNozzleOrigin, modelTruthPlumeSocketName, modelTruthSocketWorld } from '../data/modelTruth.js';
import { isTumbling } from '../combat/tumbleStatus.js';
import { OPTIC_RAY_COUNT } from '../combat/opticField.js';
import { chooseActionSlotVictim } from '../presentation/telegraphPriority.js';
import { worldNowFor } from './worldFrame.js';
import { accessFlags } from './phaseBlinkLifecycle.js';
import { finite } from '../core/math.js';

const recipe=(verb,color,life=.65,extra={})=>Object.freeze({verb,life,
  primitive:actionPrimitiveForVerb(verb),continuous:verb==='repair'||verb==='transfer',...extra,
  color:new THREE.Color(color)});
const additional={};
for(const [name,value] of Object.entries(ADDITIONAL_ACTION_VFX_RECIPES)){
  const variants={};
  for(const [kind,variant] of Object.entries(value.variants||{}))
    variants[kind]=recipe(variant.verb??value.verb,variant.color??value.color,variant.life??value.life,{...value,...variant,variants:undefined});
  additional[name]=recipe(value.verb,value.color,value.life,{...value,variants});
}
export const ACTION_VFX_RECIPES=Object.freeze({
  'well:capture':recipe('capture',0x87caff,.75),
  'well:fling':recipe('fling',0xb6e8ff,.6),
  'well:grind':recipe('grind',0xffbe74,.5),
  'fields:hitchLatched':recipe('latch',0x65eadb,.55),
  'fields:hitchCut':recipe('cut',0x9ad0c4,.55),
  'fields:specialistDisrupt':recipe('disrupt',0xbe9eff,.75),
  'chain:primed':recipe('prime',0xffb358,.8),
  'chain:primeEnded':recipe('cool',0x759cbb,.5),
  'beam:repaired':recipe('repair',0x84ffd2,.45),
  'salvageWatch:repairWork':recipe('repair',0x84ffd2,.45,{surfaceWork:true}),
  'beam:transferred':recipe('transfer',0x9bdfff,.45),
  'bombs:commanded':recipe('command',0xffca86,.55),
  'ship:boostPreKick':recipe('ignition',0xa9eaff,.24),
  'salvage:reactorVented':recipe('vent',0xffb271,1.15),
  'cargo:caughtByNet':recipe('catch',0x85e7cf,.65,{surfaceCapture:true}),
  // The magnet catch is the net catch's sibling verb — the same teal capture beat, riding the
  // pod from its first pull (lootShards emits once per pod per sector window) so a furball
  // catch reads on the glass instead of only in the speaker. The payload carries the pod's
  // position at first pull; if the pod is consumed mid-beat the flash holds the catch point.
  'loot:magnetCaptured':recipe('catch',0x85e7cf,.6,{surfaceCapture:true}),
  // BombDetonationVfx owns all eight payloads, including their actual received contacts.
  // A second shared shove would falsely make EMP, goo and anchor look like concussion.
  // hull:fractured is a brittle split, not a boom: a 'cool' deposition patch in pale fracture
  // blue on the victim hull, mirroring mining.rich_core.fizzle. Emitted by
  // src/systems/hullFracture.js as { victimId, seamId, hullClass, closingSpeed, pieceIds,
  // pieceCount }; _onActionVfx resolves victimId to the hull, so the receipt forwards as-is.
  'hull:fractured':recipe('cool',0x9fc4d4,.8,{surfaceWork:true}),
  // dock/undock/jump travel presentation is owned elsewhere and is NOT duplicated here:
  // dock clunks ride the verb-cue route (sfx_dock_clunk / sfx_undock_release) plus the docking
  // cradle holo; jump start/arrive ride the semantic journey cues (travel.jump.committed,
  // travel.transition.continuity, travel.arrival). No actionVfx row is authored for them, and
  // none is needed — the absence is deliberate, not a gap.
  // player:respawn is a UI-layer beat (respawn chime + spawn placement), not a surface receipt.
  // mining:ventReady is visual-only: the vent-ready lamp rides presentation.mining.vent_ready
  // (worldCueRecipes 'mining.vent.ready', cool deposition); no actionVfx row is authored.
  // The pilot's own brake still has no bus event: its bite is a direct audio one-shot in
  // audioSystem._updateBrakeHiss plus the existing thrust/RCS motion read. The ROUTE follower's
  // brake does publish — nav:routeBrake lives in actionEventRecipes, not here.
  'weapons:mineArmed':recipe('arm',0x80d4ff,.75),
  'weapons:mineDetonated':recipe('shove',0xa1dcff,.6),
  ...additional,
});
export const ACTION_VFX_EVENTS=Object.freeze(Object.keys(ACTION_VFX_RECIPES));
// attackRun / alphaStrike are the legacy attack tactic's aim line. The tactic deletes
// _attackTelegraph when it aborts (target gone, retreat, state change). Recipe life would
// keep that line after the intent is gone. A live-path startup tell has no such record:
// death, or a tumble that started with the tell, is the abort, or the picture stays up
// for as long as four seconds on a hull that can no longer fire it.
const TACTIC_AIM_TELL=new Set(['attackRun','alphaStrike']);
function salt(id) {let h=2166136261;const s=String(id);for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0)/4294967296;}
function entity(state,id){return id==null?null:state.entities?.get?.(id);}
function tellOwnerDown(state,owner,slot){
  const at=owner.data&&owner.data.tumbledAt;
  if(Number.isFinite(at)&&at>=slot.born)return true;
  return isTumbling(state,owner);
}
function attackTellReleased(state,slot){
  if(slot.event!=='ai:telegraph')return false;
  const owner=entity(state,slot.sourceId??slot.id);
  if(!owner||owner!==slot.source||owner.alive===false||tellOwnerDown(state,owner,slot))return true;
  if(!TACTIC_AIM_TELL.has(slot.kind))return false;
  const pending=owner&&owner.alive!==false&&owner.data&&owner.data.ai&&owner.data.ai._attackTelegraph;
  return !pending||pending.kind!==slot.kind;
}
function valid(p){return p&&Number.isFinite(p.x)&&Number.isFinite(p.z);}
function field(state,id){const list=state.fields?.active;if(list)for(const f of list)if(f.id===id)return f;return null;}
// CW-TELLS (INV-21 item 3): the phases a committed lane may live through when its doctrine
// publishes no frozen fire solution (the corridor-less attackLine lanes).
const RUN_LANE_PHASES=new Set(['engine_flare','strike','commit']);
// CW-TELLS (INV-21 item 3): a pack must never paint a wall of wedges (design/overhaul/
// 03_COMBAT.md §1 density contract — what happens at ×50). Corridor-less approach lanes are
// capped to the nearest N to the player; a frozen fire corridor (aimCommit) always stays —
// it is the volley's promise, and there are at most a handful of those on screen.
const MAX_COMMITTED_LANE_WEDGES=4;
// These two receipts are published exclusively by the player-owned mining/repair tool.
// No other action may silently borrow the player's identity or position.
const PLAYER_TOOL_EVENTS=new Set(['beam:repaired','beam:transferred']);

// This scene-owned receipt can cross a batched worker reply after an actor was recycled.
// Never borrow the player or a new occupant; old pulses expire from authoritative sim time.
function validWatchRepair(p, state) {
  if (state.mode !== 'flight' || !p || typeof p.encounterId !== 'string' || !p.encounterId
    || typeof p.sectorId !== 'string' || p.sectorId !== state.world?.currentSectorId
    // one-clock: a receipt-freshness gate, judged on the mirror clock the receipt was stamped by
    || !Number.isFinite(p.simTime) || !Number.isFinite(state.simTime) // one-clock: receipt freshness gate
    || state.simTime < p.simTime || state.simTime - p.simTime >= 0.45 // one-clock: receipt freshness gate
    || !Number.isSafeInteger(p.sourceId) || !Number.isSafeInteger(p.targetId)
    || p.sourceId === p.targetId
    || !Number.isSafeInteger(p.sourceGeneration) || !Number.isSafeInteger(p.targetGeneration)) return false;
  const source = entity(state, p.sourceId), target = entity(state, p.targetId);
  return !!source && !!target && source.alive !== false && target.alive !== false
    && source.type === 'ship' && target.type === 'ship' && valid(source.pos) && valid(target.pos)
    && source.occupantGeneration === p.sourceGeneration
    && target.occupantGeneration === p.targetGeneration;
}

function localOffset(pos,body,out,prefix){
  const a=finite(body.rot),c=Math.cos(a),s=Math.sin(a),dx=pos.x-body.pos.x,dz=pos.z-body.pos.z;
  out[prefix+'x']=c*dx+s*dz;out[prefix+'z']=-s*dx+c*dz;
}

function actionPose(body,state,alpha,out){
  // A single drawn sample for translation, height and heading. Never
  // bridge a missing row with scratch left by a different attachment.
  out.y=finite(body.pos.y);out.rot=finite(body.rot);
  const pose=state.render?.frameRecord?.presented?.(body.id,out);
  if(pose)return pose;
  out.misses=3;
  return readPresentedLinePose(body,alpha,state,out);
}

export class ActionVfx {
  constructor(scene,toLocal=null){
    this.batch=createActionSurfaceBatch(scene,{capacity:256,name:'SF_ActionAnswers'});
    this.mesh=this.batch.mesh;this.toLocal=toLocal;
    this.particles=new ForceParticleFlow(this.mesh,{capacity:192});
    this.particleOptions={reducedMotion:false,reducedFlash:false,deferUpload:true};
    this.composer=new ActionPrimitiveComposer(this.batch,this.particles,toLocal);
    this.contacts=new ContactEffects(this.mesh,toLocal);
    this.anchor={x:0,y:0,z:0,rot:0,misses:3};this.origin={x:0,z:0};this.socketWorld=new THREE.Vector3();
    this.bodyBounds=new ReceiptBounds();this.bodyCenter=new THREE.Vector3();
    this.time=0;this.serial=0;this.live=0;this.disposed=false;
    // CW-TELLS: reused lane-admission scratch — filled only when the wedge count is over the cap.
    this._laneScratch=[];
    this._laneAdmitted=new Set();
    this.slots=Array.from({length:32},()=>({alive:false,event:null,kind:null,id:null,sourceId:null,attached:false,born:0,last:0,
      x:0,y:0,z:0,sx:0,sy:0,sz:0,radius:1,angle:0,angleOffset:0,seed:0,recipe:null,particlePulse:-1,
      tx:0,ty:0,tz:0,ox:0,oy:0,oz:0,target:null,source:null,targetGeneration:null,sourceGeneration:null,
      socket:null,sourceSocket:null,hasSource:false,splitRays:0,
      provenance:'none',sourceProvenance:'none',cmEffect:null,cmUntil:0,cmClosingAt:-1,committedLane:null}));
  }
  emit(name,p={},state={}){
    if(this.disposed)return false;
    if(name==='ai:doctrinePhase')return this._committedLanePhase(p,state);
    if(name==='salvageWatch:repairWork'&&!validWatchRepair(p,state))return false;
    const committedLane=committedAttackLaneReceipt(name,p,state);
    p=resolveAdditionalActionVfxReceipt(name,p,state);if(!p)return false;
    const entry=ACTION_VFX_RECIPES[name];if(!entry)return false;
    const selectedRecipe=entry.variants?.[p.kind]??entry;
    const recipe=name==='ai:telegraph'?{...selectedRecipe,life:Math.max(.25,Math.min(4,finite(p.durationTicks,90)/60+.1))}
      :p.tint!=null?{...selectedRecipe,color:new THREE.Color(p.tint)}:selectedRecipe;
    const id=p.targetId??p.victimId??p.entityId??p.shipId??p.podId??p.asteroidId??p.mineId??p.wreckId??p.ownerId??p.sourceId??p.aId;
    const targetCandidate=entity(state,id);
    const target=p.targetId===id&&p.targetGeneration!=null
      &&targetCandidate?.occupantGeneration!==p.targetGeneration?null:targetCandidate;
    const sourceId=p.sourceId??p.ownerId??p.actorId??p.byId??p.minerId??p.netId
      ??(PLAYER_TOOL_EVENTS.has(name)?state.playerId:null);
    const sourceCandidate=entity(state,sourceId);
    const source=p.sourceId===sourceId&&p.sourceGeneration!=null
      &&sourceCandidate?.occupantGeneration!==p.sourceGeneration?null:sourceCandidate;
    const well=field(state,p.wellId??p.fieldId);
    const contact=valid(p.contactPoint)?p.contactPoint:valid(p.pos)?p.pos:valid(p.position)?p.position:null;
    // A diamond emits from its own centre along the world's optic headings.
    // The incoming contact is on the near face, one whole radius away.
    const split=name==='optic:contact'&&p.kind==='prism'&&Number.isInteger(p.rays)&&p.rays>0;
    let pos=split&&valid(target?.pos)?target.pos:(contact??target?.pos??well?.center??source?.pos);
    if(!valid(pos))return false;
    const now=finite(worldNowFor(state));
    let slot=null;
    for(const s of this.slots)if(s.event===name&&s.kind===(p.kind??null)&&s.id===id&&s.alive){slot=s;break;}
    if(slot&&now-slot.last<.14)return false;
    if(!slot)for(const s of this.slots)if(!s.alive){slot=s;break;}
    if(!slot){
      // Pool full. Only a telegraph may displace anything, and only a lower-ranked answer (never a
      // telegraph at or above its own consequence/time-to-contact): a tell already being read must
      // not be deleted because a receipt asked for the last slot (presentation/telegraphPriority.js).
      const victim=chooseActionSlotVictim(this.slots,{event:name,kind:p.kind??null},now);
      if(victim<0)return false;
      slot=this.slots[victim];slot.alive=false;this.live=Math.max(0,this.live-1);
    }
    const sustained=slot.alive&&recipe.continuous;
    if(!slot.alive)this.live++;
    slot.alive=true;slot.event=name;slot.kind=p.kind??null;slot.id=id;slot.sourceId=sourceId;slot.recipe=recipe;
    slot.frontLaunched=false;
    slot.splitRays=split?Math.min(OPTIC_RAY_COUNT,p.rays):0;
    slot.cmEffect=name==='countermeasure:deployed'&&p.durationS>0?p.countermeasureEffect:null;
    slot.cmUntil=slot.cmEffect?now+Math.min(30,p.durationS):0;
    slot.cmClosingAt=-1;
    slot.target=target;slot.source=source;slot.socket=slot.sourceSocket=null;
    slot.targetGeneration=target?.occupantGeneration??null;
    slot.sourceGeneration=source?.occupantGeneration??null;
    slot.attached=!!target&&(!contact||p.attachToTarget===true)&&recipe.verb!=='grind';
    if(!sustained){slot.born=now;slot.particlePulse=-1;slot.seed=salt(String(id)+':'+name+':'+(p.kind??'')+':'+(++this.serial)+':'+Math.round(now*1000));}
    slot.watchReceipt=name==='salvageWatch:repairWork'?{...p}:null;
    slot.committedLane=committedLane;
    slot.last=name==='salvageWatch:repairWork'?p.simTime:now;slot.radius=Math.max(2.5,Math.min(24,finite(target?.radius,finite(p.radius,5))));
    if(recipe.verb==='arm')slot.radius=Math.max(6,slot.radius*1.5);
    if(recipe.verb==='shove')slot.radius=Math.max(8,Math.min(24,finite(p.blastRadius,100)*.14));
    const heading=valid(p.direction)?p.direction:valid(p.dir)?p.dir:valid(p.normal)?p.normal:null;
    let targetY=finite(target?.pos?.y);
    this.anchor.y=targetY;
    slot.angle=heading?Math.atan2(heading.z,heading.x):Math.hypot(finite(target?.vel?.x),finite(target?.vel?.z))>1
      ?Math.atan2(target.vel.z,target.vel.x):finite(target?.rot,finite(source?.rot));
    slot.provenance=contact?'receipt':target?'body':'field';
    // A real source socket is kept as an object, so rotation and authored offsets follow the
    // drawn port. Census data supplies the fitted port only when its scene object is absent.
    if(target&&recipe.verb==='ignition'){
      const socketName=p.socketName??modelTruthPlumeSocketName(target);
      slot.socket=socketName?target.view?.root?.getObjectByName?.(socketName):null;
      const nozzle=!contact?modelTruthNozzleOrigin(target):null;
      // Census helpers return world XZ and a hull-local socket height.
      if(nozzle){nozzle.y=targetY+finite(nozzle.y);pos=nozzle;slot.provenance='measured-nozzle';}
      else if(!contact){
        this.anchor.x=target.pos.x-Math.cos(finite(target.rot))*slot.radius*.85;
        this.anchor.z=target.pos.z-Math.sin(finite(target.rot))*slot.radius*.85;pos=this.anchor;slot.provenance='aft-body-port';
      }
      slot.angle=heading?slot.angle:finite(target.rot)+Math.PI;
    }
    // Missing contact coordinates resolve to the body-facing surface, not a hull-wide flash.
    // Receipted contacts are never changed. Source-less actions retain one small local patch.
    if(!contact&&target&&(['repair','grind','harvest','cool','vent'].includes(recipe.verb)
        ||(name==='beam:transferred'&&valid(source?.pos)&&source!==target))){
      let a=heading?slot.angle:valid(source?.pos)&&source!==target?Math.atan2(source.pos.z-target.pos.z,source.pos.x-target.pos.x):finite(target.rot)+Math.PI*.5;
      // A wreck vents from inside the hull. Its collision radius includes
      // the bow and stern and can put a broadside port out in empty space.
      const reach=slot.radius*(name==='salvage:reactorVented'?.32:.82);
      this.anchor.x=target.pos.x+Math.cos(a)*reach;
      this.anchor.z=target.pos.z+Math.sin(a)*reach;pos=this.anchor;
      slot.angle=a;slot.provenance='body-surface';
    }
    if((recipe.surfaceCapture||recipe.surfaceWork)&&target){
      let a=recipe.surfaceWork&&valid(source?.pos)&&source!==target
        ?Math.atan2(source.pos.z-target.pos.z,source.pos.x-target.pos.x)
        :heading?slot.angle:valid(source?.pos)&&source!==target
        ?Math.atan2(source.pos.z-target.pos.z,source.pos.x-target.pos.x):finite(target.rot);
      if(!contact||p.bodySurface){
        const dx=Math.cos(a),dz=Math.sin(a),root=target.view?.root;
        if(root)this.bodyBounds.setFromObject(root,true);
        if(root&&!this.bodyBounds.isEmpty()){
          // Bounds are measured from the drawn receiver once per receipt. Retain the resulting
          // body-local face contact so later movement/rotation requires no mesh traversal.
          const box=this.bodyBounds,center=box.getCenter(this.bodyCenter);
          // The measured face belongs to the drawn root, which can be
          // between simulation ticks. Subtract its own world elevation.
          targetY=root.matrixWorld.elements[13];
          const tx=Math.abs(dx)>1e-6?(box.max.x-box.min.x)*.5/Math.abs(dx):Infinity;
          const tz=Math.abs(dz)>1e-6?(box.max.z-box.min.z)*.5/Math.abs(dz):Infinity;
          const travel=Math.min(tx,tz);readFrameOrigin(state,this.origin);
          this.anchor.x=center.x+dx*travel+this.origin.x;
          this.anchor.z=center.z+dz*travel+this.origin.z;
          // A net catches the exposed upper edge; a mid-height side seat is
          // occluded by the pod's roof at the normal flight camera.
          this.anchor.y=name==='cargo:caughtByNet'?box.max.y+.12:
            box.min.y+(box.max.y-box.min.y)*.60;
          if(name==='player:scannedByPatrol'){
            this.anchor.x=center.x+this.origin.x;this.anchor.z=center.z+this.origin.z;
            this.anchor.y=box.max.y+.16;
          }
          a=tx<=tz?(dx<0?Math.PI:0):(dz<0?-Math.PI/2:Math.PI/2);
          slot.provenance='model-bounds-surface';
        }else{
          this.anchor.x=target.pos.x+dx*slot.radius;this.anchor.z=target.pos.z+dz*slot.radius;
          slot.provenance='body-surface';
        }
        pos=this.anchor;
      }
      slot.angle=a;
      if(recipe.surfaceWork)slot.attached=target.alive!==false;
    }
    slot.x=pos.x;slot.y=finite(pos.y,slot.attached?targetY:0);slot.z=pos.z;
    slot.tx=slot.ty=slot.tz=slot.ox=slot.oy=slot.oz=0;
    if(slot.attached){
      localOffset(pos,target,slot,'t');
      // A delayed ECM receipt describes launch height, not a local port.
      if(name!=='countermeasure:deployed')slot.ty=slot.y-targetY;
    }
    slot.angleOffset=slot.angle-finite(target?.rot);
    const sourcePoint=valid(p.sourcePos)?p.sourcePos:valid(p.socketPos)?p.socketPos:null;
    const sourceName=p.sourceSocketName;
    slot.sourceSocket=source&&sourceName?source.view?.root?.getObjectByName?.(sourceName):null;
    const measured=source&&sourceName&&!sourcePoint?modelTruthSocketWorld(source,sourceName):null;
    let start=sourcePoint??measured??well?.center??source?.pos;
    slot.hasSource=!!valid(start);
    slot.sourceProvenance=sourcePoint?'receipt':measured||slot.sourceSocket?'socket':well?'field':source?'body':'none';
    if(!start)start=pos;
    const sourceY=finite(source?.pos?.y);
    slot.sx=start.x;slot.sz=start.z;
    slot.sy=measured?sourceY+finite(measured.y):finite(start.y,slot.sourceProvenance==='field'?0:sourceY);
    if(source&&valid(source.pos)){
      slot.oy=slot.sy-sourceY;
      // With no authored source port, meet the nearer hull surface rather than originate
      // inside its centre. This approximation is bounded and follows its actual body.
      if(!sourcePoint&&!measured&&!well&&source!==target
        &&(pos.x!==source.pos.x||pos.z!==source.pos.z||slot.y===sourceY)){
        const a=Math.atan2(pos.z-source.pos.z,pos.x-source.pos.x),r=finite(source.radius,0)*.82;
        slot.sx+=Math.cos(a)*r;slot.sz+=Math.sin(a)*r;
      }
      this.anchor.x=slot.sx;this.anchor.z=slot.sz;localOffset(this.anchor,source,slot,'o');
    }
    return true;
  }
  _committedLanePhase(p,state){
    if(!Number.isInteger(p.tick))return false;
    let handled=false;
    for(const s of this.slots){
      const lane=s.alive&&s.committedLane;
      if(!lane||s.sourceId!==p.entityId||p.tick<lane.startTick)continue;
      if(lane.aimCommit===null){
        // CW-TELLS: a corridor-less lane (a non-corridor doctrine's live approach line, from
        // committedAttackLaneReceipt's attackLine path) has no frozen fire solution to compare,
        // so the phase receipt can only keep or kill it: the run's own attack beats keep the
        // lane for its cue window, any other phase (abort, egress, cancelled) cancels it.
        if(!RUN_LANE_PHASES.has(p.phase))s.committedLane=null;
        handled=true;
        continue;
      }
      if(!Number.isSafeInteger(p?.sourceGeneration)||lane.sourceGeneration!==p.sourceGeneration)continue;
      handled=true;
      const aim=p.aimCommit;
      const same=(p.phase==='engine_flare'||p.phase==='strike'||p.phase==='commit')
        && p.targetId===lane.targetId&&p.targetGeneration===lane.targetGeneration
        && aim&&aim.untilTick===lane.untilTick&&aim.bearing===lane.bearing&&aim.capRad===lane.capRad;
      if(!same)s.committedLane=null;
    }
    return handled;
  }
  _follow(s,state){
    const alpha=presentedAlpha(state);
    const target=entity(state,s.id);
    if(s.attached&&target===s.target&&(target?.occupantGeneration??null)===s.targetGeneration
      &&target?.alive!==false&&valid(target?.pos)){
      const pose=actionPose(target,state,alpha,this.anchor);
      const rot=finite(pose.rot,finite(target.rot)),c=Math.cos(rot),a=Math.sin(rot);
      s.x=pose.x+c*s.tx-a*s.tz;s.z=pose.z+a*s.tx+c*s.tz;
      s.y=finite(pose.y,finite(target.pos.y))+s.ty;
      s.angle=rot+s.angleOffset;
      s.radius=Math.max(2.5,Math.min(24,finite(target.radius,s.radius)))*(s.recipe.verb==='arm'?1.5:1);
      if(s.socket?.parent){
        s.socket.getWorldPosition(this.socketWorld);
        s.x=this.socketWorld.x+this.origin.x;s.z=this.socketWorld.z+this.origin.z;s.y=this.socketWorld.y;
      }
    }
    // A thrown buoy's live bait point moves independently of its deploying hull.
    if(s.cmEffect&&s.kind==='decoy'){
      s.x=finite(s.cmEffect.originX,s.x);s.z=finite(s.cmEffect.originZ,s.z);
    }
    const source=entity(state,s.sourceId);
    if(source===s.source&&(source?.occupantGeneration??null)===s.sourceGeneration
      &&source?.alive!==false&&valid(source?.pos)&&s.sourceProvenance!=='field'){
      const pose=actionPose(source,state,alpha,this.anchor);
      const rot=finite(pose.rot,finite(source.rot)),c=Math.cos(rot),a=Math.sin(rot);
      s.sx=pose.x+c*s.ox-a*s.oz;s.sz=pose.z+a*s.ox+c*s.oz;
      s.sy=finite(pose.y,finite(source.pos.y))+s.oy;
      if(s.sourceSocket?.parent){
        s.sourceSocket.getWorldPosition(this.socketWorld);
        s.sx=this.socketWorld.x+this.origin.x;s.sz=this.socketWorld.z+this.origin.z;s.sy=this.socketWorld.y;
      }
    }
  }
  _countermeasureState(s,now,reduced,flash){
    // Deployment keeps the authored brief burst. These steady mechanisms then describe the
    // active diversion point/transmitter; nothing stretches that burst across the field lifetime.
    const age=Math.max(0,now-s.born),closing=s.cmClosingAt<0?0:Math.min(1,(now-s.cmClosingAt)/.24);
    const alpha=Math.min(1,age/.18)*(1-closing)*(flash?.6:1);
    const motion=reduced?0:age,phase=s.seed*Math.PI*2,baseY=s.y;
    const c=this.composer;c.slot=s;
    if(s.kind==='chaff'){
      // Released metal strips drift apart and tumble slowly around the real bait point.
      for(let i=0;i<7;i++){
        const a=phase+i*2.399963,spread=(8+i%3*3)*(reduced?1:1-Math.exp(-age*4));
        const tumble=reduced?0:Math.sin(motion*.8+i)*.55;
        s.y=baseY+1.3+(i%3)*.75;
        c.piece(6,s.x+Math.cos(a)*spread,s.z+Math.sin(a)*spread,a+tumble,
          -1.6-i%2,1.6+i%2,.22,.13,0,0,0,phase+i,alpha*.64,1,-.1,.12);
      }
    }else if(s.kind==='ecm'){
      // Interrupted induction bands stay a fixed size around the moving transmitter.
      // Gentle azimuthal travel reads as jamming; reduced motion holds the same readable bands.
      const radius=Math.max(10,s.radius*1.35);
      for(let i=0;i<4;i++){
        const a=s.angle+phase+i*Math.PI/2+motion*.16;
        c.piece(4,s.x,s.z,a,-.44,.44,.38,.65,0,0,radius+(i%2)*5,
          phase+i,alpha*.58,1,-.1,.22);
      }
    }else{
      // A compact three-prong broadcast lure plus unequal carrier arcs marks the placed buoy.
      for(let i=0;i<3;i++)c.piece(6,s.x,s.z,phase+i*Math.PI*2/3,
        1,7,.5,.8,.6,0,0,phase+i,alpha*.72,1,-.1,.24);
      for(let i=0;i<2;i++)c.piece(4,s.x,s.z,phase+i*Math.PI+motion*.2,
        -.62,.62,.32,.75,0,0,10+i*5,phase+i,alpha*.5,1,-.1,.2);
    }
    s.y=baseY;
  }
  /**
   * CW-TELLS: pick which committed lanes draw this frame. Returns null when every lane fits
   * (the common case — no allocation, no sort), otherwise the set of corridor-less lanes that
   * may draw: the player-nearest `budget` wedges, where frozen fire corridors (aimCommit) are
   * always admitted first and never displaced by pack traffic.
   */
  _admitCommittedLanes(state){
    const scratch=this._laneScratch;scratch.length=0;
    let corridors=0;
    for(const s of this.slots){
      if(!s.alive||!s.committedLane)continue;
      if(s.committedLane.aimCommit!==null){corridors++;continue;}
      scratch.push(s);
    }
    const budget=Math.max(0,MAX_COMMITTED_LANE_WEDGES-Math.min(corridors,MAX_COMMITTED_LANE_WEDGES));
    if(scratch.length<=budget){scratch.length=0;return null;}
    const me=entity(state,state&&state.playerId);
    const px=me&&me.pos?finite(me.pos.x):0,pz=me&&me.pos?finite(me.pos.z):0;
    scratch.sort((a,b)=>{
      const da=(a.sx-px)*(a.sx-px)+(a.sz-pz)*(a.sz-pz);
      const db=(b.sx-px)*(b.sx-px)+(b.sz-pz)*(b.sz-pz);
      return da-db;
    });
    const admitted=this._laneAdmitted;admitted.clear();
    for(let i=0;i<budget&&i<scratch.length;i++)admitted.add(scratch[i]);
    scratch.length=0;
    return admitted;
  }
  update(state={}){
    if(this.disposed)return 0;
    const now=finite(worldNowFor(state),this.time),elapsed=Math.max(0,now-this.time);
    if(now<this.time)this.clear();this.time=now;
    if(!this.live&&!this.particles.live)return 0;
    const {motionReduce:reduced,flashReduce:flash}=accessFlags(state);
    this.particleOptions.reducedMotion=reduced;this.particleOptions.reducedFlash=flash;
    if(reduced)this.particles.clear();else if(elapsed>0)this.particles.update(elapsed,this.particleOptions);
    readFrameOrigin(state,this.origin);this.batch.begin(now,reduced,flash);
    this.contacts.begin(this.live);this.live=0;
    const laneAdmitted=this._admitCommittedLanes(state);
    for(const s of this.slots){
      if(!s.alive)continue;
      if(s.event==='salvageWatch:repairWork'&&(!validWatchRepair(s.watchReceipt,state)
        ||entity(state,s.id)!==s.target||entity(state,s.sourceId)!==s.source)){s.alive=false;continue;}
      const since=now-(s.recipe.continuous?s.last:s.born);
      if(s.cmEffect){
        const source=entity(state,s.sourceId),cm=source?.data?.cm;
        const ended=now>=s.cmUntil||source!==s.source||source?.alive===false
          ||cm?.effect!==s.cmEffect||cm?.effectT===0;
        if(ended&&s.cmClosingAt<0)s.cmClosingAt=Math.min(now,s.cmUntil);
        if(s.cmClosingAt>=0&&now-s.cmClosingAt>=.24){s.alive=false;continue;}
        this.live++;this._follow(s,state);
        if(since<s.recipe.life&&s.cmClosingAt<0)this.composer.render(s,now,reduced,flash);
        this._countermeasureState(s,now,reduced,flash);
      }else{
        const lane=s.committedLane;
        if(lane&&(entity(state,s.sourceId)!==s.source||s.source?.occupantGeneration!==lane.sourceGeneration
          ||entity(state,lane.targetId)!==lane.target||lane.target?.alive===false
          ||(lane.target?.occupantGeneration ?? null)!==lane.targetGeneration
          ||(Number.isInteger(state.tick)&&state.tick>lane.untilTick)))s.committedLane=null;
        if(attackTellReleased(state,s)||(!s.committedLane&&since>=s.recipe.life)){s.alive=false;continue;}
        this.live++;this._follow(s,state);
        if(since<s.recipe.life&&!this.contacts.render(s,now,since,reduced,flash)){
          this.composer.render(s,now,reduced,flash);
        }
        if(s.committedLane&&(laneAdmitted===null||s.committedLane.aimCommit!==null||laneAdmitted.has(s))){
          presentedAnchorXZ(s.source,presentedAlpha(state),this.anchor,-1,state);
          this.composer.renderCommittedLane(s,this.anchor,flash);
        }
      }
    }
    this.contacts.end();
    this.composer.endFrame(this.contacts.count>0);return this.live;
  }
  inspect(){return {schema:'spaceface.action-primitives.v1',time:this.time,active:this.live,
    surfaces:this.batch.count,particles:this.particles.live,contactInstances:this.contacts.count,capacity:this.slots.length,
    instances:this.slots.filter(s=>s.alive).map(s=>({event:s.event,kind:s.kind,id:s.id,sourceId:s.sourceId,
      primitive:s.recipe.primitive,provenance:s.provenance,sourceProvenance:s.sourceProvenance,
      born:s.born,last:s.last,x:s.x,y:s.y,z:s.z,sx:s.sx,sy:s.sy,sz:s.sz,angle:s.angle}))};}
  reproject(dx,dz){this.batch.reproject(dx,dz);this.contacts.reproject(dx,dz);this.particles.reproject(dx,dz);}
  clear(){for(const s of this.slots)s.alive=false;this.live=0;this.particles.clear();this.batch.begin(this.time);this.batch.end();this.contacts.begin(0);this.contacts.end();}
  dispose(){if(this.disposed)return;this.contacts.dispose();this.particles.dispose();this.batch.dispose();this.disposed=true;this.live=0;}
}
