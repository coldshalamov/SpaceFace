import * as T from 'three';
import { runner } from './rail.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gateLamps } from '../gateParts.js';
import { chaseLights } from './chase.js';
import { tessera as loadShip } from '../tessera.js';
import { at,mesh } from '../well/kit.js';

// Cut a single fitting from the centre of the five-lamp casting. Keep its
// cage, lens and wire separate so the glass still sorts after the steel.
function navigation(ship,bank) {
  const tips=at(ship,new T.Group());
  const horn=at(ship,new T.Group());
  for(const mesh of bank.children[0].children) {
    const g=mesh.geometry;
    const ids=[];
    const p=g.attributes.position;
    for(let i=0;i<(g.index?.count??p.count);i+=3) {
      const a=g.index ? g.index.getX(i) : i;
      if(Math.abs(p.getX(a))<1.45) ids.push(a,g.index?g.index.getX(i+1):i+1,g.index?g.index.getX(i+2):i+2);
    }
    const source=g.clone().setIndex(ids);
    const lamp=source.toNonIndexed();
    source.dispose();
    const {color}=lamp.attributes;
    const glass=mesh.name==='lens', wire=mesh.name==='wicks';
    const pair=(group,x,y,width,size)=>{
      const copies=[-1,1].map(side=>{
        const copy=lamp.clone();
        if(glass || wire) for(let j=0;j<color.count;j++){
          copy.attributes.color.setXYZ(j,1,side<0 ? .025:.89,side<0 ? .009:.72);
          copy.attributes.finishData.setXYZ(j,.32,glass ? .39:1,glass ? .84:5);
        }
        return copy.scale(size,size,size).rotateX(-Math.PI/2+side*.55).translate(x,y,side*width);
      });
      const part=at(group,new T.Mesh(mergeGeometries(copies),mesh.material));
      part.renderOrder=mesh.renderOrder;
      for(const copy of copies) copy.dispose();
    };
    pair(tips,-9.2,.75,6.3,.146);
    pair(horn,12,1.2,1.4,.24);
    lamp.dispose();
  }
  return {tips,horn};
}

