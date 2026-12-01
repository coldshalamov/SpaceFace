// Fire Brazier presentation. The hazard owner supplies every wake point and status receipt.
// This module retains drawing resources only; entity and combat state remain read-only.
import * as THREE from 'three';
import { FIRE_BRAZIER } from '../../data/hazardTotems.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from '../sharedMaterialRoles.js';
import { installIllustratedSurface, canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';

const TAU=Math.PI*2;
const roots=new Map(), wakes=new Map();
let resources=null, boundBus=null, unsubs=[];

function flameTexture(){
  const width=32,height=64,data=new Uint8Array(width*height*4);
  const base=new THREE.Color(FIRE_BRAZIER.look.flameBaseColor),tip=new THREE.Color(FIRE_BRAZIER.look.flameTipColor);
  const color=new THREE.Color();
  for(let y=0;y<height;y++){
    const t=y/(height-1),halfWidth=.44*Math.pow(1-t,.72)+.012;
    const bend=.075*Math.sin(t*Math.PI*1.4)*t;
    color.copy(base).lerp(tip,t).convertLinearToSRGB();
    for(let x=0;x<width;x++){
      const u=(x+.5)/width-.5-bend,edge=Math.max(0,Math.min(1,(halfWidth-Math.abs(u))/.07));
      const offset=(y*width+x)*4;
      data[offset]=Math.round(color.r*255);data[offset+1]=Math.round(color.g*255);data[offset+2]=Math.round(color.b*255);
      data[offset+3]=Math.round(255*edge*Math.min(1,t*12)*Math.min(1,(1-t)*14));
    }
  }
  const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat);
  texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearFilter;
  texture.needsUpdate=true;return texture;
}

function shared(){
  if(resources)return resources;
  const steel=new THREE.MeshStandardMaterial({color:FIRE_BRAZIER.look.bodyColor,roughness:.72,metalness:.65});
  const rim=new THREE.MeshStandardMaterial({color:FIRE_BRAZIER.look.bodyColor,roughness:.45,metalness:.55,
    emissive:FIRE_BRAZIER.look.rimColor,emissiveIntensity:1.8});
  for(const material of [steel,rim]){
    stampSharedMaterialRole(material,SHARED_MATERIAL_ROLE.HULL);installIllustratedSurface(material);
  }
  const flame=new THREE.MeshBasicMaterial({color:0xffffff,vertexColors:true,transparent:true,opacity:.86,
    blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,fog:false});
  const cone=new THREE.ConeGeometry(1,1,12,4,true);
  const colors=new Float32Array(cone.attributes.position.count*3);
  const base=new THREE.Color(FIRE_BRAZIER.look.flameBaseColor),tip=new THREE.Color(FIRE_BRAZIER.look.flameTipColor),color=new THREE.Color();
  for(let i=0;i<cone.attributes.position.count;i++){
    color.copy(base).lerp(tip,cone.attributes.position.getY(i)+.5);color.toArray(colors,i*3);
  }
  cone.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const wakeMaterial=new THREE.MeshBasicMaterial({map:flameTexture(),transparent:true,depthWrite:false,
    blending:THREE.AdditiveBlending,side:THREE.DoubleSide,toneMapped:false,fog:false});
  resources={steel,rim,flame,cone,wakeMaterial,drum:new THREE.CylinderGeometry(1,1,1,32),
    lip:new THREE.TorusGeometry(.94,.06,8,40),wakeQuad:new THREE.PlaneGeometry(11,14)};
  return resources;
}

/** Called by both the factory facade and the standalone effects lab. No GPU is required. */
export function buildFireBrazierVisual(entity){
  const s=shared(),radius=FIRE_BRAZIER.radius,root=new THREE.Group();
  root.name='HazardFireBrazier';
  const foot=-.92*radius,top=.5*radius,height=top-foot;
  const drum=new THREE.Mesh(s.drum,s.steel);drum.name='brazier-drum';
  drum.scale.set(radius,height,radius);drum.position.y=(foot+top)/2;drum.castShadow=true;drum.receiveShadow=true;root.add(drum);
  const rim=new THREE.Mesh(s.lip,s.rim);rim.name='brazier-emissive-rim';rim.scale.setScalar(radius);
  rim.rotation.x=-Math.PI/2;rim.position.y=top;root.add(rim);
  const cones=[];
  for(let i=0;i<FIRE_BRAZIER.look.flameCount;i++){
    const cone=new THREE.Mesh(s.cone,s.flame);cone.name=`brazier-flame-${i}`;
    const size=i===0?9:i===1?7.5:6.5,flameHeight=i===0?30:i===1?23:27;
    const angle=i*TAU/3;cone.position.set(Math.cos(angle)*7,top+flameHeight/2,Math.sin(angle)*7);
    cone.scale.set(size,flameHeight,size);cone.renderOrder=6;root.add(cone);
    cones.push({mesh:cone,radius:size,height:flameHeight,phase:i*2.1,
      hz:FIRE_BRAZIER.look.flickerMinHz+i*(FIRE_BRAZIER.look.flickerMaxHz-FIRE_BRAZIER.look.flickerMinHz)/2});
  }
  root.userData.kind='prop';root.userData.hazardTotem='fire';
  root.userData.generatedVisualProducer='visual-factory-procedural';
  root.userData.hazardFire={entityId:entity.id,radius,foot,top,cones,mode:'dormant'};
  root.userData.disposeOwned=()=>{
    if(roots.get(entity.id)===root)roots.delete(entity.id);
    const wake=wakes.get(entity.id);if(wake){releaseWake(wake);wakes.delete(entity.id);}
  };
  canonicalizeObjectSurfaceProgramKeys(root);roots.set(entity.id,root);return root;
}

