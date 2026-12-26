import test from 'node:test';
import assert from 'node:assert/strict';
import {ready} from './fixtures/anvil-orchard-custody-ready.mjs';

test('staging-entity replacement during cold rebuild is discarded, live pod adopts envelope inputs',async()=>{
 const h=await ready();const proto=Object.getPrototypeOf(h.owner),base=proto._createRecord;let pod,oldData;
 try {
  const save=h.sim.registry.get('save'),env=JSON.parse(JSON.stringify(save.serialize('review-aba')));delete env.checksum;
  proto._createRecord=function(e,...rest){const r=base.call(this,e,...rest);if(!pod && e!==h.pod && e.data?.orchardKind==='pod'){pod=e;oldData=e.data;e.data={...e.data};}return r;};
  // 0cb994f1d5 [FND:SIM-6]: the save epilogue drives the paced body-record rebuild inside
  // loadEnvelope, and _createRecord receives a staging entity — replacing its data cannot
  // reach the live pod, which adopts the envelope inputs. No pending plan remains to revive.
  assert.equal(save.loadEnvelope(env),true);assert.ok(pod);assert.equal(h.facade._nativeRestorePending,false);
  assert.equal(h.facade._finishNativeRestore(),false);
  proto._createRecord=base;pod.data=oldData;
  const live=h.sim.state.entityList.find(e=>e.data?.orchardKind==='pod');
  assert.ok(live);assert.notEqual(live,pod);assert.equal(live.id,pod.id);
  assert.equal(live.data,pod.data,'live pod adopts the original envelope data object, not the staging replacement copy');
  assert.equal(h.facade._sg02.readOrchardPodReady(live,h.sim.state)?.provenance,'cold-adopted');
  assert.equal(h.facade._nativeRestorePending,false);
 }finally{proto._createRecord=base;h.close();}
});

test('standalone save loaded event mints ready authority on foreign live source',async()=>{
 const h=await ready();
 try{
  h.pod.data={...h.pod.data};assert.equal(h.facade.readOrchardPodReady(h.pod),null);
  h.sim.bus.emit('save:loaded',{});
  const direct=h.facade._sg02.readOrchardPodReady(h.pod,h.sim.state);
  console.log('EVENT RESULT',JSON.stringify({pending:h.facade._nativeRestorePending,mode:h.sim.state.physicsRuntime.nativeRestore,ready:direct}));
  assert.equal(direct,null,'a save:loaded event alone must not grant a successful cold restore');
 }finally{h.close();}
});

test('cancelRestore during native adoption prevents old context publication',async()=>{
 const h=await ready();const proto=Object.getPrototypeOf(h.owner),base=proto._createRecord;let fired=false,pod;let beforeWorld;
 try{
  const save=h.sim.registry.get('save'),env=JSON.parse(JSON.stringify(save.serialize('review-context-cancel')));delete env.checksum;beforeWorld=h.owner.world;
  proto._createRecord=function(e,...rest){const r=base.call(this,e,...rest);if(!fired && e!==h.pod && e.data?.orchardKind==='pod'){fired=true;pod=e;beforeWorld=h.owner.world;h.facade.cancelRestore();}return r;};
  const loaded=save.loadEnvelope(env);const ready=h.facade._sg02.readOrchardPodReady(pod,h.sim.state);
  console.log('CANCEL RESULT',JSON.stringify({loaded,fired,pending:h.facade._nativeRestorePending,context:h.facade._nativeRestoreContext,worldChanged:h.owner.world!==beforeWorld,ready}));
  assert.equal(h.owner.world===beforeWorld,true,'cancelled restore context must not publish its staged world');
 }finally{proto._createRecord=base;h.close();}
});

test('late frame flightModel accessor must be rejected without execution',async()=>{
 const h=await ready();const proto=Object.getPrototypeOf(h.owner),base=proto._createRecord;let frame,calls=0;
 try{
  const save=h.sim.registry.get('save'),env=JSON.parse(JSON.stringify(save.serialize('review-flight-getter')));delete env.checksum;
  proto._createRecord=function(e,...rest){const r=base.call(this,e,...rest);if(!frame && e!==h.frame && e.data?.orchardKind==='frame'){frame=e;Object.defineProperty(e,'flightModel',{get(){calls++;return undefined;},configurable:true});}return r;};
  const loaded=save.loadEnvelope(env);const pod=h.sim.state.entityList.find(e=>e.data?.orchardKind==='pod');
  console.log('FLIGHT GETTER RESULT',JSON.stringify({loaded,calls,pending:h.facade._nativeRestorePending,mode:h.sim.state.physicsRuntime.nativeRestore,ready:!!h.facade._sg02.readOrchardPodReady(pod,h.sim.state)}));
  assert.equal(calls,0,'late normalization accessor must not execute');
 }finally{proto._createRecord=base;h.close();}
});
