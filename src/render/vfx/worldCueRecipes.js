import { jumpDirection } from '../sectorVisualTransition.js';
import { finiteXZ } from '../../core/math.js';

// Composed semantic world cues. This table is the only owner of a mining or travel picture.
// A drill tile coordinate or destination sector id is never a world-space contact.
const recipe=(verb,primitive,color,life)=>Object.freeze({verb,primitive,color,life,continuous:false});
const travelVariants=Object.freeze({
  'travel.cruise.charging':recipe('travel-charge','capture',0x84d8ec,.88),
  'travel.cruise.engaged':recipe('travel-release','compression',0xa4ebff,.90),
  'travel.cruise.cancelled':recipe('travel-cool','deposition',0x84a7bd,.68),
  'travel.cruise.interrupted':recipe('travel-fail','pressure',0xf3a074,.92),
  'travel.jump.aligning':recipe('travel-charge','capture',0x8ab4ff,1.1),
  'travel.jump.commit_window':recipe('travel-lock','capture',0xc1e7ff,.66),
  'travel.jump.committed':recipe('travel-release','compression',0x8bd8ff,1.05),
  'travel.jump.failed':recipe('travel-fail','pressure',0xf2a276,.92),
  'travel.interdiction.triggered':recipe('travel-block','pressure',0xeb9277,1.1),
  // The way on: streaks running out ahead of the hull.
  'travel.corridor.continuity':recipe('travel-guide','connection',0x39d0ff,.71),
  'travel.arrival.oriented':recipe('travel-guide','connection',0x39d0ff,.68),
  // The place: the drive seats settle in the sector's own colour.
  'travel.arrival.sector_identity':recipe('travel-cool','deposition',0x39d0ff,.90),
  'travel.aftermath.clear':recipe('travel-cool','deposition',0xd7e6ff,.82),
});
// Not drawn here, because something else already draws that moment:
//   travel.gate.approach          the gate's own aperture answers the same gate:range
//   travel.transition.continuity  sweeps the hull (updateTransitSweep) under travel.jump.committed
//   travel.recovery.resumed       always arrives with a cruise charge or a jump alignment
//   travel.discovery.mapped       the map, toast and postcard
//   travel.aftermath.contested    travel.interdiction.triggered, just before it
const SECTOR_TINTS=Object.freeze({palette_belt:0xffb35c,palette_fringe:0xff5c5c,palette_anomaly:0x8d66ff});
const sectorTint=tags=>{
  if(Array.isArray(tags))for(const tag of tags)if(Object.hasOwn(SECTOR_TINTS,tag))return SECTOR_TINTS[tag];
  return null;
};
export const isComposedTravelCue=id=>Object.hasOwn(travelVariants,id);
const miningVariants=Object.freeze({
  // A short cut settles onto the rock's surface at beam admission. Survey is a
  // spatial return, this is a local groove, and yield deposits material: three
  // causal constructions on the shared geometry owner, without sprite overlays.
  'mining.extraction.locked':{...recipe('grind','deposition',0xe7b779,.36),surfaceWork:true},
  'mining.fracture.anticipation':{...recipe('grind','deposition',0xe7b779,.8),surfaceWork:true},
  'mining.fracture.released':{...recipe('harvest','deposition',0xd5c8a6,.95),surfaceWork:true},
  'mining.rich_core.exposed':{...recipe('repair','deposition',0xbda3ff,1.05),surfaceWork:true},
  'mining.rich_core.charge':{...recipe('catch','capture',0xc2d9ff,.90),surfaceWork:true,surfaceCapture:true},
  'mining.rich_core.completed':{...recipe('harvest','deposition',0xffdf96,.85),surfaceWork:true},
  'mining.rich_core.fizzle':{...recipe('cool','deposition',0x8cacca,.6),surfaceWork:true},
  'mining.chunk.tether_required':{...recipe('catch','capture',0xe6ba7c,.95),surfaceWork:true,surfaceCapture:true},
  'mining.yield.collected':{...recipe('harvest','deposition',0xd4dcad,.78),surfaceWork:true},
});
// FB-142 — the planet verbs have a shape. The collector mouth opening (skim intake), the
// settled yield depositing into the hold, a refused deposit priming on the closed hold (the
// mining.cargo.full register — a capacity warning, never a success), the plunge ring advancing
// a stage, and the recovery burn shoving back out of the well. planetRuntime emits one cue
// beside each planet:* event; the receipt anchors on the working ship, not the planet centre.
const planetVariants=Object.freeze({
  'planet.skim.intake':recipe('catch','capture',0x9fd8e8,.7),
  'planet.harvest.deposit':recipe('harvest','deposition',0xc9e6a0,.78),
  'planet.harvest.denied':recipe('prime','capture',0xd9a970,.68),
  'planet.plunge.stage':recipe('ignition','compression',0xff8a5c,.8),
  'planet.recovery.burn':recipe('ignition','compression',0xffb070,.7),
});
export const isComposedPlanetCue=id=>Object.hasOwn(planetVariants,id);
const variants=Object.freeze({
  ...travelVariants,...miningVariants,...planetVariants,
  'mining.survey.pulse':recipe('survey','pressure',0x78bdcc,1.05),
  'mining.survey.resolved':recipe('cool','deposition',0x96c2c6,.62),
  'mining.survey.classified':recipe('command','induction',0x94dcd1,.82),
  'mining.survey.tracked':recipe('catch','capture',0x82c5dc,.68),
  'mining.survey.investigated':recipe('cool','deposition',0xbbd3bb,.90),
  // FB-131 — the scanner speaks: a ghost that slips past range leaves a fading mark at its
  // last-known position, a counted bearing ticks at the player's own instrument, and a
  // revealed wreck/cache blooms where the reveal happened. No new layer, no anomaly position.
  'mining.survey.escaped':recipe('cool','deposition',0x9fb4c4,.85),
  'mining.survey.bearing':recipe('survey','induction',0x9fd4e8,.55),
  'mining.survey.revealed':recipe('command','capture',0xaedecf,.95),
  'mining.seam.reward':recipe('harvest','deposition',0xeac081,.88),
  'mining.drill.seismic_pulse':recipe('survey','pressure',0xb5b58f,.74),
  'mining.drill.contact':{...recipe('grind','deposition',0xcfaa78,.40),surfaceWork:true},
  'mining.drill.break':recipe('fling','pressure',0xdbbd89,.60),
  'mining.drill.yield':{...recipe('harvest','deposition',0xd6dca0,.78),surfaceWork:true},
  'mining.drill.gas_hazard':{...recipe('prime','capture',0xe49a66,.75),surfaceWork:true,surfaceCapture:true},
  // The closed receiver is a capacity warning, never a successful pickup/yield.
  'mining.cargo.full':recipe('prime','capture',0xd9a970,.68),
  // PIC-28: a hot dock leaves pods on the apron. Amber deposition at the berth so the
  // spill is seen where it happened, not only counted in the hold and the toast.
  'cargo.spill.berth':recipe('harvest','deposition',0xe0a45c,.9),
  // PIC-26: the scavenger's cut is a torch mark on the wreck at the contact, not a new marker.
  'wreck.scavenge.cut':{...recipe('grind','deposition',0xf0b060,.45),surfaceWork:true},
  // PIC-27: the cooking core and the ejected core are bodies you can follow, not a countdown.
  'salvage.cooker.tracked':recipe('prime','capture',0xff8844,.8),
  'salvage.core.tracked':recipe('prime','capture',0xff6a3c,.9),
  'mining.heat.overheated':recipe('prime','capture',0xf09259,.64),
  // Ready means cooled and available; it does not claim that the pilot vented.
  'mining.vent.ready':recipe('cool','deposition',0x86bbc3,.62),
});

