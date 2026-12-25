import { BORROWED_VOICE as C, BORROWED_VOICE_RECORDERS as RECORDERS, borrowedVoiceGate,
  borrowedVoiceIdentity, freshBorrowedVoice, normalizeBorrowedVoice, borrowedSignalQuality, borrowedVoiceJournalPlate, borrowedVoiceRecoveryGuidance } from '../data/borrowedVoice.js';
import { borrowedVoiceRingBody, borrowedVoiceRecorderBody, borrowedVoiceRingRadius,
  borrowedVoiceRingVisualRadius, borrowedVoiceRecorderRadius, borrowedVoiceRecorderVisualRadius } from '../data/borrowedVoiceBody.js';
import { witnessLineOfSight } from '../combat/lineOfSight.js';
import { physicsBodyNativeReady } from '../core/physicsAuthority.js';
import { presentationAllowsPlayerFacingAction } from '../core/presentationAdmission.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { distXZOrInfinity } from '../core/math.js';

const owners=new WeakMap(), terminal=new Set(['destroyed','lost']);
const instrumentIds=['ring',...RECORDERS.map(r=>r.id)];
// Authored constants stay sector-local. Runtime/default and saved body poses are world XZ.
const WORLD_CENTER=Object.freeze(sectorLocalToGlobalForSector(C.center,C.sectorId));
const pose=e=>({x:e.pos.x,z:e.pos.z,vx:e.vel?.x||0,vz:e.vel?.z||0,rot:e.rot||0,spin:e.angVel||0});
const clone=v=>structuredClone(v);
const worldPoint=p=>p&&['x','z'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<1e7)
  ?{x:p.x,z:p.z}:null;
function restoredCenter(raw,row){
  const marker=raw?.placement;
  if(marker?.schema===1&&marker.frame==='galactic-global'){
    const saved=worldPoint(marker.center);if(saved)return saved;
  }
  // Schema1 had no placement/history marker. A materialized or progressed legacy assembly
  // cannot be proved untouched from an authored-looking pose: towing may have returned it.
  // Preserve that old world anchor, rather than translating a claimed/moved original.
  const retained=row.ringOutcome!=='unseen'||row.located||row.evidenceRevision>0
    ||row.recoveredFragmentIds.length>0||row.disposition!=='open'||row.archiveReceipt
    ||RECORDERS.some(r=>row.recorderOutcomeIds[r.id].status!=='unseen'||row.recorderOutcomeIds[r.id].pose);
  return {...(retained?C.center:WORLD_CENTER)};
}

