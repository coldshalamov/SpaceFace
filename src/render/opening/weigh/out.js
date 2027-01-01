import * as T from 'three';
import { at } from '../well/kit.js';
import { morningTin } from '../cabinet/rackDrones.js';
import { stallParts } from '../stallParts.js';

const {smoothstep,clamp}=T.MathUtils;
export async function returnNine(scene,kit,site,drawer) {
  const n=site.nine, p=site.pilot;
  const root=at(scene,new T.Group());
  const s=await stallParts(kit);
  const pose=new T.Object3D(), tint=new T.Color();
  const batches=[];
  function batch(g,m,count) {
    const mesh=at(root,new T.InstancedMesh(g,m,count));
    mesh.frustumCulled=false;
    mesh.setColorAt(0,tint);
    batches.push(mesh);
    return mesh;
  }
  function put(mesh,x,y,z,color=0xffffff,size=1,rx=0,ry=0,rz=0) {
    pose.position.set(x,y,z);
    pose.rotation.set(rx,ry,rz,'YXZ');
    pose.scale.setScalar(size);
    pose.updateMatrix();
    mesh.setColorAt(mesh.count,tint.setHex(color));
    mesh.setMatrixAt(mesh.count++,pose.matrix);
  }
  const tin=morningTin(drawer.root,true);
  const workers=batch(tin.geometry,tin.material,24);
  const crags=batch(s.lumps[4].geometry,s.lumps[4].material,220);
  const posts=batch(s.post.geometry,s.post.material,21);
  const flaps=batch(s.flap.geometry,s.flap.material,21);
  const tubs=batch(s.tub.geometry,s.tub.material,21);
  const light=batch(new T.SphereGeometry(.41,10,7),new T.MeshBasicMaterial(),64);
  const grains=batch(new T.OctahedronGeometry(.082),new T.MeshBasicMaterial(),1400);
  function close(x,y,z,r,a=0) {
    for(let j=0;j<44;j++) {
      const u=j*Math.PI/22+a;
      put(grains,x+Math.cos(u)*r,y+Math.sin(u)*r,z+.12*Math.sin(3*u+a),j%4?0x359bff:0xd2efff,1.1+r*.18);
    }
  }
  const film=at(root,new T.Mesh(new T.PlaneGeometry(1.43,.88,6,3),
    new T.MeshStandardMaterial({color:0xf8f5e4,side:T.DoubleSide,transparent:true,opacity:.67})));
  const deck=at(root,new T.Mesh(new T.PlaneGeometry(152,115),kit.deck),0,-3,-70);
  deck.rotation.x=-Math.PI/2;
  const under=at(root,new T.PointLight(0x238bff,2300,62),6,-2,-21);
  const fill=at(root,new T.HemisphereLight(0xffe1b9,0x4d4c47,.81));
  const sun=at(root,new T.DirectionalLight(0xffba79,1.34),12,38,22);
  function step(camera) {
    const t=n.time||0, lift=1-smoothstep(t,.45,3);
    const z=Math.max(-107,p.pos.z);
    camera.position.set(p.pos.x*.84,23+15*lift,z+46);
    camera.lookAt(p.pos.x,0,z-16);
    camera.updateMatrixWorld();
    under.intensity=2800*lift+170;
    sun.intensity=1.14-.53*smoothstep(t,3,7);
    fill.intensity=.68;
    for(const m of batches)m.count=0;
    for(const [i,d] of n.people.entries()){
      const wick=d===n.wick;
      const shake=wick ? .15*Math.sin(t*26):0;
      const x=d.x+shake;
      put(workers,x,0,d.z,d.lit?0xffffff:0x757575,1,0,wick?-p.rot:Math.atan2(x-p.pos.x,d.z-p.pos.z));
      if(d.lit) put(light,x,.69,d.z+.98,0xffdf99,1.15);
      put(posts,d.x+5,-3,d.z-3);
      put(flaps,d.x+5,.65,d.z-2.68,0xffffff,1,0,Math.PI*(1-smoothstep(t,3+i*.176,3.26+i*.176)+smoothstep(d.returning||0,.72,1)));
      put(tubs,d.x-4,-3,d.z);
      for(let j=-1;j<=1;j++)put(crags,d.x+j*4.3,-1,d.z-6,0x999999,1.32,0,j+i);
      const u=d.returning;
      if(u>0&&u<1)close(p.pos.x+(d.x+5-p.pos.x)*u,5*Math.sin(Math.PI*u)+.65,p.pos.z+(d.z-3-p.pos.z)*u,2-u,t*3);
    }
    const peel=smoothstep(t,9.8,11.38);
    film.position.set(n.wick.x+peel*6,1+peel*5,n.wick.z+1.2);
    film.rotation.set(t*peel,.15,peel*4);
    film.visible=t<13;
    if(t>9.1&&t<11.38)close(...film.position.toArray(),.92,t);
    if(peel===1)close(n.wick.x,.72,n.wick.z+1.12,.44,t*.6);
    for(const q of n.yard.pieces){
      if(q.y < -6)continue;
      put(crags,q.x,q.y,q.z,0xc6c4bd,.35+q.index%4*.39,q.ax,q.ay,q.az);
    }
    for(const m of batches)m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true;
  }
  return {root,step,dispose:s.dispose};
}
