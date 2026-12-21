// R088 pins for the screened anvilOrchardCollarQuery sites. Source verdict is
// NO_CHANGE: every site below is either cold (runs once per runtime/load) or a
// single-pass re-verification that must rerun per scan. Each pin therefore
// guards equivalence against the named mutant instead of failing before a fix:
// a memo/table that retains results, a last-wins join, or a dropped check must
// turn the named pin red while the current source stays green.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulation} from '../src/core/sim.js';
import {createSg02DynamicBodyOwner} from '../src/core/sg02DynamicBodyOwner.js';
import {createOrchardCollarState} from '../src/core/anvilOrchardNative.js';
import {captureOrchardRapierBaseline,createOrchardNativeLane,prepareOrchardNativeObservation,orchardPairClearance,ORCHARD_PUBLIC_MUTATORS} from '../src/core/anvilOrchardCollarQuery.js';
import {loadRapierCompatRuntime,orchardRapierBaseline} from '../src/core/rapierCompatRuntime.js';
import {ORCHARD_GEOMETRY as G,orchardFrameBodySpec} from '../src/data/anvilOrchardBody.js';
const R=await loadRapierCompatRuntime();
function spawnFrame(sim){return sim.spawn({type:'wreck',pos:{x:0,z:0},rot:0,radius:G.radius,hull:300,physicsBody:orchardFrameBodySpec(),data:{orchardId:'anvil_storm_orchard',orchardKind:'frame',worldRecordId:G.worldRecordId,masslineTetherable:false,orchardCollars:createOrchardCollarState()}});}
async function frameOwner(){const sim=createSimulation(),frame=spawnFrame(sim),owner=await createSg02DynamicBodyOwner();owner.syncFromEntities([frame]);const lane=createOrchardNativeLane(R,owner.world,orchardRapierBaseline(R));assert.ok(lane);return {sim,frame,owner,lane};}
function close(f){f.owner.dispose();f.sim.dispose();}

// L292-293 (scan matchesObject) + L319 (coVertices read): exactly one visit per
// body/collider per scan, repeated on the second scan of the same prepared
// observation. Mutant: a once-per-decision memo/table that skips re-verification
// on the second scan, or a check that re-reads coVertices, fails the deltas.
test('scan verifies each body and collider exactly once per scan with no retained memo',async()=>{
 const f=await frameOwner();
 try{
  const counts={bodies:0,colliders:0,coVertices:0,handles:[]};
  const lane={...f.lane,
   matchesObject(kind,object,handle){if(kind==='bodies')counts.bodies++;else counts.colliders++;counts.handles.push(kind+':'+handle);return f.lane.matchesObject(kind,object,handle);},
   rawRead(key,name,...args){if(key==='colliders'&&name==='coVertices')counts.coVertices++;return f.lane.rawRead(key,name,...args);}};
  const observation=prepareOrchardNativeObservation(f.owner,lane);
  const first=observation.scan();
  assert.equal(first.bodies.length,1);assert.equal(first.bodies[0].colliders.length,G.parts.length);
  assert.equal(counts.bodies,1);assert.equal(counts.colliders,G.parts.length);assert.equal(counts.coVertices,G.parts.length);
  assert.equal(new Set(counts.handles).size,counts.handles.length);
  const before={bodies:counts.bodies,colliders:counts.colliders,coVertices:counts.coVertices};
  counts.handles.length=0;
  assert.equal(observation.scan().bodies.length,1);
  assert.equal(counts.bodies-before.bodies,1);assert.equal(counts.colliders-before.colliders,G.parts.length);assert.equal(counts.coVertices-before.coVertices,G.parts.length);
  assert.equal(new Set(counts.handles).size,counts.handles.length);
 }finally{close(f);}
});

// L331 (vertices finite check): a NaN at the last hull element still refuses.
// Mutant: checking only the first vertex (or skipping the check) scans clean.
test('scan refuses a nonfinite vertex at the last hull element through the lane seam',async()=>{
 const f=await frameOwner();
 try{
  assert.equal(prepareOrchardNativeObservation(f.owner,f.lane).scan().bodies.length,1);
  const target=f.owner.records.get(f.frame.id).colliders[0].handle;
  const lane={...f.lane,rawRead(key,name,...args){if(key==='colliders'&&name==='coVertices'&&args[0]===target)return Float32Array.of(0,0,Number.NaN);return f.lane.rawRead(key,name,...args);}};
  assert.throws(()=>prepareOrchardNativeObservation(f.owner,lane).scan(),/orchard_query:collider_values/);
 }finally{close(f);}
});