// Root merges this single variant recipe at the existing presentation:cue subscription.
// resolveWorldCueReceipt is the mandatory whitelist before ActionVfx selects a variant.
export const WORLD_CUE_ACTION_RECIPE=Object.freeze({
  ...recipe('cool','deposition',0x96c2c6,.62),variants,
});

const SOURCE_CUES=new Set(['mining.survey.pulse','mining.survey.resolved',
  // FB-131: a bearing is an instrument tick at the player's hull — never an anchor on the
  // (still unrevealed) anomaly the bearing points toward.
  'mining.survey.bearing',
  'mining.heat.overheated','mining.vent.ready','mining.cargo.full']);
const HARDWARE_CUES=new Set(['mining.heat.overheated','mining.vent.ready','mining.cargo.full']);
const DETACHED_CUES=new Set(['mining.survey.pulse','mining.drill.seismic_pulse','mining.drill.break',
  // The escaped ghost is already gone; its mark is a memory at last-known position, not a track.
  'mining.survey.escaped']);
const TRACKED_BODY_CUES=new Set(['salvage.cooker.tracked','salvage.core.tracked']);
const body=(state,id)=>id==null?null:state.entities?.get?.(id);
const copy=p=>({x:p.x,y:Number.isFinite(p.y)?p.y:0,z:p.z});

function bodyByTrackKey(state,key){
  if(!key)return null;
  const index=state.entityIndex;
  const lists=[];
  if(index&&index.ready===true&&Array.isArray(index.pickups))lists.push(index.pickups);
  if(index&&index.ready===true&&Array.isArray(index.wrecks))lists.push(index.wrecks);
  if(!lists.length&&state.entities&&typeof state.entities.values==='function')lists.push(state.entities.values());
  for(let l=0;l<lists.length;l++){
    for(const entity of lists[l]){
      if(!entity||entity.alive===false)continue;
      if(entity.data&&entity.data.trackKey===key&&finiteXZ(entity.pos))return entity;
    }
  }
  return null;
}

