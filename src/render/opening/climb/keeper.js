import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at,mesh } from '../well/kit.js';

// The reading lamp is fixed. Bake its falloff into each piece at rehearsal.
function bench(parent) {
  const pieces=[];
  function add(g,color,x,y,z) {
    const m=g.index?g.toNonIndexed():g;
    m.translate(x,y,z);
    const n=m.attributes.normal, p=m.attributes.position;
    const rgb=new Float32Array(n.count*3), paint=new T.Color(color);
    const a=new T.Vector3(),b=a.clone(),light=a.clone();
    for(let i=0;i<n.count;i++) {
      a.fromBufferAttribute(p,i);
      b.fromBufferAttribute(n,i);
      light.set(-2.4,.58,1.5).sub(a);
      const gain=.34+Math.max(0,b.dot(light.normalize()))*1.8;
      rgb.set([paint.r*gain,paint.g*gain*.79,paint.b*gain*.59],i*3);
    }
    m.setAttribute('color',new T.BufferAttribute(rgb,3));
    pieces.push(m);
  }
  return {
    box:(c,x,y,z,w,h,d)=>add(new T.BoxGeometry(w,h,d),c,x,y,z),
    oval:(c,x,y,z,w,h,d,r=0)=>add(new T.SphereGeometry(1,20,12).scale(w,h,d).rotateZ(r),c,x,y,z),
    add,
    finish:()=>mesh(parent,mergeGeometries(pieces),new T.MeshBasicMaterial({vertexColors:true})),
  };
}

export function keeper(wheel,kit) {
  const room=at(wheel,new T.Group(),0,-39.78,7.62);
  const desk=bench(room);
  const {box,oval,add}=desk;
  const navy=0x283443,cloth=0x435462,skin=0xc68764,brass=0xcd873d;
  box(0x84502f,0,0,0,7.54,3.32,.12);
  for(let i=-3;i<=3;i++) box(0x59391f,i,-.12,.09,.032,3,.05);
  box(0xe0b679,2.59,.36,.15,1.03,1.39,.06);
  box(0xad3220,2.59,.94,.21,1.08,.23,.09);
  for(let i=0;i<30;i++) box(i%6?navy:0xa44228,2.21+i%6*.15,.66-.19*Math.floor(i/6),.2,.08,.096,.042);
  for(const x of [-3.65,3.65,-1.84]) box(0x433d37,x,0,1.46,.14,3.34,.24);
  box(0x373e45,0,-1.57,1,7.6,.27,1.4);
  box(0xcc8750,0,-1.41,1,7.6,.047,1.4);
  box(brass,-2.95,-.45,.42,.08,1.86,.08);
  box(brass,-2.61,.49,.42,.77,.1,.1);
  add(new T.CylinderGeometry(.19,.54,.47,20),0x516850,-2.36,.41,.46);
  oval(0xffec94,-2.36,.15,.49,.42,.12,.27);
  box(0x252628,2,-1.16,1,1.04,.48,.59);
  oval(0xf75728,1.96,-.87,1,.17,.13,.12);
  oval(navy,.17,-1.26,.74,1.04,1.03,.42);
  oval(cloth,.17,-.79,.74,1.2,.49,.42);
  oval(0xbb7545,.17,-.55,.96,.36,.38,.28);
  for(const d of [-1,1]) oval(0x485360,.17+d*.4,-.7,1.07,.17,.49,.13,d*.91);
  desk.finish();
  const head=bench(room);
  head.oval(skin,0,0,0,.43,.57,.38);
  head.oval(0x754634,0,-.31,.11,.36,.28,.25);
  head.oval(skin,.035,-.08,.39,.09,.14,.095);
  for(const d of [-1,1]) {
    head.oval(skin,.425*d,-.03,0,.078,.14,.07);
    head.oval(0x251917,.175*d,.04,.35,.087,.036,.03);
    head.oval(0x4a3228,.175*d,.12,.36,.13,.039,.04,.11*d);
  }
  head.oval(navy,0,.4,0,.5,.29,.43);
  head.oval(0x1c2632,.03,.24,.34,.53,.075,.4);
  head.box(brass,0,.42,.43,.2,.16,.02);
  const face=head.finish();
  const cup=bench(room);
  cup.add(new T.CylinderGeometry(.22,.19,.46,20),0xebdbc0,0,0,0);
  cup.add(new T.TorusGeometry(.14,.035,8,16),0xe5ddd1,-.23,0,0);
  cup.oval(0x371d11,0,.23,0,.207,.014,.207);
  const mug=cup.finish();
  const arm=bench(room);
  arm.oval(cloth,.43,0,0,.58,.19,.17);
  arm.oval(skin,1,0,0,.24,.14,.15);
  const hand=arm.finish();
  hand.position.set(.9,-.75,1.21);
  const glass=kit.trim.clone();
  glass.transparent=true;
  glass.opacity=.21;
  glass.depthWrite=false;
  mesh(room,new T.PlaneGeometry(7.3,3.1),glass,0,0,1.66);
  const slats=at(room,new T.InstancedMesh(new T.BoxGeometry(7.58,.33,.078),kit.yellow,11));
  slats.frustumCulled=false;
  const matrix=new T.Matrix4();
  return (age,drop)=>{
    const reach=T.MathUtils.smoothstep(age,12.7,13.95);
    const put=T.MathUtils.smoothstep(age,9.1,10.6);
    face.position.set(.21,.13-.09*put,.93);
    face.rotation.set(.13*put,.21*Math.sin(age*.76)+reach*.46,-.11+.19*reach);
    mug.position.set(-.2-.99*put,-.18-put,.99+.39*put);
    mug.rotation.z=.38*(1-put);
    hand.rotation.z=-1.23+1.1*reach;
    for(let i=0;i<11;i++) {
      matrix.makeRotationZ(-.036*drop+.004*Math.sin(i));
      matrix.setPosition(0,1.59-i*(.025+.273*drop),1.83+i*.009);
      slats.setMatrixAt(i,matrix);
    }
    slats.instanceMatrix.needsUpdate=true;
  };
}
