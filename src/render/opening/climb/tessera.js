import * as T from 'three';
import { tessera as loadShip } from '../tessera.js';
import { at,mesh } from '../well/kit.js';

export async function tessera(root,kit) {
  const ship=at(root,new T.Group());
  const model=await loadShip();
  // A single shot within 85 m. Avoid a late LOD switch during ignition.
  at(ship,model.tiers[0]);
  const plugs=[];
  ship.traverse(m=>{
    if(m.name.endsWith('_cork') || m.name.endsWith('_lamp') || m.name.endsWith('_pendulum')) plugs.push(m);
  });
  const port=at(ship,new T.Group(),-1.5,1.2,-4.35);
  const box=(parent,material,w,h,d,x,y,z)=>mesh(parent,new T.BoxGeometry(w,h,d),material,x,y,z);
  const green=kit.trim.clone();
  green.color.setHex(0x48835d);
  box(port,kit.dark,4,2.6,3.3,0,0,0);
  const door=box(port,green,3.7,.32,2.55,-.25,1.24,-.4);
  const axle=mesh(port,new T.CylinderGeometry(.82,.82,2.8,12),kit.yellow,2.3,1,0);
  axle.rotation.x=Math.PI/2;
  const lights=at(ship,new T.InstancedMesh(new T.SphereGeometry(.29,8,5),kit.amber,5));
  const pose=new T.Matrix4();
  for(let i=0;i<5;i++) lights.setMatrixAt(i,pose.makeTranslation(6,3.15,(i-2)*.79));
  const nose=at(ship,new T.Group());
  for(const side of [-1,1]) box(nose,kit.white,.58,.44,.88,12,1.2,side*1.4);
  const motes=at(port,new T.InstancedMesh(new T.IcosahedronGeometry(.15,1),
    new T.MeshBasicMaterial({color:new T.Color(.1,1,4)}),12));
  motes.frustumCulled=false;
  const rings=[0,1].map(()=>mesh(ship,new T.TorusGeometry(1,.24,8,32),
    new T.MeshBasicMaterial({color:0xa0785d,transparent:true,depthWrite:false})));
  const frost=mesh(port,new T.IcosahedronGeometry(3.4,1),
    new T.MeshBasicMaterial({color:0xdcf4ff,transparent:true,depthWrite:false}));
  const draw=(s,p,now)=>{
    ship.visible=s?.portX!=null;
    if(!ship.visible) return;
    ship.rotation.y=s.docked ? -p.rot : Math.PI/2;
    ship.position.set(s.portX+4.35,0,s.portZ-1.5);
    if(s.docked) ship.position.copy(p.pos);
    const age=now-(s.docked??now);
    const crush=s.docked ? T.MathUtils.smoothstep(age,0,.17) : 0;
    door.rotation.z=.84*(1-crush);
    door.position.y=1.24+crush*.55;
    door.scale.x=1-.7*crush;
    door.position.x=-.25+crush*1.4;
    frost.visible=!!s.docked && age<.13;
    frost.material.opacity=.8*(1-crush);
    model.pose(!!s.ignition,.53*Math.sin(age*4)*Math.exp(-age*.12)+.09*Math.sin(now));
    for(const m of plugs) m.visible=!!s.docked;
    door.visible=!s.docked || age<.2;
    axle.rotation.y=s.drill ? age*14 : 0;
    lights.count=s.cough ? Math.min(5,1+Math.floor((now-s.cough)*5)) : 0;
    nose.visible=now-s.horn<.48;
    motes.visible=!!s.docked;
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6+(s.drill?now*5:now);
      const lean=s.misses>=2 ? .75 : 1.3;
      motes.setMatrixAt(i,pose.makeTranslation(2.3+lean*Math.sin(a),1+lean*Math.cos(a),i*.19-1));
    }
    rings.forEach((ring,i)=>{
      const t=now-s.cough-.64*i;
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
