import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildRuckusVisual,disposeRuckusVisual,clearRuckusModelCache,warmRuckusModel} from '../src/render/characters/ruckusModel.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides, packagedPropSpec } from '../src/render/visualOverrides.js';
import { createOrdnanceMotionTracker } from './helpers/ordnanceMotionHarness.mjs';
import { collectEntityVitals, entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';
import {ruckusEntitySpec} from '../src/systems/ruckus.js';
const spec=()=>ruckusEntitySpec();
// The authored templates decode through the one renderPackageLoader GLB path; Node reads the
// checked-in files from disk. The synchronous visual contract holds once this warm resolves.
await warmRuckusModel();
test('synchronous production visual contains all rigid joints, three LODs, no fetch or placeholder',()=>{
 const e=spec(),root=buildRuckusVisual(e),joints=[];root.traverse(o=>{if(o.userData.ru7Joint)joints.push(o.userData.ru7Joint);});
 for(const name of ['Body','JawL','JawR','Tail','Drum'])assert.ok(joints.includes(name),name);
 let lod;root.traverse(o=>{if(o.isLOD)lod=o;});assert.equal(lod.levels.length,3);assert.equal(root.userData.authoredAssetState,'authored');
 assert.ok(new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).x>40);disposeRuckusVisual(root);
});
test('runtime geometry matches Blender GLB bounds, not an approximation of the authoring model',async()=>{
 const bytes=await readFile(new URL('../assets/characters/ruckus/ruckus-lod0.glb',import.meta.url));
 const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const model=buildRuckusVisual(spec());
 model.traverse(o=>{if(o.userData.baseQuaternion)o.quaternion.copy(o.userData.baseQuaternion);});
 const a=new THREE.Box3().setFromObject(gltf.scene),b=new THREE.Box3().setFromObject(model);
 for(const axis of ['x','y','z']){assert.ok(Math.abs(a.min[axis]-b.min[axis])<.01,axis+' min');assert.ok(Math.abs(a.max[axis]-b.max[axis])<.01,axis+' max');}
 disposeRuckusVisual(model);gltf.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
});
test('presentation uses simulation time, honors reduced motion, and never mutates the entity',()=>{
 const e=spec(),root=buildRuckusVisual(e);Object.assign(e.data.ruckusPose,{phase:'chase',simTime:4,bond:3,speed:60});
 const before=JSON.stringify(e);root.userData.updateAuthoredMotion(e,100);let tail;root.traverse(o=>{if(!tail&&o.userData.ru7Joint==='Tail')tail=o;});
 const q=tail.quaternion.clone();root.userData.updateAuthoredMotion(e,9999);assert.deepEqual(tail.quaternion.toArray(),q.toArray());assert.equal(JSON.stringify(e),before);
 root.userData.updateAuthoredMotion(e,0,{reducedMotion:true,reducedFlash:true});assert.deepEqual(tail.quaternion.toArray(),tail.userData.baseQuaternion.toArray());disposeRuckusVisual(root);
});
test('shared immutable geometry survives instance disposal; materials remain per instance',async()=>{
 const a=buildRuckusVisual(spec()),b=buildRuckusVisual(spec());let ma,mb;a.traverse(o=>{if(o.isMesh&&!ma)ma=o;});b.traverse(o=>{if(o.isMesh&&!mb)mb=o;});
 assert.equal(ma.geometry,mb.geometry);assert.notEqual(ma.material,mb.material);let freed=false;ma.geometry.addEventListener('dispose',()=>freed=true);
 disposeRuckusVisual(a);assert.equal(freed,false);disposeRuckusVisual(b);clearRuckusModelCache();assert.equal(freed,true);
 await warmRuckusModel();
});
test('core warning and pulse are bounded volume meshes, with non-flashing accessibility mode',()=>{
 for(const part of ['core','pulse','memorial']){const e=ruckusEntitySpec(part);Object.assign(e.data.ruckusPose,{simTime:5,charge:1,countdown:.6,pulseAge:.4});
  const root=buildRuckusVisual(e);root.userData.updateAuthoredMotion(e,0,{reducedFlash:true,reducedMotion:true});
  root.traverse(o=>{assert.equal(!!o.isSprite,false);assert.equal(!!o.isPoints,false);});
  assert.ok(new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).length()<450);disposeRuckusVisual(root);
 }
});