function trackedBodyReceipt(payload,state){
  const named=body(state,payload.targetId);
  const liveNamed=named&&named.alive!==false&&finiteXZ(named.pos)?named:null;
  const tracked=liveNamed||bodyByTrackKey(state,payload.trackKey);
  const anchor=tracked?tracked.pos:finiteXZ(payload.position)?payload.position:null;
  if(!finiteXZ(anchor))return null;
  let direction=null;
  if(finiteXZ(payload.direction)&&Math.hypot(payload.direction.x,payload.direction.z)>1e-6){
    direction={x:payload.direction.x,z:payload.direction.z};
  }else if(finiteXZ(payload.velocity)&&Math.hypot(payload.velocity.x,payload.velocity.z)>1e-6){
    direction={x:payload.velocity.x,z:payload.velocity.z};
  }else if(Number.isFinite(tracked?.rot)){
    direction={x:Math.cos(tracked.rot),z:Math.sin(tracked.rot)};
  }
  return {kind:payload.id,targetId:tracked?tracked.id:(payload.targetId??null),
    sourceId:payload.sourceId??null,pos:copy(anchor),direction,trackedBody:true,
    attachToTarget:!!tracked};
}

/** Consume the normalized presentation envelope, never the drill UI's col/row.
 * Unknown/missing-position receivers fail closed rather than flash at the player.
 * A resolved scan is a local return at its transmitter: found counts do not invent
 * successful targets, and signal classification does not imply material collection. */
export function resolveWorldCueReceipt(payload,state={}){
  const kind=payload?.id;
  if(!Object.hasOwn(variants,kind))return null;
  if(TRACKED_BODY_CUES.has(kind))return trackedBodyReceipt(payload,state);
  const sourceId=payload.sourceId??null,source=body(state,sourceId);
  if(isComposedTravelCue(kind)){
    // Travel names the hull as source, except interdiction: that envelope names
    // the sector as source and the intercepted hull as receiver.
    const hullId=kind==='travel.interdiction.triggered'?payload.targetId:sourceId;
    const hull=body(state,hullId);
    if(!finiteXZ(hull?.pos)||hull.alive===false)return null;
    const angle=Number.isFinite(payload.payload?.heading)?payload.payload.heading:hull.rot||0;
    return {kind,targetId:hullId,sourceId:hullId,pos:copy(hull.pos),
      direction:(kind.startsWith('travel.jump.') && jumpDirection(state))
        || {x:Math.cos(angle),z:Math.sin(angle)},attachToTarget:true,tint:sectorTint(payload.tags)};
  }
  const targetId=SOURCE_CUES.has(kind)?sourceId:payload.targetId??null;
  const target=body(state,targetId),liveTarget=target?.alive!==false&&finiteXZ(target?.pos)?target:null;
  // Heat/capacity envelopes name the mined rock as context, so their normalized
  // position can be that rock. The affected hardware belongs to the named source miner.
  const anchor=HARDWARE_CUES.has(kind)?liveTarget?.pos:
    kind==='mining.survey.resolved'&&liveTarget?liveTarget.pos:
    finiteXZ(payload.position)?payload.position:liveTarget?.pos;
  if(!finiteXZ(anchor))return null;
  let direction=null;
  if(finiteXZ(payload.direction)&&Math.hypot(payload.direction.x,payload.direction.z)>1e-6){
    direction={x:payload.direction.x,z:payload.direction.z};
  }else if(finiteXZ(source?.pos)&&sourceId!==targetId){
    const x=anchor.x-source.pos.x,z=anchor.z-source.pos.z;
    if(Math.hypot(x,z)>1e-6)direction={x,z};
  }
  if(!direction&&Number.isFinite((liveTarget||source)?.rot)){
    const angle=(liveTarget||source).rot;direction={x:Math.cos(angle),z:Math.sin(angle)};
  }
  const atBodyCenter=liveTarget&&Math.hypot(anchor.x-liveTarget.pos.x,anchor.z-liveTarget.pos.z)<Math.max(1,liveTarget.radius*.20);
  return {kind,targetId,sourceId,pos:copy(anchor),direction,bodySurface:!!atBodyCenter,
    sourcePos:finiteXZ(source?.pos)?copy(source.pos):undefined,
    attachToTarget:!!liveTarget&&!DETACHED_CUES.has(kind)};
}

// Rich-seam glint lives in the shared presentation owner (worker import must
// not pull in all VFX recipes); re-exported here so the render API is unchanged.
export { admitRichSeamGlint, endRichSeamGlint, richSeamGlintRecord } from '../../presentation/richSeamGlint.js';

// Distress lamp lives in the shared presentation owner (worker import must
// not pull in all VFX recipes); re-exported here so the render API is unchanged.
export { admitDistressLamp, endDistressLamp, distressLampRecord } from '../../presentation/distressLamp.js';
