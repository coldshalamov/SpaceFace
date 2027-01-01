// node tools/art/tessera/tessera.mjs 7. Source Forge GLBs, never the compressed release.
import * as T from 'three';
import {dedup,prune,unpartition} from '@gltf-transform/functions';
import {foundry,job,V} from './cast.mjs';
import {paint,reel} from './reel.mjs';
import {shop} from './shop.mjs';
import {hull,cork} from './hitch.mjs';
const r=Number(process.argv[2]||7),f=foundry(),pi=Math.PI,tau=pi*2;
const olive=0x69702e,iron=0x4b4643,black=0x191818,bare=0xb4a695,orange=0xcc4b19;
const chalk=0xf6e6c3,gold=0xe49826,red=0x873524;
const primers=[0x975342,0x79877d,0xb89759,0x495e56];

async function refit(level,label){
  const near=level===0,far=level===2;
  await hull(f,level,label,r>=5);
  const s=shop(f),{add,plate,box,pin,wire,text,finish}=s;
  if(r>=5&&!far){
    reel(s,near);
    f.scene.listChildren().at(-1).setName(label+'_reel');
    paint(s);
    f.scene.listChildren().at(-1).setName(label+'_paint_cork');
    for(let k=0;k<4;k++){
      for(let j=k;j<9;j+=4){
        const side=j<5?1:-1,u=j<5?-5.76+j*1.56:-6.66+(j-5)*1.15;
        box(primers[k],u,.786,side*4.47,1.14-.052*k,.113,1.23,.037*Math.sin(j));
        if(near&&j%3===1)for(let t=-2;t<=2;t++)box(0x867970,u+.51,.848,side*4.47+t*.21,.062,.03,.195,.025*t);
      }
      finish(label+'_patch'+k,undefined,undefined,.22,[.26,.52,.74,.91][k]);
    }
  }
  const x=-1.54,y=1.43,z=-5.69;
  const detail=near&&r>=2;
  // A pierced door rolled out around the crooked box. The lip alternates
  // between attached and torn sectors, unlike the machined rim behind it.
  const w=r===-2?1.36:r===-1?2.42:1.91,h=r===-2?1.78:r===-1?.97:1.26;
  const n=far?8:24;
  const ring=(a,l,b)=>[x+l*Math.sign(Math.cos(a))*Math.abs(Math.cos(a))**.48,y+b*Math.sign(Math.sin(a))*Math.abs(Math.sin(a))**.48];
  for(let j=0;j<n;j++){
    const a=tau*(j+.5)/n,b=a+tau/n;
    const p=(theta,outer,depth)=>[...ring(theta,outer?w:1.34,outer?h:.786),depth];
    const A=p(a,true,z),B=p(b,true,z),C=p(b,false,z-.16),D=p(a,false,z-.16);
    function fold(color,A,B,C,D){
      const g=new T.BufferGeometry().setFromPoints([A,D,B,B,D,C].map(v=>new V(...v)));
      add(color,g);
    }
    fold(j%6?olive:0x535b2d,A,B,C,D);
    fold(iron,B,A,p(a,true,z+.44),p(b,true,z+.44));
    if(!far){
      const depth=z-.22-(j%3===1?.55:.16)*(.72+.27*Math.sin(j*37));
      const lip=t=>[...ring(t,1.5,.92),depth];
      fold(j%3===1?bare:olive,D,C,lip(b-.019),lip(a+.019));
      if(detail)pin(j%4?bare:black,A[0]*.86+x*.14,A[1]*.86+y*.14,z-.096,.061,.142,5);
    }
  }
  // Thick receiver and asymmetric outline stay present even at 600 metres.
  const shell=far?box:plate;
  shell(iron,x,y,-4.51,3.49,2.13,2.24);
  shell(black,x,y,-5.72,2.84,1.79,.45);
  // In the close shot the pilot's own machine now seats in this receiver.
  const live=near&&r>=7;
  if(!live){
    shell(orange,x,y,-6.51,2.29,1.21,1.48);
    pin(iron,x,y-.18,-7.49,.321,1.27,far?6:13);
    pin(bare,x,y-.18,-8.014,.388,.25,far?6:12);
    if(!far){
      if(near)await cork(s,level);
      box(iron,x,y,-7.274,2.04,.96,.144);
      box(black,x,y+.296,-7.357,.94,.164,.032);
      box(bare,x,y+.403,-7.365,1.02,.048,.056);
      for(let j=0;j<9;j++)box(black,x-.68,y-.36+j*.088,-7.366,.46,.052,.068);
      pin(chalk,x+.71,y+.094,-7.392,.195,.129,12);
      box(red,x+.71,y+.094,-7.465,.041,.29,.042,.54);
      box(gold,x+.71,y-.27,-7.379,.39,.172,.068);
      for(const d of [-1,1]){
        pin(bare,x+d*1.82,y,z-.087,.109,.73,7,'y');
        box(iron,x+d*1.84,y-.33,z-.12,.212,.22,.204);
      }
      if(detail){
        wire(bare,.057,[[x-1.76,y+.04,z-.04],[x-1.78,y+.14,z-.31],[x-1.78,y+.59,z-.31],[x-1.78,y+.66,z]]);
        for(const d of [-1,1]){
          box(bare,x+.496*d,y+.287,-7.384,.041,.203,.048);
          pin(bare,x+.71+d*.16,y-.27,-7.415,.024,.026,5);
        }
        for(let i=0;i<9;i++){
          const a=i*pi/6-pi/6;
          box(iron,x+.71+.152*Math.cos(a),y+.094+.152*Math.sin(a),-7.464,.042,.012,.012,a);
        }
        text(black,'612',x+.71,y-.27,-7.419,.123,'back');
        add(bare,new T.TorusGeometry(.414,.057,5,15).rotateX(pi*.34).translate(x,y-.53,-7.71));
        for(let j=0;j<6;j++)pin(bare,x+.283*Math.cos(j*tau/6),y-.18+.283*Math.sin(j*tau/6),-8.151,.045,.103,5);
      }
    }
  }
  if(far){
    box(black,x,y,-7.32,1.91,.89,.173);
    box(olive,x,2.58,-4.54,3.4,.19,2.38);
    finish(label+'_cork');console.log(label,'refit',s.count());return;}
  // A winch with a replaced flange, teeth just visible behind the hatch.
  const gearY=r>=4?y-.38:y;
  pin(black,x,gearY,-4.72,1.28,.76,18);
  pin(red,x,gearY,-4.26,1.29,.16,20);
  if(detail){
    for(let i=0;i<44;i++){
      const a=i*tau/44;
      box(i===9?bare:iron,x+1.32*Math.cos(a),gearY+1.32*Math.sin(a),-4.26,.21,.112,.21,a);
    }
    for(const z0 of [-4.85,-4.65])add(black,new T.TorusGeometry(1.302,.083,4,22).translate(x,gearY,z0));
  }
  if(r>=2){
    // Overlapping berth transfers on the deck. Strokes are painted directly
    // onto the plates so they keep the two Forge texture sets.
    if(r<5)box(0x1e3836,x,2.549,-4.59,3.42,.089,1.42);
    if(r<5)text(chalk,'DIE.',x,2.604,-4.98,.393,'port');
    if(r<5)text(chalk,'LAUGHING.',x,2.604,-4.36,.379,'port');
    if(r>=4){
      // Remnant of the missing pod. A hand has chased the tear with short welds.
      for(const d of [-1,1]){
        box(olive,x+1.675*d,2.552,-4.55,.089,.093,1.88);
        box(primers[d<0?0:1],x+1.746*d,1.52,-4.92,.11,1.65,.748);
        box(iron,x+1.18*d,1.37,-6.442,.158,.831,.766);
        pin(bare,x+1.18*d,1.32,-6.89,.122,.111,7);
        if(near)for(let j=0;j<7;j++)box(j%3?bare:iron,x+1.61*d,2.61,-5.22+j*.226,.061,.049,.131);
      }
      box(iron,x,2.594,-5.475,3.16,.119,.164);
      if(!live)box(red,x+.16,2.102,-6.928,1.33,.14,.153);
      if(near&&!live){
        for(let j=0;j<5;j++)box(black,x-.68+j*.121,2.124,-6.53,.064,.109,.51);
        wire(gold,.028,[[x-1.64,2.44,-5.247],[x-1.4,2.75,-5.56],[x-.91,2.51,-5.96],[x-.85,2.02,-6.62]],5,7);
        for(let j=0;j<8;j++)box(bare,x+.45+j*.084,1.01,-7.45,.033,.09,.054);
      }
    }
    if(!live)for(let j=0;j<2;j++){
      box(j?gold:chalk,x+.19+.32*j,2.145+j*.021,-6.54+j*.129,.75,.101,.34);
      if(near)text(black,j?'612':'110',x+.19+.32*j,2.201+j*.021,-6.54+j*.129,.194,'port');
    }
    for(let j=0;j<9;j++){
      const side=j<5?1:-1;
      const u=j<5?-5.76+j*1.56:-6.66+(j-5)*1.15;
      if(r<5)box(primers[j%4],u,.786,side*4.47,1.09,.113,1.23,.02*Math.sin(j));
      if(near){
        box(0x242321,u-.326,.861,side*4.47,.079,.046,1.15);
        for(const d of [-1,1])pin(bare,u+.397,.863,side*4.47+d*.446,.054,.049,5,'y');
      }
    }
    for(let j=0;j<5;j++){
      const u=3.33+j*.693;
      box(0x623725,u,1.61,0,.208,.71,1.02,-.14);
      box(0x492717,u+.22,1.36,0,.61,.23,.98);
    }
  }
  finish(label+'_cork');
  // Roll the refit from the same worn panel set as the donor, without
  // multiplying its dark-grey tint into the painted identification marks.
  const p=f.scene.listChildren().at(-1).getMesh().listPrimitives()[0];
  const pos=p.getAttribute('POSITION'),normal=p.getAttribute('NORMAL');
  const uv=new Float32Array(pos.getCount()*2);
  for(let j=0;j<pos.getCount();j++){
    const [a,b,c]=pos.getElement(j,[]),[nx,ny,nz]=normal.getElement(j,[]).map(Math.abs);
    const pitch=r<5?.36:nx>.8?.27:ny>.8?.19:.39;
    uv[j*2]=(nx>ny&&nx>nz?c:a)*pitch;
    uv[j*2+1]=(ny>nx&&ny>nz?c:b)*pitch;
  }
  p.setAttribute('TEXCOORD_0',f.doc.createAccessor().setBuffer(f.doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv));
  p.setMaterial(f.doc.getRoot().listMaterials().find(m=>m.getName()==='Material_Armor').clone()
    .setName('Reclaimed primer').setBaseColorFactor([1,1,1,1]).setRoughnessFactor(.77));
  if(r>=3){
    const pivot=[x+1.37,2.37,-6.018];
    wire(gold,.037,[pivot,[x+1.49,2.19,-6.24],[x+1.44,1.941,-6.318],[x+1.39,1.812,-6.32]],6,6);
    if(detail){
      const coil=Array.from({length:25},(_,i)=>{
        const a=i*pi/4;
        return [x+1.461-.037*i/24+.069*Math.cos(a),2.18-.24*i/24,-6.267+.069*Math.sin(a)];
      });
      wire(gold,.018,coil,4);
    }
    pin(black,x+1.39,1.75,-6.31,.273,.395,10);
    pin(gold,x+1.39,1.75,-6.492,.282,.087,10);
    finish(label+'_pendulum',pivot);
    pin(chalk,x+1.39,1.75,-6.547,.216,.047,10);
    finish(label+'_lamp',pivot);
    f.scene.listChildren().at(-1).getMesh().listPrimitives()[0].setMaterial(f.doc.createMaterial('always').setEmissiveFactor([1,.73,.38]));
    if(near){
      wire(bare,.054,[[-2.7,2.84,1.09],[-3.66,3.04,1.21],[-4.16,3.09,1.31]]);
      add(bare,new T.TorusGeometry(.553,.099,5,17,5.57).rotateY(pi/2).translate(-14.1,0,0));
      for(let j=0;j<3;j++)add(iron,new T.TorusGeometry(.163,.047,4,8).rotateX(j%2*pi/2).translate(-14.12,-.62-j*.211,0));
      for(let j=0;j<7;j++)pin(black,-12.93,1.23,-.82+j*.269,.098,.137,6,'x');
      finish(label+'_tow');
    }
    // Lift the upper skin four centimetres. Group contiguous longitudinal
    // sectors into separate flakes without bridging any of the deck gaps.
    const frost=Array.from({length:12},()=>[]);
    for(const node of f.scene.listChildren()){
      if(![label+'_Hull',label+'_Armor'].includes(node.getName()))continue;
      const p=node.getMesh().listPrimitives()[0],a=p.getAttribute('POSITION');
      const ids=p.getIndices().getArray();
      for(let j=0;j<ids.length;j+=3){
        const [a0,b,c]=[0,1,2].map(k=>new V(...a.getElement(ids[j+k],[])));
        const normal=b.clone().sub(a0).cross(c.clone().sub(a0));
        if(normal.lengthSq()<.0036)continue;
        normal.normalize();
        const center=a0.clone().add(b).add(c).divideScalar(3);
        if(normal.y<.72||center.y<1.75||Math.abs(center.z)>2.3)continue;
        const flake=frost[T.MathUtils.clamp(Math.floor((center.x+12)/2),0,11)];
        for(const v of [a0,b,c])flake.push(...v.lerp(center,.019).addScaledVector(normal,.04));
      }
    }
    for(const [j,data] of frost.entries())if(data.length)add(j%2?0x879a98:0xafbfbc,new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(data,3)));
    if(r<5)box(0xc2c7bd,x,2.641,-4.981,2.46,.04,.57);
    finish(label+'_frost');
  }
  console.log(label,'refit',s.count());
}
for(const [i,label] of ['near','mid','far'].entries())if(i===0||r>=4)await refit(i,label);
await f.doc.transform(prune({keepAttributes:true}),dedup(),unpartition());
await f.save(job+'rounds/tessera'+r+'.glb');
if(r>=4)await f.save('assets/opening/tessera/tessera.glb');