export async function tessera(root,kit,drone) {
  const ship=at(root,new T.Group());
  const gate=at(root,new T.Group());
  const rim=kit.trim.clone();
  rim.color.setHex(0x245487);
  const arch=mesh(gate,new T.TorusGeometry(25,3,12,120),rim,-16,0,0);
  const run=chaseLights(arch,kit);
  const rail=at(gate,new T.Group());
  const model=await loadShip();
  // A single shot within 85 m. Avoid a late LOD switch during ignition.
  at(ship,model.tiers[0]);
  const plugs=[];
  ship.traverse(m=>{
    if(m.name.endsWith('_cork') || m.name.endsWith('_lamp') || m.name.endsWith('_pendulum')) plugs.push(m);
  });
  // Share the flight geometry and state. The Well still owns their disposal.
  const seated=at(ship,drone.root.clone(),-1.54,1.43,-5.68);
  seated.rotation.y=-Math.PI/2;
  seated.visible=false;
  const port=at(ship,new T.Group(),-1.5,1.2,-4.35);
  const box=(parent,material,w,h,d,x,y,z)=>mesh(parent,new T.BoxGeometry(w,h,d),material,x,y,z);
  const buckle=runner(rail,kit);
  const green=kit.trim.clone();
  green.color.setHex(0x48835d);
  box(port,kit.dark,4,2.6,3.3,0,0,0);
  const door=box(port,green,3.7,.32,2.55,-.25,1.24,-.4);
  const axle=mesh(port,new T.CylinderGeometry(.82,.82,2.8,12),kit.yellow,2.3,1,0);
  axle.rotation.x=Math.PI/2;
  const bank=at(ship,new T.Group(),5.3,2.28,-1.03);
  bank.rotation.x=-1.87;
  bank.scale.setScalar(.29);
  const strike=await gateLamps(bank);
  bank.children[0].position.set(0,0,0);
  box(bank,kit.trim,15.1,2.9,1.3,0,0,-.87);
  const pose=new T.Matrix4();
  const reflection=new T.Vector3();
  const clamps=[-1,1].map(side=>{
    const arm=at(port,new T.Group(),side*1.45,1.31,-1.42);
    box(arm,kit.yellow,.37,.42,1.55,0,.06,.61);
    box(arm,kit.trim,.49,.53,.43,0,-.18,1.29);
    return arm;
  });
  const blades=[-1,1].map(side=>box(ship,green,2.9,.32,1.14,-11.8,1.94,side*3.2));
  const {tips,horn}=navigation(ship,bank);
  const oldTips=model.tiers[0].children.filter(m=>m.name.includes('HOOK_NAV'));
  const motes=at(port,new T.InstancedMesh(new T.IcosahedronGeometry(.15,1),
    new T.MeshBasicMaterial({color:new T.Color(.1,1,4)}),12));
  motes.frustumCulled=false;
  const rings=[0,1].map(()=>mesh(ship,new T.TorusGeometry(1,.24,8,32),
    new T.MeshBasicMaterial({color:0xa0785d,transparent:true,depthWrite:false})));
  const frost=mesh(port,new T.IcosahedronGeometry(3.4,1),
    new T.MeshBasicMaterial({color:0xdcf4ff,transparent:true,depthWrite:false}));
  const draw=(s,p,now,light,spill)=>{
    gate.visible=!!s?.runner;
    if(gate.visible) {
      run(s,now,light);
      const r=s.runner;
      gate.position.set(r.x,r.y,r.z);
      const t=now-s.graze;
      buckle(s.graze ? t : -1);
      if(s.graze) {
        const f=T.MathUtils.smoothstep(t,0,.38);
        rail.rotation.set(f*.41,f*1.12,-f*.34);
        rail.position.set((p.pos.x+8-r.x)*f,1.5*f,p.pos.z-11-r.z);
      }
    }
    ship.visible=s?.portX!=null;
    if(!ship.visible) return;
    ship.rotation.y=s.docked ? -p.rot : Math.PI/2;
    ship.position.set(s.portX+4.35,0,s.portZ-1.5);
    if(s.docked) ship.position.copy(p.pos);
    if(s.ignition) ship.rotation.x=.18*Math.sin((now-s.ignition)*4)+(s.graze ? .28:0);
    const age=now-(s.docked??now);
    const shake=Math.max(0,now-(s.shake??now));
    if(!s.ignition) ship.rotation.x=.095*Math.sin(32*shake)*Math.exp(-shake*2.7);
    for(const blade of blades) blade.rotation.y=.62*(s.rudder??0);
    clamps.forEach((arm,i)=>{
      arm.visible=!!s.docked;
      arm.rotation.x=-1.38*(1-T.MathUtils.smoothstep(age,.26+.67*i,.51+.67*i));
    });
    const crush=s.docked ? T.MathUtils.smoothstep(age,0,.17) : 0;
    seated.visible=!!s.docked;
    seated.position.z=-5.68-.59*(1-crush);
    if(s.docked) drone.condition(1-T.MathUtils.smoothstep(age,.5,2.18),true);
    door.rotation.z=.84*(1-crush);
    door.position.y=1.24+crush*.55;
    door.scale.x=1-.7*crush;
    door.position.x=-.25+crush*1.4;
    frost.visible=!!s.docked && age<.13;
    frost.material.opacity=.8*(1-crush);
    model.pose(!!s.ignition,.53*Math.sin(age*4)*Math.exp(-age*.12)+.09*Math.sin(now));
    for(const m of plugs) m.visible=!!s.docked && (!m.name.endsWith('_lamp') || age<2.18);
    door.visible=!s.docked || age<.2;
    axle.rotation.y=s.drill ? age*14 : 0;
    const lit=Math.min(5,Math.max(0,Math.floor((age-2.15)*2.6)));
    strike(lit,now);
    if(lit) {
      bank.updateWorldMatrix(true,false);
      reflection.set((lit-3)*3,0,0);
      spill.target.position.copy(bank.localToWorld(reflection));
      spill.position.copy(reflection);
      spill.position.y+=1.7;
      spill.position.z+=.72;
      spill.angle=.86;
      spill.color.setHex(0xffb550);
      spill.intensity=9;
    }
    for(const m of oldTips) m.visible=false;
    tips.visible=!!s.ignition;
    horn.visible=now-s.horn<.48;
    motes.visible=!!s.docked;
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6+(s.drill?now*5:now);
      const lean=s.misses>=2 ? .75 : 1.3;
      motes.setMatrixAt(i,pose.makeTranslation(2.3+lean*Math.sin(a),1+lean*Math.cos(a),i*.19-1));
    }
    motes.instanceMatrix.needsUpdate=true;
    rings.forEach((ring,i)=>{
      const t=now-(i?s.shake:s.cough);
      ring.visible=t>=0 && t<1.8;
      if(!ring.visible) return;
      ring.rotation.y=Math.PI/2;
      ring.position.set(-14-6*t,.8+t,0);
      ring.scale.setScalar(1+2*t);
      ring.material.opacity=.8-.44*t;
    });
  };
  return Object.assign(draw,{dispose(){model.root.add(model.tiers[0]);model.dispose();}});
}