test('core charge stops on a held line and leaves only brief heat in the retaining bars', () => {
  const e = ruckusEntitySpec('core');
  const root = buildRuckusVisual(e);
  const dial = root.children[2];
  const frame = (time, pose = {}, a11y = {}) => {
    Object.assign(e.data.ruckusPose, { simTime: time }, pose);
    root.userData.updateAuthoredMotion(e, time, a11y);
    return dial.children.map(tick => tick.material.opacity);
  };
  const active = frame(2, { charge: 1, countdown: 1, held: false, waiting: false });
  assert.notDeepEqual(active, frame(2.3));
  assert.deepEqual(frame(3, { held: true }), frame(4));
  assert.deepEqual(frame(5, { held: false }, { reducedFlash: true }), frame(6, {}, { reducedFlash: true }));
  let bars;
  root.traverse(node => { if (node.material?.name === 'RU7_bare') bars = node.material; });
  frame(7.1, { charge: 0, pulseAt: 7 });
  assert.ok(bars.emissiveIntensity > 0);
  assert.equal(dial.visible, false);
  frame(8);
  assert.equal(bars.emissiveIntensity, 0);
  disposeRuckusVisual(root);
});

test('the pressure core keeps its own authored body through generic cargo admission', () => {
  const core = ruckusEntitySpec('core');
  const visual = installVisualOverrides(createVisualFactory()).build(core);
  try {
    assert.equal(visual.userData.authoredAssetState, 'authored');
    assert.equal(visual.userData.requestAuthoredUpgrade, undefined);
    const [, warning, dial] = visual.children;
    assert.equal(warning.visible, false);

    Object.assign(core.data.ruckusPose, { charge: 1, countdown: 0.65 });
    visual.userData.updateAuthoredMotion(core, 0, { reducedFlash: true });
    assert.equal(warning.visible, true);
    assert.equal(dial.children.filter(child => child.visible).length, 2);
  } finally {
    disposeRuckusVisual(visual);
  }

  const cargoFile = 'pods/pod_cargo_container.glb';
  assert.equal(packagedPropSpec({ ...core, data: {} }).file, cargoFile);
  assert.equal(packagedPropSpec({ ...core, data: { ...core.data, packagedPropFile: cargoFile } }).hideImmediately, true);
});

test('worker Ruckus pose updates the live fuse and pulse on the matching occupant only', () => {
  const model = createReadModel();
  const core = { ...ruckusEntitySpec('core'), id: 28, occupantGeneration: 9, alive: true };
  const spawn = entity => applySpawnInfos(model, [{ entityId: entity.id, type: entity.type,
    occupantGeneration: entity.occupantGeneration, data: entity.data, vitals: entityVitalsOf(entity) }]);
  spawn(core);
  const coreRow = model.entities.get(core.id);
  const visual = buildRuckusVisual(coreRow);
  const shadow = new Map();
  const collect = () => collectEntityVitals({ entityList: [core] }, shadow);
  collect();

  Object.assign(core.data.ruckusPose, { phase: 'present', charge: 1, waiting: true, countdown: 1 });
  applyEntityVitals(model, collect());
  const [, warning, dial] = visual.children;
  visual.userData.updateAuthoredMotion(coreRow, 0, { reducedFlash: true }, { simTime: 12 });
  assert.equal(coreRow.data.ruckusPose.phase, 'present');
  assert.equal(warning.visible, false);
  assert.equal(dial.children.filter(child => child.visible).length, 3);

  Object.assign(core.data.ruckusPose, { simTime: 15, waiting: false, held: true, countdown: .65 });
  const charged = collect();
  applyEntityVitals(model, charged);
  visual.userData.updateAuthoredMotion(coreRow, 0, { reducedFlash: true }, { simTime: 15 });
  assert.equal(warning.visible, true);
  assert.equal(warning.material.opacity, .22);
  assert.equal(coreRow.data.ruckusPose.held, true);
  assert.equal(dial.children.filter(child => child.visible).length, 2);
  Object.assign(core.data.ruckusPose, { simTime: 15.4, countdown: .62 });
  assert.deepEqual(collect(), [], 'clock movement within the same visible fuse segment needs no new row');

  spawn({ ...ruckusEntitySpec('core'), id: core.id, occupantGeneration: 10, alive: true });
  applyEntityVitals(model, charged);
  assert.equal(model.entities.get(core.id).data.ruckusPose.charge, 0);
  assert.equal(Object.hasOwn(entityVitalsOf({ ...core, data: {} }), 'ruckusVisualPose'), false);
  disposeRuckusVisual(visual);

  const pulse = { ...ruckusEntitySpec('pulse'), id: 29, occupantGeneration: 11, alive: true };
  pulse.data.ruckusPose.pulseAt = 20;
  spawn(pulse);
  const pulseRow = model.entities.get(pulse.id);
  const pulseVisual = buildRuckusVisual(pulseRow);
  pulseVisual.userData.updateAuthoredMotion(pulseRow, 0, {}, { simTime: 20.4 });
  assert.equal(pulseVisual.children[1].visible, true);
  pulseVisual.userData.updateAuthoredMotion(pulseRow, 0, {}, { simTime: 21.2 });
  assert.equal(pulseVisual.children[1].visible, false);
  disposeRuckusVisual(pulseVisual);
});