// A physical retained record. This owner never advances global revelation, invents
// speech, writes credits, or turns a cosmetic orientation into a recovered fact.
export const borrowedVoice={name:'borrowedVoice',init(ctx){
  this.ctx=ctx;this.state=ctx.state;this.bus=ctx.bus;this.helpers=ctx.helpers;
  this._bindings=new Map();this._signals=new Map();this._subs=[];this._restoring=false;
  this._nextSample=0;this._scanSeq=-1;this._busy=false;this.deserialize(ctx.state.borrowedVoice);owners.set(ctx.state,this);
  const on=(event,fn)=>this._subs.push(ctx.bus.on(event,fn));
  on('scan:pulse',p=>{if(p?.source!=='player-scanner'||!Number.isSafeInteger(p.seq)||p.seq<=this._scanSeq)return;
    this._scanSeq=p.seq;this.inspect(this.state.player?.targetId);});
  on('scan:completed',p=>{if(p?.targetId!=null)this.inspect(p.targetId);});
  on('borrowedVoice:disposition',p=>this.choose(p?.disposition,p?.revision));
  on('entity:killed',p=>this._lost(p?.targetId??p?.victimId??p?.id));
  on('entity:destroyed',p=>this._lost(p?.id,p?.entity));
  on('sector:exit',()=>this._shelve());
  on('sector:enter',()=>{this._nextSample=0;this._signals.clear();});
  on('save:restoring',()=>{this._restoring=true;this._clearMotion();this._bindings.clear();this._signals.clear();});
  on('save:loaded',()=>this.afterContinue());
},
_player(){const p=this.state.entities.get(this.state.playerId);return p?.alive?p:null;},
_active(){return !this._restoring&&borrowedVoiceGate(this.state)&&this.state.mode==='flight'
  &&this.state.world?.currentSectorId===C.sectorId
  &&!(this.state.run?.kind==='survival'&&this.state.run.phase!=='inactive');},
_find(id){const expected=borrowedVoiceIdentity(id),old=this._bindings.get(id);
  if(old){return this.state.entities.get(old.e.id)===old.e&&old.e.alive
    &&old.e.occupantGeneration===old.life&&old.e.data?.worldRecordId===expected?old.e:null;}
  const matches=this.state.entityList.filter(e=>e.alive&&e.data?.worldRecordId===expected
    &&e.data.identityKey===expected&&e.data.persistenceOwner===C.owner);
  if(matches.length!==1)return null;const e=matches[0];this._bindings.set(id,{e,life:e.occupantGeneration});return e;
},
_native(e){const p=this.ctx.registry?.get('physics'),n=p?._sg02;
  const r=n?.records.get(e?.id);
  if(p?._nativeRestorePending||p?._nativeRestoreDeferred||r?.entity!==e||!r.body||!physicsBodyNativeReady(e))return null;
  if(r.proxyId!==e.physicsBody?.collisionProxyManifest?.id||r.revision!==e.physicsBody?.revision)return null;
  if(e.physicsBody?.dynamic!==false){const age=this.state.tick-n?._simTick;
    if(r._postStepReadTick!==n.tick||!Number.isInteger(n._simTick)||age<0||age>2)return null;}
  return r;
},
_center(){return this._find('ring')?.pos||this._worldCenter;},
_spawn(id){if(this._find(id)||this._bindings.has(id))return;
  if(id==='ring'&&terminal.has(this._row.ringOutcome))return;
  const identity=borrowedVoiceIdentity(id);
  if(this.state.entityList.some(e=>e.alive&&e.data?.worldRecordId===identity))return;
  const definition=RECORDERS.find(r=>r.id===id),saved=definition&&this._row.recorderOutcomeIds[id];
  if(definition&&terminal.has(saved.status))return;
  const ring=id==='ring',body=ring?borrowedVoiceRingBody():borrowedVoiceRecorderBody(id),p=saved?.pose;
  const center=ring?this._worldCenter:this._center();
  const position=p?{x:p.x,z:p.z}:{x:center.x+(definition?.offset.x||0),z:center.z+(definition?.offset.z||0)};
  const asset=ring?'SF_PLACE_BORROWED_VOICE_RING':`SF_PROP_BORROWED_VOICE_${id.toUpperCase()}`;
  const e=this.helpers.spawnEntity({type:ring?'wreck':'payload',team:0,pos:position,
    vel:p?{x:p.vx,z:p.vz}:{x:0,z:0},rot:p?.rot??definition?.rot??0,angVel:p?.spin||0,
    radius:ring?borrowedVoiceRingRadius:borrowedVoiceRecorderRadius(id),
    visualRadius:ring?borrowedVoiceRingVisualRadius:borrowedVoiceRecorderVisualRadius(id),mass:body.mass,
    hull:ring?600:35,hullMax:ring?600:35,physicsBody:body,collides:true,flags:{persistent:true},
    data:{identityKey:identity,worldRecordId:identity,persistenceOwner:C.owner,homeSectorId:C.sectorId,
      borrowedVoiceKind:ring?'ring':'recorder',borrowedVoiceRecorderId:ring?null:id,
      authoredAssetId:asset,authoredPayloadAssetId:asset,
      placeId:ring?'borrowed_voice_ring':null,scannable:true,name:ring?'Broken recorder ring':definition.name,
      scanLabel:ring?'Retained maintenance signal':definition.name,lifetimeS:Infinity,
      payloadType:ring?null:'borrowed_voice_recorder',commodityId:null,amount:0,
      salvagePool:{},authoredSalvagePool:{},debrisCache:{resolved:true},signalIsolated:this._row.disposition==='quarantine'}});
  if(!e)return;this._bindings.set(id,{e,life:e.occupantGeneration});if(saved)saved.status='live';else this._row.ringOutcome='live';
},
_sample(){const player=this._player(),ring=this._find('ring');if(!player||!ring||distXZOrInfinity(player.pos,ring.pos)>600){this._signals.clear();return;}
  const receiver={x:ring.pos.x+C.receiver.x,z:ring.pos.z+C.receiver.z};
  for(const r of RECORDERS){const e=this._find(r.id);if(!e)continue;
    const prior=this._signals.get(r.id),ready=this.state.settings?.gameplay?.physicsBackend!=='rapier-dynamic'||(!!this._native(e)&&!!this._native(ring));
    const clear=ready&&presentationAllowsPlayerFacingAction(e,this.state)&&presentationAllowsPlayerFacingAction(ring,this.state)
      &&this._row.disposition!=='quarantine'&&witnessLineOfSight(this.state,e,receiver);
    const quality=borrowedSignalQuality(e,receiver,clear),now=this.state.simTime;
    const continuous=prior&&prior.entity===e&&prior.life===e.occupantGeneration&&prior.at<=now&&now-prior.at<=C.sampleSeconds*2.1;
    const above=quality>=C.clearThreshold||(continuous&&prior.above&&quality>=C.lostThreshold);
    this._signals.set(r.id,{entity:e,life:e.occupantGeneration,quality,at:now,above,
      clearSince:above?(continuous&&prior.above?prior.clearSince:now):null});
  }
},
inspect(entityId){if(!this._active())return {ok:false,reason:'unreadable'};
  const player=this._player(),e=this.state.entities.get(entityId),id=e?.data?.borrowedVoiceRecorderId;
  if(!player||(!id&&e!==this._find('ring'))||(id&&e!==this._find(id))||distXZOrInfinity(player.pos,e?.pos)>C.scanRange
    ||!presentationAllowsPlayerFacingAction(e,this.state))return {ok:false,reason:'source_range'};
  if(!this._row.located){this._row.located=true;this._row.evidenceRevision++;}
  const r=RECORDERS.find(r=>r.id===id),signal=this._signals.get(id);
  if(r&&!this._row.recoveredFragmentIds.includes(r.evidenceId)&&signal?.entity===e&&signal.life===e.occupantGeneration
    &&signal.above&&signal.clearSince!=null&&this.state.simTime-signal.at<=C.sampleSeconds*2.1
    &&this.state.simTime-signal.clearSince>=C.clearSeconds&&this._row.disposition!=='quarantine'){
    this._row.recoveredFragmentIds.push(r.evidenceId);this._row.evidenceRevision++;
    this.bus.emit('borrowedVoice:fragmentRecovered',{id:r.evidenceId,sourceId:borrowedVoiceIdentity(id),text:r.text,
      revision:this._row.evidenceRevision,at:this.state.simTime});
    // The durable journal carries the complete canonical fragment. Shared captions remain
    // optional presentation; an unavailable voice slot cannot lose or duplicate evidence.
    this.helpers.voice?.say?.({id:r.evidenceId,channel:'comms',priority:28,text:`${r.name}: ${r.text}`,ttl:8});
  }
  this._offer(id);return {ok:true,recovered:r?this._row.recoveredFragmentIds.includes(r.evidenceId):false};
},
_offer(id=null){const physical=borrowedVoiceRecoveryProjection(this.state),r=RECORDERS.find(r=>r.id===id);
  const guidance=borrowedVoiceRecoveryGuidance(this._row,physical);
  this.bus.emit('borrowedVoice:offer',{revision:this._row.evidenceRevision,
    recovered:this._row.recoveredFragmentIds.length,disposition:this._row.disposition,
    quality:r?physical[id]?.quality??null:null,
    text:borrowedVoiceJournalPlate(this.state)?.body||'Three original recorder housings carried this damaged signal. Unknown words remain unknown.',
    guidance:guidance.text,dismissLabel:guidance.dismissLabel,
    canChoose:this._active()&&this.state.ui?.docked!==true
      &&distXZOrInfinity(this._player()?.pos,this._center())<=C.siteRange
      &&this._row.recoveredFragmentIds.length>0&&['open','leave'].includes(this._row.disposition)});
},
_refreshStaleDecision(disposition){const player=this._player();
  if(!['archive','quarantine','leave'].includes(disposition)||!this._active()||this.state.ui?.docked===true||!player
    ||!(distXZOrInfinity(player.pos,this._center())<=C.siteRange)||!this._row.recoveredFragmentIds.length
    ||!['open','leave'].includes(this._row.disposition))return;
  this.bus.emit('toast',{text:'The record changed while you were reviewing it. Check the updated evidence before choosing.',
    kind:'info',ttl:6});
  this._offer();
},
choose(disposition,revision){if(this._busy)return {ok:false,reason:'record_changed'};
  if(revision!==this._row.evidenceRevision){this._refreshStaleDecision(disposition);return {ok:false,reason:'record_changed'};}
  if(!this._active()||this.state.ui?.docked===true||!['archive','quarantine','leave'].includes(disposition)||!this._row.recoveredFragmentIds.length
  ||!['open','leave'].includes(this._row.disposition)||!(distXZOrInfinity(this._player()?.pos,this._center())<=C.siteRange))return {ok:false,reason:'record_changed'};
  if(disposition===this._row.disposition)return {ok:true,duplicate:true};
  const economy=this.ctx.registry?.get('economy');
  if(disposition==='archive'&&!this._row.archiveReceipt&&typeof economy?.grantCredits!=='function')return {ok:false,reason:'credit_owner_missing'};
  this._busy=true;try{this._row.disposition=disposition;this._row.evidenceRevision++;
    if(disposition==='archive'&&!this._row.archiveReceipt){this._row.archiveReceipt={id:`${C.id}:archive`,amount:C.archiveCr,at:this.state.simTime};
      economy.grantCredits(C.archiveCr,'recovery:borrowed-voice');}
    if(disposition==='quarantine'){this._signals.clear();for(const b of this._bindings.values())b.e.data.signalIsolated=true;}
    this.bus.emit('borrowedVoice:dispositionAccepted',{id:C.id,disposition,revision:this._row.evidenceRevision,
      evidenceIds:[...this._row.recoveredFragmentIds],at:this.state.simTime});
    this.bus.emit('toast',{text:disposition==='quarantine'?'Signal isolated. The missing segment is still missing.'
      :disposition==='archive'?'Record archived. Source continuity remains unconfirmed.':'Record left attached. The evidence stays in your journal.',kind:'info',ttl:6});
    this._offer();return {ok:true};
  }finally{this._busy=false;}
},
_lost(entityId,entity=null){if(this._restoring||entityId==null)return;
  const ring=this._bindings.get('ring');
  if(ring&&ring.e.id===entityId&&(!entity||entity===ring.e)&&ring.life===ring.e.occupantGeneration){
    if(terminal.has(this._row.ringOutcome))return;
    if(Object.hasOwn(ring.e,'borrowedVoiceMotionFrame'))ring.e.borrowedVoiceMotionFrame=null;
    this._worldCenter=worldPoint(ring.e.pos)||this._worldCenter;
    this._row.ringOutcome='destroyed';this._row.evidenceRevision++;this._signals.clear();return;}
  for(const r of RECORDERS){const b=this._bindings.get(r.id);if(!b||b.e.id!==entityId||(entity&&b.e!==entity)
    ||b.life!==b.e.occupantGeneration)continue;
    const row=this._row.recorderOutcomeIds[r.id];if(terminal.has(row.status))return;
    if(Object.hasOwn(b.e,'borrowedVoiceMotionFrame'))b.e.borrowedVoiceMotionFrame=null;
    row.status='destroyed';row.pose=pose(b.e);this._row.evidenceRevision++;this._signals.delete(r.id);
  }
},
_capture(){const ring=this._find('ring');if(ring)this._worldCenter=worldPoint(ring.pos)||this._worldCenter;
  for(const r of RECORDERS){const e=this._find(r.id);if(e){const row=this._row.recorderOutcomeIds[r.id];row.pose=pose(e);if(!terminal.has(row.status))row.status='live';}}},
_clearMotion(){
  for(const {e,life} of this._bindings.values()){
    if(e.occupantGeneration===life&&Object.hasOwn(e,'borrowedVoiceMotionFrame'))e.borrowedVoiceMotionFrame=null;
  }
},
_shelve(){if(this._restoring)return;this._capture();this._clearMotion();
  for(const [id,b]of this._bindings){if(this.state.entities.get(b.e.id)!==b.e)continue;
    if(id!=='ring'&&!terminal.has(this._row.recorderOutcomeIds[id].status))this._row.recorderOutcomeIds[id].status='shelved';
    if(id==='ring'&&!terminal.has(this._row.ringOutcome))this._row.ringOutcome='shelved';
    this._bindings.delete(id);this.helpers.removeEntity(b.e.id);}
  this._signals.clear();
},
update(dt,state){
  if(!this._active()){if(this._bindings.size)this._clearMotion();return;}
  for(const id of instrumentIds)this._spawn(id);
  if(state.simTime>=this._nextSample){
    this._nextSample=state.simTime+C.sampleSeconds;
    if(this._row.disposition!=='quarantine')this._sample();
  }
  // Signal sampling is slower than the motion clock. Publish the current
  // reception and fragment revision even between samples.
  for(const {e,life} of this._bindings.values()){
    if(e.occupantGeneration!==life)continue;
    if(!Object.hasOwn(e,'borrowedVoiceMotionFrame')){
      Object.defineProperty(e,'borrowedVoiceMotionFrame',{writable:true,configurable:true});
    }
    e.borrowedVoiceMotionFrame=encodeBorrowedVoiceMotionFrame(e.id,borrowedVoicePresentation(state,e));
  }
},
serialize(){this._capture();return {...clone(normalizeBorrowedVoice(this._row)),
  placement:{schema:1,frame:'galactic-global',center:{...this._worldCenter}}};},
deserialize(raw){this._row=normalizeBorrowedVoice(raw);this._worldCenter=restoredCenter(raw,this._row);
  this.state.borrowedVoice=this._row;this._bindings.clear();this._signals.clear();this._nextSample=0;},
afterContinue(){this._restoring=false;this._bindings.clear();this._signals.clear();this._nextSample=0;this._scanSeq=-1;},
newGame(){this._restoring=true;this._clearMotion();for(const e of [...this.state.entityList])if(e.data?.persistenceOwner===C.owner)this.helpers.removeEntity(e.id);
  this.deserialize(freshBorrowedVoice());this._restoring=false;this._scanSeq=-1;},
destroy(){for(const off of this._subs||[])off();owners.delete(this.state);this._bindings.clear();this._signals.clear();},
};

