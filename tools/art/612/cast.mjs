import * as T from 'three';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {foundry,job} from '../tessera/cast.mjs';
import {shop} from '../tessera/shop.mjs';

export const dir=job+'rounds/612/';
mkdirSync(dir,{recursive:true});
export const red=0x9f3824,ox=0x642c20,tar=0x211e1b,iron=0x51473d,steel=0xa2947f,
  gold=0xb67836,cream=0xe8d2a6,rubber=0x19191a;
export function casting(round){
  const f=foundry();
  const rig=shop({cast(...args){
    const [name,g]=args;
    // Sculta works in the face plane. Rotate the complete casting onto the
    // Tare +X drill axis, including every pivot and the front/back labels.
    g.rotateY(Math.PI/2);
    f.cast(...args);
    const {position:p,normal:n}=g.attributes,uv=new Float32Array(p.count*2);
    for(let i=0;i<p.count;i++){
      const x=Math.abs(n.getX(i)),y=Math.abs(n.getY(i)),z=Math.abs(n.getZ(i));
      uv[2*i]=x>y&&x>z?p.getZ(i):p.getX(i);
      uv[2*i+1]=y>x&&y>z?p.getZ(i):p.getY(i);
    }
    const attr=f.doc.createAccessor().setBuffer(f.doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv);
    f.scene.listChildren().at(-1).getMesh().listPrimitives()[0].setAttribute('TEXCOORD_0',attr);
  },scene:f.scene});
  function end(name,x=0,y=0,z=0){
    rig.finish(name,[x,y,z],[z,y,-x]);
  }
  function rim(file,w,h,d,t,k,c,z,y=0,x=0){
    const shape=m=>{
      const a=w/2-m,b=h/2-m,l=k*(m?.72:1);
      return [[-a+l,-b],[a-l,-b],[a,-b+l],[a,b-l],[a-l,b],[-a+l,b],[-a,b-l],[-a,-b+l]]
        .map(([u,v])=>'('+[u,v]+')').join();
    };
    const src='extrude2d(['+shape(0)+'],0,'+d+(t?',holes=[['+shape(t)+']]':'')+') | bevel(top_rim,'+Math.min(.025,d*.23,t?t*.27:.034)+')';
    const path=dir+file;
    writeFileSync(path+'.sculta',src);
    execFileSync('sculta',['eval',path+'.sculta','-o',path+'.obj',...(!file.startsWith('test')?[]:['--render',path+'.png','--size','240','--view','iso'])]);
    const g=new OBJLoader().parse(readFileSync(path+'.obj','utf8')).children[0].geometry;
    rig.add(c,g.translate(x,y,z));
  }
  function band(c,x,y,z,r,b,n=20,m=5,axis='z'){
    const g=new T.TorusGeometry(r,b,m,n);
    if(axis==='x')g.rotateY(Math.PI/2);
    rig.add(c,g.translate(x,y,z));
  }
  return {...rig,rim,band,end,f};
}
if(process.argv[2]==='choices'){
  const s=casting(0);
  for(let k=0;k<3;k++)s.rim('test'+k,2.05,1.26,2.96,.18,[.065,.265,.49][k],red,0);
}