// L292-296 retained-result guard through the live owner: populated -> shrink ->
// same-id re-enter. Mutant: a scan/result cache retained across syncs returns
// the stale populated snapshot (or keeps the peer live) instead of refusing.
test('stale prepared scans refuse after shrink and same-id re-enter while fresh scans follow live inventory',async()=>{
 const f=await frameOwner();
 try{
  const peer=f.sim.spawn({type:'payload',pos:{x:200,z:200},hull:100,radius:1,physicsBody:{dynamic:true,shape:'ball',radius:1,mass:10,inertiaY:10,material:'pod'},data:{}});
  f.owner.syncFromEntities([f.frame,peer]);
  const peerHandle=f.owner.records.get(peer.id).body.handle;
  const both=prepareOrchardNativeObservation(f.owner,f.lane);
  assert.equal(both.scan().bodies.length,2);
  f.owner.syncFromEntities([f.frame]);
  assert.throws(()=>both.scan(),/orchard_query:native_dispatch_changed/);
  const shrunk=prepareOrchardNativeObservation(f.owner,f.lane).scan();
  assert.equal(shrunk.bodies.length,f.lane.rawRead('bodies','len'));
  const peerAfter=shrunk.byHandle.get(peerHandle);assert.ok(!peerAfter||!peerAfter.enabled);
  f.owner.syncFromEntities([f.frame,peer]);
  assert.throws(()=>both.scan(),/orchard_query:native_dispatch_changed/);
  const again=prepareOrchardNativeObservation(f.owner,f.lane).scan();
  assert.equal(again.bodies.length,2);
  assert.equal(again.byHandle.get(f.owner.records.get(peer.id).body.handle).enabled,true);
  assert.equal(again.byHandle.get(f.owner.records.get(f.frame.id).body.handle).colliders.length,G.parts.length);
 }finally{close(f);}
});

// Empty-populated boundary of the same guard: a fresh owner scans empty, and
// its retained observation refuses once the frame enters. Mutant: a retained
// empty scan result served after re-enter.
test('empty owner scans empty and its retained observation refuses after re-enter',async()=>{
 const sim=createSimulation(),owner=await createSg02DynamicBodyOwner();
 try{
  const lane=createOrchardNativeLane(R,owner.world,orchardRapierBaseline(R));assert.ok(lane);
  assert.equal(owner.records.size,0);
  const empty=prepareOrchardNativeObservation(owner,lane);
  const scan0=empty.scan();assert.equal(scan0.bodies.length,0);assert.equal(scan0.byHandle.size,0);
  const frame=spawnFrame(sim);owner.syncFromEntities([frame]);
  assert.throws(()=>empty.scan(),/orchard_query:native_dispatch_changed/);
  const scan1=prepareOrchardNativeObservation(owner,lane).scan();
  assert.equal(scan1.bodies.length,1);assert.equal(scan1.bodies[0].colliders.length,G.parts.length);
 }finally{owner.dispose();sim.dispose();}
});

// L50 signatures dedup, L58 mutationIndex sets, L105/L130/L134 capture walks:
// the cold baseline capture still produces deduplicated rows, the full raw
// method surface with exact descriptor values, and one index entry per
// mutator. Mutants: dropping the Set dedup (duplicate rows), overwriting
// instead of adding in mutationIndex (one name per prototype), or filtering
// rawMethods by anything but own function descriptors (key/value drift).
test('baseline capture deduplicates signature objects and indexes every mutator once per prototype',()=>{
 const baseline=captureOrchardRapierBaseline(R);
 const setKeys=['bodies','colliders','impulseJoints','multibodyJoints'];
 assert.deepEqual(Object.keys(baseline.raw).sort(),setKeys);
 assert.deepEqual(Object.keys(baseline.rawMethods).sort(),setKeys);
 for(const key of setKeys){
  const prototype=baseline.raw[key];
  const expected=Reflect.ownKeys(prototype).filter(name=>typeof name==='string'&&typeof Object.getOwnPropertyDescriptor(prototype,name)?.value==='function').sort();
  assert.deepEqual(Object.keys(baseline.rawMethods[key]).sort(),expected);
  for(const name of expected)assert.equal(baseline.rawMethods[key][name],Object.getOwnPropertyDescriptor(prototype,name).value);
  assert.ok(Object.isFrozen(baseline.rawMethods[key]));
 }
 assert.ok(baseline.rows.length>0);
 assert.equal(new Set(baseline.rows.map(row=>row.object)).size,baseline.rows.length);
 let mutatorTotal=0;
 for(const [className,names] of Object.entries(ORCHARD_PUBLIC_MUTATORS)){
  mutatorTotal+=names.length;
  const indexed=baseline.mutationSkip.get(R[className].prototype);
  assert.ok(indexed instanceof Set,className);
  assert.deepEqual([...indexed].sort(),[...names].sort());
 }
 assert.equal(baseline.mutations.length,mutatorTotal);
});