export function borrowedVoicePresentation(state,entity){
  if(!owners.has(state))return readBorrowedVoiceMotionFrame(state,entity);
  const owner=owners.get(state),kind=entity?.data?.borrowedVoiceKind;
  const id=kind==='ring'?'ring':entity?.data?.borrowedVoiceRecorderId;
  if(!owner._active()||projectedSource(owner,id)!==entity
    ||terminal.has(kind==='ring'?owner._row.ringOutcome:owner._row.recorderOutcomeIds[id]?.status))return null;
  const signal=owner._signals.get(id),fresh=signal?.entity===entity&&signal.life===entity.occupantGeneration
    &&signal.at<=state.simTime&&state.simTime-signal.at<=C.sampleSeconds*2.1;
  const qualities=kind==='ring'?RECORDERS.map(r=>{const e=projectedSource(owner,r.id),s=owner._signals.get(r.id);
    return e&&s?.entity===e&&s.life===e.occupantGeneration&&owner._native(e)&&s.at<=state.simTime
      &&state.simTime-s.at<=C.sampleSeconds*2.1?s.quality:0;}):[];
  return {kind,recorderId:kind==='ring'?null:id,ownerLife:entity.occupantGeneration,tick:state.tick,simTime:state.simTime,
    nativeBodyReady:!!owner._native(entity),quality:owner._row.disposition==='quarantine'?0
      :kind==='ring'?Math.max(0,...qualities):fresh?signal.quality:0,
    qualities,fragmentRevision:owner._row.recoveredFragmentIds.length,disposition:owner._row.disposition,
    phase:owner._row.disposition==='quarantine'?'quarantine':fresh&&signal.above?'clear':'interference'};
}

