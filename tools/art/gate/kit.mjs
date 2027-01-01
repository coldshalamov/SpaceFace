import * as T from 'three';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {readFileSync} from 'node:fs';
import {foundry,job} from '../tessera/cast.mjs';
import {shop} from '../tessera/shop.mjs';

export const iron=0x393839,seal=0x171a20,brass=0xc2884c,ivory=0xe5c893,red=0xa13720;
export const round=Number(process.argv[2]||4);
export function bench(name){
  const f=foundry(),s=shop(f);
  function rim(id,c,x,y,z,w=1,h=1,d=1,deck=false){
    const g=new OBJLoader().parse(readFileSync(job+'rounds/'+name+id+'.obj','utf8')).children[0].geometry;
    g.scale(w,h,d);
    if(deck)g.rotateX(-Math.PI/2);
    s.add(c,g.translate(x,y,z));
  }
  function oval(c,x,y,z,w,h,d,r=0,n=10){
    s.add(c,new T.SphereGeometry(1,n,Math.ceil(n*.66)).scale(w,h,d).rotateZ(r).translate(x,y,z));
  }
  function stroke(c,x,y,z,a,b,width){
    s.add(c,new T.PlaneGeometry(Math.hypot(a-x,b-y),width).rotateZ(Math.atan2(b-y,a-x)).translate((x+a)/2,(y+b)/2,z));
  }
  async function save(limit){
    console.log(name,s.count());
    if(s.count()>limit)throw Error('over budget');
    await f.save(job+'rounds/'+name+round+'.glb');
    if(round===4)await f.save('assets/opening/gate/'+name+'.glb');
  }
  return {...s,rim,oval,stroke,save};
}
