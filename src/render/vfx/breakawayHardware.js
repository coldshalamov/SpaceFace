// A detachable assembly is removed by shipDamage's critical pose. Keep
// the last *displayed* solid for a short, unpowered ballistic departure.
// No entity, hitbox, loot, mesh traversal or new material on a kill.
import { Matrix4, Mesh, Vector3 } from 'three';
import { BODY_TIER_FRACTIONS } from './bodyHitRead.js';

const CAP=3, SKINS=3;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const point=new Vector3(), rotation=new Matrix4(), transform=new Matrix4();
const axis=new Vector3();

export function breaksFitting(hit,body){
  const max=body?.hullMax,after=hit?.after?.hull,before=hit?.before?.hull;
  // A fatal hit has its own breakup. Its damage pose never hides the fitting.
  return max>0 && after>0 && before>max*BODY_TIER_FRACTIONS[1] && after<=max*BODY_TIER_FRACTIONS[1]
    && (hit.targetGeneration==null || hit.targetGeneration===body.occupantGeneration);
}

function release(row){
  for(let i=0;i<row.count;i++){
    const {mesh,retire}=row.parts[i];
    mesh.geometry.removeEventListener('dispose',retire);
    mesh.material.removeEventListener('dispose',retire);
    mesh.removeFromParent();
    mesh.material=mesh.geometry=null;
  }
  row.count=0;row.body=null;
}

export class BreakawayHardware {
  constructor(){
    this.rows=Array.from({length:CAP},()=>({count:0,parts:[]}));
    this.live=0;
  }
  launch(scene,root,body,now,nx,nz){
    const generation=root?.userData?.presentationOccupantGeneration;
    if(!scene || !root?.visible || !root.parent || !(body?.radius > 0) || !Number.isFinite(now) || !Number.isFinite(nx+nz) || (generation!=null && generation!==body.occupantGeneration))return false;
    const hardware=root.userData.damageParts?.secondary ?? root.userData.hull?.userData?.damageParts?.secondary;
    if(!hardware?.length || this.live>=CAP)return false;
    const row=this.rows.find(r=>!r.count);
    if(!row || this.rows.some(r=>r.count && r.id===body.id && r.generation===body.occupantGeneration))return false;
    const center=root.matrixWorld.elements;
    if(!Number.isFinite(center[12]+center[14]))return false;
    let fitting = null;
    for(const source of hardware){
      if(row.count===SKINS)break;
      if(!source.isMesh||source.isSkinnedMesh||source.isInstancedMesh||!source.geometry
          ||!source.material||source.material.transparent||Array.isArray(source.material)
          ||source.userData?.spacefaceTags?.damageRole==='navLight'||source.name?.includes('HOOK_NAV_'))continue;
      // Opposite ends of a ship cannot tumble as one rigid assembly.
      const key = source.name?.match(/HOOK_SECONDARY_([^_]+)/)?.[1] ?? source;
      if(fitting != null && fitting !== key)continue;
      // The owner may already have switched off the critical leaves. The
      // retained world matrices are still the last real pose at the joint.
      const a=source.matrixWorld.elements;
      if(!Number.isFinite(a[12]+a[13]+a[14])||Math.hypot(a[12]-center[12],a[14]-center[14])>body.radius*2.5)continue;
      if(!row.count){
        fitting=key;
        point.set(0,0,0);
        if(source.geometry.boundingSphere)point.copy(source.geometry.boundingSphere.center);
        point.applyMatrix4(source.matrixWorld);
        row.x=point.x;row.y=point.y;row.z=point.z;
      }
      let part=row.parts[row.count++];
      if(!part){
        const mesh=new Mesh(source.geometry,source.material);
        mesh.matrixAutoUpdate=false;
        mesh.name='SF_LooseFitting';
        mesh.userData.borrowedGeometryMaterial=true;
        // A source can be evicted before its loose part cools. Let the
        // existing owner dispose it once and return this slot immediately.
        const retire=()=>{if(row.count){release(row);this.live--;}};
        part=row.parts[row.count-1]={mesh,base:new Matrix4(),retire};
      }
      part.mesh.geometry=source.geometry;part.mesh.material=source.material;
      source.geometry.addEventListener('dispose',part.retire);
      source.material.addEventListener('dispose',part.retire);
      part.mesh.matrix.copy(source.matrixWorld);part.mesh.matrixWorldNeedsUpdate=true;
      part.base.copy(source.matrixWorld);
      part.base.elements[12]-=row.x;part.base.elements[13]-=row.y;part.base.elements[14]-=row.z;
      scene.add(part.mesh);
    }
    if(!row.count)return false;
    const rx=row.x-center[12],rz=row.z-center[14],spin=body.angVel||0;
    const norm=Math.hypot(rx,rz);
    const x=norm>.1?rx/norm:nx,z=norm>.1?rz/norm:nz;
    const push=clamp(body.radius*1.12,6,28);
    row.vx=(body.vel?.x||0)-spin*rz+(x*.78+nx*.22)*push;
    row.vy=(body.vel?.y||0)+push*.28;
    row.vz=(body.vel?.z||0)+spin*rx+(z*.78+nz*.22)*push;
    row.spin=clamp(44/(body.radius+3),.65,4.4)-spin*.48;
    row.ax=-z;row.az=x;
    row.id=body.id;row.generation=body.occupantGeneration;
    row.body=body;
    row.born=now;row.life=clamp(.75+body.radius*.033,.85,1.95);
    this.live++;
    return true;
  }
  update(now){
    for(const row of this.rows){
      if(!row.count)continue;
      const t=now-row.born;
      // A repair can restore the actual assembly before this flight
      // completes. Don't show two copies of the same wingtip.
      const restored=row.body?.occupantGeneration===row.generation && row.body?.id===row.id
        && row.body.alive && row.body.hull>row.body.hullMax*BODY_TIER_FRACTIONS[1];
      if(t<0||t>=row.life||restored){release(row);this.live--;continue;}
      const tail=clamp((row.life-t)/.29,0,1);
      axis.set(row.ax,.62,row.az).normalize();
      rotation.makeRotationAxis(axis,row.spin*t);
      point.setScalar(tail*tail*(3-2*tail));
      transform.copy(rotation).scale(point).setPosition(row.x+t*row.vx,row.y+t*row.vy,row.z+t*row.vz);
      for(let i=0;i<row.count;i++){
        const part=row.parts[i];
        part.mesh.matrix.multiplyMatrices(transform,part.base);
        part.mesh.matrixWorldNeedsUpdate=true;
      }
    }
  }
  reproject(dx,dz){
    for(const row of this.rows)if(row.count){
      row.x+=dx;row.z+=dz;
      for(let i=0;i<row.count;i++){
        const mesh=row.parts[i].mesh;
        mesh.matrix.elements[12]+=dx;mesh.matrix.elements[14]+=dz;mesh.matrixWorldNeedsUpdate=true;
      }
    }
  }
  clear(){for(const row of this.rows)release(row);this.live=0;}
}
