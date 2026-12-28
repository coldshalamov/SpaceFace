import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadPackagedForgePlace } from './helpers/packagedPlace.mjs';
import { TALLY_THREE } from '../src/data/tallyThree.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

// Track a drawn triangle vertex, so a moving pivot with no visible geometry fails.
function armVertex(arm) {
 let mesh;
 arm.traverseVisible(node => {
   if (!mesh && node.isMesh && node.material.visible && node.geometry.attributes.position?.count) mesh = node;
 });
 assert.ok(mesh, 'a visible arm mesh is mounted under the instrument pivot');
 const { index, attributes } = mesh.geometry;
 const vertex = new THREE.Vector3().fromBufferAttribute(attributes.position, index ? index.getX(0) : 0);
 return () => mesh.localToWorld(vertex.clone());
}
test('actual packaged assessor mounts once at source origin and passes live state to its claim instruments',async()=>{
 const {buildAuthoredPlaceProp,upgradeAuthoredPlaceBoundaryForProbe,resolvePlaceFileForEntity}=await import('../src/render/partsLibrary.js');
 const pkg=await loadPackagedForgePlace('tally-three', 'place_tally_three'),scene=new THREE.Scene(),e={id:951,occupantGeneration:3,alive:true,type:'ship',radius:11.42,hull:100,data:{role:'claim_assessor',worldRecordId:TALLY_THREE.assessorId,placeId:'place_tally_three',archetypeGlb:'place_tally_three',tallyThree:{phase:'patrol',tick:0}}};
 let composed=0;const factory=installVisualOverrides({build:()=>new THREE.Group()},{directAuthoredMount:true,releaseMode:true,authoredPlaceBuilder:(entity,options)=>{composed++;return buildAuthoredPlaceProp(entity,options);}});
 const boundary=factory.build(e);e.mesh=boundary;scene.add(boundary);
 const state={entities:new Map([[e.id,e]]),entityList:[e],world:{currentSectorId:TALLY_THREE.sectorId},render:{scene},salvage:{sources:{[TALLY_THREE.sourceKey]:{}}}};
 try{assert.equal(composed,1);assert.equal(resolvePlaceFileForEntity(e),'places/place_tally_three.glb');
 const fallback=boundary.children[0];assert.equal(await upgradeAuthoredPlaceBoundaryForProbe(boundary,fallback,e,'places/place_tally_three.glb',{},scene,{releaseMode:true,loadAuthoredPart:async()=>pkg.record,prepareAuthoredPipelines:async()=>({skipped:false})}),true);
 const root=boundary.userData.authoredRoot||boundary.children.find(n=>n.userData.tallyThreeAuthoredSource);assert(root,'canonical source stamp is present');
 assert.equal(root.userData.authoredWorldScale,1);assert.equal(root.userData.tallyThreeAuthoredSource.assetId,'SF_PLACE_TALLY_3');
 const arm=root.getObjectByName('MOTION_TALLY_ARM_LEFT');assert(arm);boundary.userData.updateAuthoredMotion(e,1,{},state);const rest=arm.quaternion.clone();
 const sampleArm = armVertex(arm), parked = sampleArm();
 e.data.tallyThree={phase:'assess',tick:1};boundary.userData.updateAuthoredMotion(e,2,{},state);boundary.userData.updateAuthoredMotion(e,3,{},state);
 assert(arm.quaternion.angleTo(rest)>.4,'real state reaches the driver through the published place boundary');
 assert.ok(sampleArm().distanceTo(parked) > 0.01, 'assessment moves the visible arm geometry');
 scene.remove(boundary);boundary.userData.updateAuthoredMotion(e,4,{},state);assert(arm.quaternion.angleTo(rest)<1e-6,'detached picture retires instrument motion');
 assert.ok(sampleArm().distanceTo(parked) < 1e-6, 'the detached arm geometry returns to rest');
 }finally{boundary.userData.dispose?.();pkg.loader.dispose();}
});