function encodeBorrowedVoiceMotionFrame(actorId, frame) {
  if (!frame) return null;
  const raw = JSON.stringify({ v: 1, actorId, ...frame });
  return raw.length <= 4096 ? raw : null;
}

function readBorrowedVoiceMotionFrame(state, entity) {
  if (state?.mode !== 'flight' || !entity?.alive) return null;
  const raw = entity.borrowedVoiceMotionFrame;
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const { v, actorId, ...frame } = JSON.parse(raw);
    const age = state.tick - frame.tick;
    if (v !== 1 || actorId !== entity.id || frame.ownerLife !== entity.occupantGeneration
      || !Number.isSafeInteger(frame.tick) || !(age >= 0 && age <= 3)
      || frame.kind !== entity.data?.borrowedVoiceKind || frame.recorderId !== entity.data?.borrowedVoiceRecorderId) return null;
    frame.tick = state.tick;
    frame.simTime = state.simTime;
    return frame;
  } catch { return null; }
}

// Unlike _find, this lookup never acquires a binding while formatting a readout.
function projectedSource(owner,id){const expected=borrowedVoiceIdentity(id),bound=owner._bindings.get(id);
  if(bound)return owner.state.entities.get(bound.e.id)===bound.e&&bound.e.alive
    &&bound.e.occupantGeneration===bound.life&&bound.e.data?.worldRecordId===expected?bound.e:null;
  return null;
}