// L428-430 winner semantics + removal/same-id respawn indices, exercised
// through the real loader/sim/owner/lane/clearance producer in a subprocess
// (bearingPairs is computed once from the frozen authored geometry at module
// load, so authored-order mutations must precede import). Mutants: a
// last-wins rig join clears rig-tie-first and refuses rig-tie-last; baked
// part indices refuse parts-respawn instead of following the moved part.
// The move pose is authored from the first rig for the part (the same find
// sourceBearingPairs uses), computed inline: orchardPartPose resolves its
// rig through the rigByPart Map, which is last-wins, so in rig-tie-last it
// would borrow the duplicate rig's pivot and fail bearingPoseProgress.
for(const kind of ['rig-tie-first','rig-tie-last','parts-respawn'])test(`bearing admission winner follows current authored order: ${kind}`,async()=>{
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {pathToFileURL}=await import('node:url');const {spawnSync}=await import('node:child_process');
 const temp=mkdtempSync(join(tmpdir(),'orchard-r088-')),hook=join(temp,'loader.mjs');
 writeFileSync(hook,`export async function load(url,context,next){const result=await next(url,context);if(new URL(url).pathname.endsWith('/src/data/anvilOrchardGeometry.json')){const g=JSON.parse(result.source);const kind=process.env.ORCHARD_R088_CASE;if(kind.startsWith('rig-tie')){const src=g.rigs.find(r=>r.bearingDomainId===g.bearingDomains[0].id);const dup=JSON.parse(JSON.stringify(src));dup.pivot.x+=5;if(kind==='rig-tie-first')g.rigs.unshift(dup);else g.rigs.push(dup);}else if(kind==='parts-respawn'){const jaw=g.parts.findIndex(p=>g.rigs.some(r=>r.partId===p.id));const i=g.parts.findIndex((p,idx)=>idx>jaw&&!g.rigs.some(r=>r.partId===p.id)&&!g.bearingDomains.some(d=>d.fixedPartId===p.id||d.movingPartId===p.id));const part=g.parts.splice(i,1)[0];g.parts.unshift(JSON.parse(JSON.stringify(part)));}return{...result,source:JSON.stringify(g)};}return result;}`);
 const url=path=>JSON.stringify(pathToFileURL(join(process.cwd(),path)).href);
 const script=`import assert from 'node:assert/strict';
import {createSimulation} from ${url('src/core/sim.js')};
import {createSg02DynamicBodyOwner} from ${url('src/core/sg02DynamicBodyOwner.js')};
import {createOrchardCollarState} from ${url('src/core/anvilOrchardNative.js')};
import {ORCHARD_GEOMETRY as G,orchardFrameBodySpec} from ${url('src/data/anvilOrchardBody.js')};
import {createOrchardNativeLane,prepareOrchardNativeObservation,orchardPairClearance} from ${url('src/core/anvilOrchardCollarQuery.js')};
import {loadRapierCompatRuntime,orchardRapierBaseline} from ${url('src/core/rapierCompatRuntime.js')};
const R=await loadRapierCompatRuntime(),sim=createSimulation();
const frame=sim.spawn({type:'wreck',pos:{x:0,z:0},rot:0,radius:G.radius,hull:300,physicsBody:orchardFrameBodySpec(),data:{orchardId:'anvil_storm_orchard',orchardKind:'frame',worldRecordId:G.worldRecordId,masslineTetherable:false,orchardCollars:createOrchardCollarState()}});
const owner=await createSg02DynamicBodyOwner();
try{owner.syncFromEntities([frame]);const rec=owner.records.get(frame.id);assert.ok(rec,'ordinary exact source construction remains available');
const lane=createOrchardNativeLane(R,owner.world,orchardRapierBaseline(R));assert.ok(lane);
const moves=['port','starboard'].map(side=>{const rig=G.rigs.find(r=>r.partId==='s0-jaw-'+side);const index=G.parts.findIndex(p=>p.id===rig.partId);const step=rig.yawSign*Math.PI/2*1/30,c=Math.cos(step),s=Math.sin(step),{x,z}=rig.pivot;return{index,translation:{x:x-c*x-s*z,y:0,z:z+s*x-c*z},rotation:{x:0,y:Math.sin(step/2),z:0,w:Math.cos(step/2)},pivot:rig.pivot,angle:step};});
const proof=()=>orchardPairClearance(prepareOrchardNativeObservation(owner,lane).scan(),rec.body.handle,moves,lane.constants,G);
if(process.env.ORCHARD_R088_CASE==='rig-tie-first')assert.throws(proof,/orchard_query:bearing_source/);
else{const proofResult=proof();assert.equal(proofResult.clear,true,JSON.stringify(proofResult));}
}finally{owner.dispose();sim.dispose();}`;
 const loaders=[];for(let i=0;i<process.execArgv.length;i++)if(['--loader','--experimental-loader'].includes(process.execArgv[i]))loaders.push(process.execArgv[i],process.execArgv[++i]);
 try{const result=spawnSync(process.execPath,[...loaders,'--loader',pathToFileURL(hook).href,'--input-type=module','-e',script],{encoding:'utf8',env:{...process.env,ORCHARD_R088_CASE:kind}});assert.equal(result.status,0,result.stdout+result.stderr);}
 finally{rmSync(temp,{recursive:true,force:true});}
});