/** Warm all four new material/program families through the existing retained warm path. */
export function createFireHazardPrewarmGroup(){
  const s=shared(),group=new THREE.Group();group.name='SF_Precompile_FireBrazier';
  for(const [geometry,material] of [[s.drum,s.steel],[s.lip,s.rim],[s.cone,s.flame],[s.wakeQuad,s.wakeMaterial]]){
    const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;
    mesh.userData.precompileBorrowedResources=true;mesh.userData.borrowedGeometryMaterial=true;
    if(material===s.steel){mesh.castShadow=true;mesh.receiveShadow=true;}
    group.add(mesh);
  }
  canonicalizeObjectSurfaceProgramKeys(group);return group;
}

function releaseWake(wake){
  wake.root?.removeFromParent();
  for(const quad of wake.quads||[])quad.material.dispose();
}
function bind(bus){
  if(!bus||bus===boundBus)return;
  for(const off of unsubs)if(typeof off==='function')off();
  unsubs=[];boundBus=bus;
  unsubs.push(bus.on('hazard:fireWake',payload=>{
    if(payload?.kind!=='fire'||payload.entityId==null||!Array.isArray(payload.points))return;
    let wake=wakes.get(payload.entityId);
    if(!wake){wake={points:[],root:null,quads:null};wakes.set(payload.entityId,wake);}
    wake.points=payload.points.slice(-FIRE_BRAZIER.charged.pointLimit)
      .filter(point=>Number.isFinite(point.x)&&Number.isFinite(point.z)&&Number.isFinite(point.tick))
      .map(point=>({x:point.x,z:point.z,tick:point.tick}));
  }));
  unsubs.push(bus.on('hazard:totemMode',payload=>{
    if(payload?.kind!=='fire')return;
    const fire=roots.get(payload.coilId)?.userData.hazardFire;
    if(fire)fire.mode=payload.mode==='charged'?'charged':'dormant';
  }));
  const reset=()=>{
    for(const wake of wakes.values()){wake.points.length=0;if(wake.root)wake.root.visible=false;}
    for(const root of roots.values())root.userData.hazardFire.mode='dormant';
  };
  unsubs.push(bus.on('game:started',reset));unsubs.push(bus.on('save:loaded',reset));
}

function ensureWake(wake,scene){
  if(!wake.root){
    const s=shared();wake.root=new THREE.Group();wake.root.name='hazard-fire-wake';wake.quads=[];
    for(let i=0;i<FIRE_BRAZIER.charged.pointLimit;i++){
      const mesh=new THREE.Mesh(s.wakeQuad,s.wakeMaterial.clone());mesh.name=`brazier-wake-${i}`;
      mesh.rotation.x=-Math.PI/6;mesh.frustumCulled=false;mesh.renderOrder=5;
      wake.root.add(mesh);wake.quads.push(mesh);
    }
  }
  if(wake.root.parent!==scene){wake.root.removeFromParent();scene.add(wake.root);}
}

export function updateFireBrazierVisuals(host,simNow,dt,a11y){
  if(!host?.scene)return;bind(host.bus);
  const now=Number.isFinite(simNow)?simNow:0,tick=Number.isInteger(host.state?.tick)?host.state.tick:Math.floor(now*60);
  const reduced=!!(a11y?.reducedMotion||a11y?.motionReduce||a11y?.reducedFlash||a11y?.flashReduce);
  for(const root of roots.values()){
    if(!root.parent||!root.visible)continue;
    const body=root.userData.hazardFire;
    for(const cone of body.cones){
      const flicker=reduced?0:Math.sin(now*TAU*cone.hz+cone.phase+Number(body.entityId||0)*.37);
      const height=cone.height*(1+.12*flicker),width=cone.radius*(1-.06*flicker);
      cone.mesh.scale.set(width,height,width);cone.mesh.position.y=body.top+height/2;
    }
  }
  const ox=Number(host._frameMembrane?.origin?.x)||0,oz=Number(host._frameMembrane?.origin?.z)||0;
  for(const wake of wakes.values()){
    if(!wake.points.length){if(wake.root)wake.root.visible=false;continue;}
    ensureWake(wake,host.scene);wake.root.position.set(-ox,0,-oz);
    let live=0;
    for(let i=0;i<wake.quads.length;i++){
      const quad=wake.quads[i],point=wake.points[i],age=point?Math.max(0,tick-point.tick):Infinity;
      quad.visible=age<FIRE_BRAZIER.charged.pointLifetimeTicks;
      if(!quad.visible)continue;
      live++;quad.position.set(point.x,FOUNDRY_FLOOR_TOP_Y+7,point.z);
      quad.material.opacity=(1-age/FIRE_BRAZIER.charged.pointLifetimeTicks)*(reduced?.6:.9);
    }
    wake.root.visible=live>0;
  }
}

export function fireBrazierVisualDiagnostics(){
  let points=0;for(const wake of wakes.values())for(const quad of wake.quads||[])if(quad.visible&&wake.root.visible)points++;
  return {braziers:roots.size,wakePoints:points};
}