test('the late payload motion pass keeps the pressure warning in the native flight plane', () => {
  const core = { ...ruckusEntitySpec('core'), id: 36 };
  Object.assign(core.data.ruckusPose, { charge: 1, countdown: .9 });
  const root = buildRuckusVisual(core);
  root.position.set(11, 0, 14);
  root.rotation.set(.7, .54, -.38);
  const tracker = createOrdnanceMotionTracker();
  tracker.updateOrdnanceMotion(core, root, 1, 1 / 60);
  const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(root.children[1].getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(normal.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-6);
  assert.equal(root.rotation.y, .54);
  assert.deepEqual(root.position.toArray(), [11, 0, 14]);

  const cargoRoot = new THREE.Group();
  tracker.updateOrdnanceMotion({ ...core, id: 37, data: {} }, cargoRoot, 1, 1 / 60);
  assert.ok(Math.abs(cargoRoot.rotation.x) + Math.abs(cargoRoot.rotation.z) > 0, 'ordinary loose cargo still tumbles');
  const bodyRoot = new THREE.Group();
  bodyRoot.rotation.x = .3;
  tracker.updateOrdnanceMotion({ ...ruckusEntitySpec('body'), id: 38 }, bodyRoot, 1, 1 / 60);
  assert.equal(bodyRoot.rotation.x, .3);
  disposeRuckusVisual(root);
});

test('generated manifest routes the four deferred keys to their exact authored GLBs', async () => {
 const {renderRuckusMeshManifest}=await import('../tools/ruckus/meshManifest.mjs');
 const {RUCKUS_MESH_KEYS:keys,RUCKUS_MESH_ASSETS:assets}=await import('../src/render/characters/ruckusMeshData.js');
 const source=await readFile(new URL('../src/render/characters/ruckusMeshData.js',import.meta.url),'utf8');
 assert.equal(source,renderRuckusMeshManifest(keys));
 assert.deepEqual(Object.keys(assets),keys);
 assert.ok(Object.isFrozen(assets));
 assert.doesNotMatch(source,/import\s*\(/,'no JavaScript payload chunks remain');
 for(const key of keys){
  const file=assets[key].split('/').at(-1);
  const bytes=await readFile(new URL(`../assets/characters/ruckus/${file}`,import.meta.url));
  assert.equal(bytes.toString('ascii',0,4),'glTF',key);
 }
 for(const invalid of [[],['body0','body0'],['../body0'],['body-0'],[null]])assert.throws(()=>renderRuckusMeshManifest(invalid),TypeError);
});

test('browser-shaped model import is cold and standalone Crucible skips its unreachable Ceres warm', async () => {
 const {execFileSync}=await import('node:child_process');
 const {fileURLToPath}=await import('node:url');
 const code=`
  import assert from 'node:assert/strict';
  import {readFile} from 'node:fs/promises';
  const cold=await import('./src/render/characters/ruckusModel.js?node-cold-path');
  const {ruckusEntitySpec}=await import('./src/systems/ruckus.js');
  await cold.warmRuckusModel();
  const coldRoot=cold.buildRuckusVisual(ruckusEntitySpec());
  let coldLod;coldRoot.traverse(o=>{if(o.isLOD)coldLod=o;});
  const coldMeshes=[];coldLod.levels[0].object.traverse(o=>{if(o.isMesh)coldMeshes.push(o);});
  globalThis.window={};
  globalThis.document={baseURI:'http://127.0.0.1:8123/index.html'};
  const nativeSetTimeout=globalThis.setTimeout.bind(globalThis);
  let warmSlices=0;
  let fetches=0, failCoreOnce=true;
  globalThis.fetch=async url=>{
   fetches++;
   const pathname=new URL(url).pathname;
   if(pathname.endsWith('/pressure-core.glb')&&failCoreOnce){failCoreOnce=false;return {ok:false,status:503};}
   const file=decodeURIComponent(pathname.split('/').at(-1));
   const bytes=await readFile(new URL('./assets/characters/ruckus/'+file,import.meta.url));
   return {ok:true,status:200,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  };
  globalThis.setTimeout=(fn,ms,...rest)=>{
   if((new Error().stack||'').includes('ruckusModel.js'))warmSlices++;
   return nativeSetTimeout(fn,ms,...rest);
  };
  const m=await import('./src/render/characters/ruckusModel.js?browser-glb-fetch-test');
  await new Promise(resolve=>nativeSetTimeout(resolve,80));
  assert.equal(warmSlices,0,'importing the production model requests no RU-7 payload or template slices');
  assert.equal(m.requiresRuckusWarmForNewGame({crucibleLaunch:true}),false,'standalone Crucible cannot enter Ceres');
  assert.equal(m.requiresRuckusWarmForNewGame({}),true,'ordinary Adventure keeps the pre-flight Ceres readiness gate');
  assert.equal(m.requiresRuckusWarmForNewGame({crucibleLaunch:true,startSectorId:'sector_ceres_belt'}),true,'an explicit Ceres start still warms');
  assert.equal(warmSlices,0,'classification alone does not request RU-7 data');
  assert.equal(fetches,0,'importing the production model makes no asset requests');
  // Advance the clock at each budget check so cooperative yielding is tested on fast hosts too.
  const nativePerformance=globalThis.performance;let fakeNow=0;
  globalThis.performance={now:()=>++fakeNow};
  const ready=m.warmRuckusModel();
  assert.strictEqual(m.warmRuckusModel(),ready,'repeated callers share one warm');
  await assert.rejects(ready,error=>error.message.includes('RU-7 asset fetch failed (503)'), 'a failed binary request rejects the shared warm');
  assert.equal(fetches,4,'the initial warm requests each exact GLB once');
  const retry=m.warmRuckusModel();
  assert.notStrictEqual(retry,ready,'a failed warm clears its memo and can be retried');
  assert.strictEqual(m.warmRuckusModel(),retry,'retry callers share the retry promise');
  await retry;
  assert.equal(fetches,8,'retry requests a complete consistent four-asset set');
  assert.ok(warmSlices>0,'demand warm fully decodes authored templates in bounded tasks');
  globalThis.performance=nativePerformance;
  for(const part of [undefined,'core']){
   const root=m.buildRuckusVisual(ruckusEntitySpec(part));
   assert.equal(root.userData.authoredAssetState,'authored');
   assert.equal(fetches,8,'already warm roots request no more bytes');
   if(part===undefined){
    let lod;root.traverse(o=>{if(o.isLOD)lod=o;});
    const runtimeMeshes=[];
    lod.levels[0].object.traverse(o=>{if(o.isMesh)runtimeMeshes.push(o);});
    const sameArray=(a,b)=>!!a&&!!b&&a.constructor===b.constructor&&a.length===b.length
     &&Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer,b.byteOffset,b.byteLength));
    const sameGeometry=(a,b)=>{
     const aa=a.attributes,bb=b.attributes;
     return Object.keys(aa).length===Object.keys(bb).length&&Object.keys(aa).every(name=>sameArray(aa[name].array,bb[name].array))
      &&((a.index===null&&b.index===null)||(a.index!==null&&b.index!==null&&sameArray(a.index.array,b.index.array)));
    };
    assert.equal(runtimeMeshes.length,coldMeshes.length,'all fetched LOD0 meshes are present');
    for(const authored of coldMeshes)assert.ok(runtimeMeshes.some(runtime=>sameGeometry(runtime.geometry,authored.geometry)),'fetched vertex attributes and triangle indices match the Node-read authored GLB');
   }
   m.disposeRuckusVisual(root);
  }
  const late=await import('./src/render/characters/ruckusModel.js?browser-cold-root');
  const body=late.buildRuckusVisual({...ruckusEntitySpec(),occupantGeneration:3});
  const core=late.buildRuckusVisual({...ruckusEntitySpec('core'),occupantGeneration:4});
  const retired=late.buildRuckusVisual({...ruckusEntitySpec('memorial'),occupantGeneration:5});
  const replaced=late.buildRuckusVisual({...ruckusEntitySpec('memorial'),occupantGeneration:6});
  for(const root of [body,core,retired,replaced]) assert.equal(root.userData.authoredAssetState,'loading');
  assert.equal(fetches,12,'multiple mounted cold roots share one request per GLB');
  retired.userData.releaseAuthoredAssetResidency();
  replaced.userData.presentationOccupantGeneration=7;
  assert.deepEqual(await Promise.all([body,core,retired,replaced].map(root=>root.userData.authoredUpgradePromise)),[true,true,false,false]);
  assert.equal(body.userData.authoredAssetState,'authored');
  assert.equal(core.userData.authoredAssetState,'authored');
  assert.equal(retired.children.length,0);
  assert.equal(replaced.children.length,0);
  assert.equal(fetches,12);
  for(const root of [body,core,retired,replaced]) late.disposeRuckusVisual(root);
  late.clearRuckusModelCache();
  cold.disposeRuckusVisual(coldRoot);
  cold.clearRuckusModelCache();
  m.clearRuckusModelCache();
 `;
 execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:fileURLToPath(new URL('..',import.meta.url)),timeout:30000,stdio:'pipe'});
});