// Missed repeat at the per-body sweep in orchardPairClearance: the swept
// result depends only on (collider, move, sameParent), so each variant is
// computed once per move per call (call-local lazies, not a cross-call
// cache). Counted through the copied observation's body accessor on each
// moving collider. Actual read arithmetic, traced in the source:
// - world start projection (orchardColliderProjection, parentLocal=false)
//   reads collider.body.q and collider.body.t per vertex: 2 hits/vertex,
//   2P for P projected points (P = collider.vertices.length/3).
// - local start projection never reads body.
// - each sweep's end projection spreads {...collider}: 1 hit on the
//   original (enumerable accessor); the copy's body is a data property,
//   so its per-vertex reads miss the accessor. Net end cost 1/variant.
// Post-fix per moving collider per call (with >=1 enabled peer body):
// local end 1 + world (2P + end 1) + peer-move local end 1 = 2P+3
// (observed 71 at P=34). It is invariant to the number of enabled peer
// bodies >=1 because the world lazy fires only on the first. Pre-fix
// (sweep recomputed per body iteration) with k peer bodies the world
// sweep ran k times: 2 + k*(2P+1); k=1 coincidentally equals post-fix,
// k=2 gives 4P+4. The pin therefore compares k=1 vs k=2 on the same
// copied observation (toggling peer bodies' enabled flags there only
// changes which bodies iterate; counts are compared, and clear is
// asserted per config, because minimum/blocker may legitimately include
// an enabled peer's colliders). k=0 is not a comparator: with no peer
// body the world lazy never fires (count 2), by design. A cross-call
// cache would make the second same-config call add ~0, failing the
// equal-delta assertion.
test('pair clearance sweeps each move variant once per call and recomputes on the next call',async()=>{
 const f=await frameOwner();
 try{
  const peer1=f.sim.spawn({type:'payload',pos:{x:200,z:200},hull:100,radius:1,physicsBody:{dynamic:true,shape:'ball',radius:1,mass:10,inertiaY:10,material:'pod'},data:{}});
  const peer2=f.sim.spawn({type:'payload',pos:{x:-250,z:-200},hull:100,radius:1,physicsBody:{dynamic:true,shape:'ball',radius:1,mass:10,inertiaY:10,material:'pod'},data:{}});
  f.owner.syncFromEntities([f.frame,peer1,peer2]);
  const moves=['port','starboard'].map(side=>{const rig=G.rigs.find(r=>r.partId==='s0-jaw-'+side);const index=G.parts.findIndex(p=>p.id===rig.partId);const step=rig.yawSign*Math.PI/2*1/30,c=Math.cos(step),s=Math.sin(step),{x,z}=rig.pivot;return{index,translation:{x:x-c*x-s*z,y:0,z:z+s*x-c*z},rotation:{x:0,y:Math.sin(step/2),z:0,w:Math.cos(step/2)},pivot:rig.pivot,angle:step};});
  const observation=prepareOrchardNativeObservation(f.owner,f.lane).scan();
  const sourceHandle=f.owner.records.get(f.frame.id).body.handle;
  const frame=observation.byHandle.get(sourceHandle);
  const peerBodies=observation.bodies.filter(body=>body.handle!==sourceHandle);
  assert.equal(peerBodies.length,2);assert.ok(peerBodies.every(body=>body.enabled));
  const counts=moves.map(()=>0);
  moves.forEach((move,i)=>{
   const collider=frame.colliders[move.index],body=collider.body;
   Object.defineProperty(collider,'body',{enumerable:true,configurable:true,get(){counts[i]++;return body;}});
  });
  const measure=()=>{counts.fill(0);const result=orchardPairClearance(observation,sourceHandle,moves,f.lane.constants,G);assert.equal(result.clear,true,JSON.stringify(result));return result;};
  peerBodies[1].enabled=false;
  const first=measure();
  const firstCounts=[...counts];
  for(const count of firstCounts)assert.ok(count>2,`local/world/peer-move end spreads read body per collider, got ${count}`);
  const second=measure();
  assert.deepEqual(second,first);
  assert.deepEqual([...counts],firstCounts);
  peerBodies[1].enabled=true;
  measure();
  assert.deepEqual([...counts],firstCounts);
 }finally{close(f);}
});
