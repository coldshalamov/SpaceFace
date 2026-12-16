import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { load } from './flight-start-support.mjs';
const { prepareStartupGeometryResidency } = await load('04-residency-program','src/render/residencyManager.js');
import { installShaderLinkReporter } from '../src/render/shaderLinkReporter.js';
import { STOCK_PROGRAM_DEFINE } from '../src/render/programTable.js';
const { beginScenePipelineReadinessBatch, precompileFlightTable, prepareFlightPrograms } = await load('04-residency-program','src/render/pipelineReadiness.js');
function fixture(result={contextLost:false}) {
 let target=null,draws=0,compiles=0,active=true;const saved={name:'presented'};target=saved;
 const renderer={autoClear:true,xr:{enabled:true},shadowMap:{autoUpdate:true,needsUpdate:true},info:{memory:{geometries:0}},getRenderTarget:()=>target,setRenderTarget:v=>{target=v;},
  compileAsync:async(scene)=>{compiles++;assert.equal(target?.texture?.name,'SF_StartupGeometryResidencyTarget');await Promise.resolve();assert.equal(target,saved,'target restored while compile promise waits');assert.equal(renderer.xr.enabled,true);return result;},
  render(scene){assert.ok(compiles>0,'first raw/instanced residency draw must already be linked');assert.notEqual(target,saved);draws++;},
 };
 return {renderer,saved,get draws(){return draws;},get compiles(){return compiles;},get target(){return target;},isActive:()=>active,cancel:()=>{active=false;}};
}
test('raw and instanced private variants compile before drawing and restore presented state during every wait',async()=>{
 const f=fixture();const root=new THREE.Group();root.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()),new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),2));
 const out=await prepareStartupGeometryResidency(f.renderer,root,{yieldToMain:async()=>assert.equal(f.target,f.saved),paceQueue:async()=>{},maxDrawables:1});
 assert.ok(f.compiles>0);assert.ok(f.draws>0);assert.equal(out.skipped,false);assert.equal(f.target,f.saved);
 root.traverse(o=>{if(o.geometry)assert.equal(o.geometry.userData.spacefaceGpuResident,true);});
});
for(const result of [{contextLost:true},{readinessTimedOut:true}])test(`failed readiness never stamps geometry (${JSON.stringify(result)})`,async()=>{
 const f=fixture(result),mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
 await assert.rejects(prepareStartupGeometryResidency(f.renderer,mesh,{yieldToMain:async()=>{},paceQueue:async()=>{}}),/Residency program was not ready/);
 assert.equal(f.draws,0);assert.notEqual(mesh.geometry.userData.spacefaceGpuResident,true);assert.equal(f.target,f.saved);
});
test('supersession after readiness refuses upload and releases proxies',async()=>{
 const f=fixture(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());f.cancel();
 await assert.rejects(prepareStartupGeometryResidency(f.renderer,mesh,{isActive:f.isActive,yieldToMain:async()=>{},paceQueue:async()=>{}}),/Residency program/);
 assert.equal(f.draws,0);assert.equal(f.target,f.saved);assert.notEqual(mesh.geometry.userData.spacefaceGpuResident,true);
});
test('real readiness path does not join an open cook batch that has not drained',{timeout:5000},async()=>{
 const f=fixture(),props=new WeakMap(),variants=new Set(),listeners=new Map();
 const gl={isContextLost:()=>false};
 f.renderer.getContext=()=>gl;f.renderer.domElement={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
 f.renderer.extensions={get:()=>({})};f.renderer.properties={get:mat=>props.get(mat)||{}};
 f.renderer.compile=(scene)=>{
  assert.notEqual(f.target,f.saved);const materials=new Set();scene.traverse(o=>{if(!o.material)return;variants.add(o.isInstancedMesh?'instanced':'raw');materials.add(o.material);props.set(o.material,{currentProgram:{program:{},isReady:()=>true}});});return materials;
 };
 f.renderer.render=()=>{assert.equal(listeners.size,0);};
 const batch=beginScenePipelineReadinessBatch(f.renderer),root=new THREE.Group();
 root.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()),new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),2));
 try {
  // Private readiness uses the shared timer. The open cook batch is never drained.
  const out=await prepareStartupGeometryResidency(f.renderer,root,{yieldToMain:async()=>{},paceQueue:async()=>{}});
  assert.equal(out.skipped,false);
  assert.deepEqual([...variants].sort(),['instanced','raw']);
  assert.equal(f.target,f.saved);
 } finally {batch.close();}
});

test('a completed but failed flight link is replaced on its target before the first stock use', async t => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(mesh);
  let target = 'presented', polls = 0;
  const events = [];
  const canvas = new EventTarget();
  const gl = {
    canvas, LINK_STATUS: 0x8b82, isContextLost: () => false,
    getExtension: () => ({ COMPLETION_STATUS_KHR: 0x91b1 }),
    getProgramParameter(handle, key) {
      assert.equal(target, 'presented');
      if (key !== this.LINK_STATUS) return !handle.stock || ++polls > 1;
      events.push(handle.stock ? 'stock verified' : 'shared failed');
      return handle.stock;
    },
  };
  const renderer = {
    debug: {}, domElement: canvas, info: { programs: [] }, properties: new WeakMap(),
    getContext: () => gl, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    spacefaceProgramFactory: { declaredPrograms: () => [] },
    compile(view, camera, lights, selected) {
      assert.equal(target, 'HDR');
      assert.equal(lights, scene);
      view.traverse(draw => {
        assert.equal(draw, mesh);
        const stock = draw.material.defines?.[STOCK_PROGRAM_DEFINE] !== undefined;
        events.push(stock ? 'stock bound' : 'shared bound');
        const program = {
          program: { stock }, getAttributes() {},
          getUniforms() { events.push(stock ? 'stock reflected' : 'failed program used'); },
        };
        this.info.programs.push(program);
        this.properties.set(draw.material, { currentProgram: program });
        selected.add(program);
      });
    },
    sfAbandonDeadProgram(program) {
      events.push('retired');
      this.info.programs.splice(this.info.programs.indexOf(program), 1);
      program.program = undefined;
    },
  };
  renderer.compile.collectsPrograms = true;
  t.mock.method(console, 'warn', () => {});
  installShaderLinkReporter(renderer, { report() { events.push('reported'); } });
  await precompileFlightTable(renderer, {});
  const result = await prepareFlightPrograms(renderer, 'HDR', {}, scene, [scene]);
  assert.equal(result.fallbacks, 1);
  assert.equal(target, 'presented');
  assert.equal(polls, 2);
  assert.deepEqual(events, [
    'shared bound', 'shared failed', 'reported', 'retired', 'stock bound', 'stock verified', 'stock reflected',
  ]);
});