export function borrowedVoiceRecoveryProjection(state){const owner=owners.get(state),out={};
  if(!owner?._active())return out;
  const ring=projectedSource(owner,'ring');
  const admitted=e=>!!e&&presentationAllowsPlayerFacingAction(e,state)
    &&(state.settings?.gameplay?.physicsBackend!=='rapier-dynamic'||!!owner._native(e));
  const receiverReady=admitted(ring)&&!terminal.has(owner._row.ringOutcome);
  for(const r of RECORDERS){const e=projectedSource(owner,r.id),s=owner._signals.get(r.id);
    const fresh=receiverReady&&!terminal.has(owner._row.recorderOutcomeIds[r.id].status)&&admitted(e)&&s?.entity===e&&s.life===e.occupantGeneration
      &&Number.isFinite(state.simTime)&&Number.isFinite(s.at)&&s.at>=0
      &&Number.isFinite(s.quality)&&s.quality>=0&&s.quality<=1
      &&(!s.above||(Number.isFinite(s.clearSince)&&s.clearSince>=0&&s.clearSince<=s.at))
      &&s.at<=state.simTime&&state.simTime-s.at<=C.sampleSeconds*2.1;
    const clear=fresh&&s.above&&s.clearSince!=null;
    out[r.id]={phase:!fresh?'unavailable':clear
      ?state.simTime-s.clearSince>=C.clearSeconds?'ready':'holding':'interference',
      quality:fresh&&owner._row.disposition!=='quarantine'?Math.round(s.quality*100):null};
  }
  return out;
}

export function borrowedVoiceScannerReading(state,entity){const owner=owners.get(state),id=entity?.data?.borrowedVoiceRecorderId;
  const r=RECORDERS.find(r=>r.id===id);
  if(!r||!owner?._active()||projectedSource(owner,id)!==entity)return null;
  const physical=borrowedVoiceRecoveryProjection(state),guidance=borrowedVoiceRecoveryGuidance(owner._row,physical);
  const source=guidance.sources.find(s=>s.id===id),recovered=owner._row.recoveredFragmentIds.includes(r.evidenceId);
  return {kind:'anomaly',label:r.name,detail:recovered?r.text:source.detail};
}
