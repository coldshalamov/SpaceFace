import * as T from 'three';
import {foundry,join,pipe,job,V} from './cast.mjs';
const round=Number(process.argv[2]||4),{cast,save}=foundry();
for(const far of [false,true])for(let i=0;i<10;i++){
  const stone=[],glass=[],twin=i===2||i===3,wire=i===5;
  const h=[1.4,5.6,1.55,1.4,1.45,1.6,2.8,1.63,.72,1.46][i],s=i===1?4:1;
  // Surface of revolution. Stem points up. Cup points out of the wall.
  function turn(dst,profile,n,x,y,scale,stem=false){
    const xyz=[],idx=[];
    for(const [j,[radius,z]] of profile.entries()) for(let k=0;k<n;k++){
      const a=k*2*Math.PI/n-Math.PI/6;
      const tooth=!stem&&k===0&&z>.105&&round>=2;
      const flute=stem&&round>=3?.1*Math.sin(k*5.6+j*.54):0;
      const r=scale*radius*(tooth?.84:1+flute);
      const p=scale*z-(tooth?.019*scale:0);
      xyz.push(x+r*Math.cos(a),y+(stem?p:r*Math.sin(a)),stem?-r*Math.sin(a):p);
      if(j){
        const b=j*n+k,c=j*n+(k+1)%n;
        if(profile[j-1][0])idx.push(b-n,c-n,b);
        if(radius)idx.push(c-n,c,b);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));g.setIndex(idx);dst.push(g);
  }
  const stem=far?[[.18,-.08],[.06,h/s*.43],[.093,h/s]] :
    [[.21,-.08],[.13,.041],[.084,.143],[.059,h/s*.37],[.052,h/s*.57],[.075,h/s*.71],[.119,h/s*.76],[.092,h/s*.8],[.11,h/s]];
  turn(stone,stem,far?4:wire?5:9,0,0,s,true);
  function head(x,y,size,small=false){
    const n=far?(twin?5:8):small?8:twin?13:wire?12:i===9?17:21;
    let section=far?[[0,-.32],[.335,.16],[.26,.2]]:
      [[0,-.32],[.132,-.31],[.181,-.27],[.265,.035],[.304,.064],[.285,.09],[.332,.14],[.337,.201],[.32,.221],[.28,.222],[.26,.194],[.252,.148]];
    if(round===-2)section=[[0,-.49],[.12,-.4],[.37,.2],[.25,.15]];
    if(round===-1)section=[[0,-.16],[.45,-.08],[.45,.06],[.25,.15]];
    turn(stone,section,n,x,y,size);
    turn(glass,far?[[.26,.2],[0,.244]]:[[.254,.148],[.229,.18],[.106,.219],[0,.228]],n,x,y,size);
  }
  if(i===2){
    for(const a of [-1,1]){
      head(a*.27,h,.76);
      stone.push(pipe([[0,h-.38,0],[a*.27,h,0]],.079,far?3:7));
    }
  }else head(0,h,s);
  if(i===3){
    head(.41,h-.149,.24,true);
    stone.push(pipe([[.18,h-.16,0],[.41,h-.149,0]],.041,4));
  }
  if(i===4||i===9){
    for(const d of i===4?[1]:[-1,1])stone.push(pipe([[d*.22,h+.11,0],[d*.31,h+.42,0],[d*.14,h+.55,.01],[d*.06,h+.409,.038]],.049,far?3:7,far?3:8));
  }
  if(wire&&round>=2){
    const pts=Array.from({length:73},(_,j)=>[.102*Math.cos(j*Math.PI/4),.14+j*.014,.102*Math.sin(j*Math.PI/4)]);
    if(!far)stone.push(pipe(pts,.022,3,72));
    else turn(stone,[[.116,.18],[.1,1.15]],4,0,0,1,true);
  }
  if(i===7)for(const d of [-1,1])stone.push(pipe([[0,.61,0],[d*.24,.97,0],[d*.199,1.22,0]],.072,far?3:8));
  if(round>=4&&!far&&!wire)for(let j=0;j<5;j++){
    const a=j*1.257;
    stone.push(pipe([[.295*Math.cos(a)*s,-.02,.295*Math.sin(a)*s],[.065*Math.cos(a)*s,.23*s,.065*Math.sin(a)*s]],.049*s,5));
  }
  for(const [name,array] of [['stone',stone],['glass',glass]]){
    const g=join(array),p=g.attributes.position;
    const bend=Array.from({length:p.count},(_,j)=>T.MathUtils.smoothstep(p.getY(j),0,h-.35*s));
    g.setAttribute('bend',new T.Float32BufferAttribute(bend,1));
    cast((far?'far':'near')+i+name,g,name==='stone'?0x272525:0x318efa,.21,name==='stone'?.38:.17,{height:h});
    console.log(i,name,p.count/3);
  }
}
await save(round===4?'assets/opening/vug/lamps.glb':job+'rounds/lamps'+round+'.glb');
