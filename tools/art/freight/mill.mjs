// Pack Sculta OBJ in Cabinet coordinates, then inspect the actual stream on the CPU.
import * as T from 'three';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import sharp from 'sharp';
const [family,stage,...keys]=process.argv.slice(2);
const job='.devshots/opening-0101/build/p8-rack/'+family;
const base='assets/opening/cabinet/';
await mkdir(job+'/rounds',{recursive:true});
const {data:map,info:{width:w,height:h}}=await sharp(base+'mill.webp').removeAlpha().raw().toBuffer({resolveWithObject:true});
const V=T.Vector3;
function pack(obj){
  const verts=[],faces=[],adj=[],data=[];
  let tile;
  for(const l of obj.split(/\r?\n/)){
    const [k,...a]=l.split(' ');
    if(k==='o')tile=Number(a[0].split('_')[0].split('m')[1]);
    if(k==='v'){verts.push(new V(+a[0],+a[2],-a[1]));adj.push([]);}
    if(k!=='f')continue;
    const ids=a.map(i=>parseInt(i)-1);
    const n=new V();
    for(let j=1;j<ids.length-1;j++){
      const p=verts[ids[0]];
      n.add(verts[ids[j]].clone().sub(p).cross(verts[ids[j+1]].clone().sub(p)));
    }
    const weight=Math.sqrt(n.length());
    if(!weight)continue;
    n.normalize();
    const f={ids,n,tile,weight};
    for(const i of ids)adj[i].push(f);
    faces.push(f);
  }
  for(const {ids,n,tile} of faces){
    const u=new V(0,1,0).cross(n);
    if(u.length()<.1)u.set(1,0,0).cross(n);
    u.normalize();
    const v=n.clone().cross(u);
    const uv=ids.map(i=>new T.Vector2(verts[i].dot(u),verts[i].dot(v)));
    const min=Math.floor(Math.min(...uv.map(p=>p.x))*.5);
    const tris=ids.length===3?[[0,1,2]]:T.ShapeUtils.triangulateShape(uv,[]);
    for(const tri of tris)for(const j of tri){
      const i=ids[j], normal=new V();
      for(const f of adj[i])if(n.dot(f.n)>.53)normal.addScaledVector(f.n,f.weight);
      data.push(...verts[i],...normal.normalize(),tile*128+1+uv[j].x*.5-min,uv[j].y);
    }
  }
  const result=new Float32Array(data);
  if(!result.length||!result.every(Number.isFinite))throw new Error('bad mesh');
  return result;
}

function proof(a,key,close){
  const W=560,H=300,rgba=Buffer.alloc(3*W*H,13),depth=new Float32Array(W*H).fill(Infinity);
  const yard=family==='yard', tractor=key==='tractor';
  const center=new V(0,1.6,0);
  const view=new V(1,.24,.53);
  let distance=19;
  if(family==='flight'){
    view.set(.62,.28,1);center.y=.19;distance=9;
  }
  if(tractor){view.set(.43,.19,1);center.z=6;distance=15;}
  if(yard){
    center.y=0;
    if(key==='mast'){center.y=21;distance=63;}
    if(key==='boom'){center.x=16;distance=45;}
    if(key==='jib')distance=34;
    if(key==='bow'||key==='stern'){
      const sign=key==='bow'?1:-1;
      view.set(1,.46,.83*sign);center.z=-17*sign;distance=53;
    }
  }
  if(close)distance/=2;
  if(process.env.DETAIL){
    if(yard){
      view.set(.14,.061,key==='bow'?1:-1);
      center.set(0,-1.63,0);
      distance=close?11:23;
      if(close)center.x=6.6;
    }else{
      view.set(1,.12,.21);
      center.set(3.61,key==='tractor'?2.36:2.07,key==='tractor'?6.46:0);
      distance=close?2:4;
    }
  }
  const cam=new T.PerspectiveCamera(48,W/H,.03,300);
  cam.position.copy(center).addScaledVector(view.normalize(),distance);
  cam.lookAt(center);cam.updateMatrixWorld();
  const P=new T.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
  const sun=new V(...(yard?[.78,.54,process.env.DETAIL?view.z*.6:.21]:[.43,.88,.41])).normalize();
  const half=sun.clone().add(view).normalize();
  const pts=[new V(),new V(),new V()];
  for(let i=0;i<a.length;i+=24){
    for(let j=0;j<3;j++){
      const q=pts[j].fromArray(a,i+8*j).applyMatrix4(P);
      q.x=(1+q.x)*W/2;q.y=(1-q.y)*H/2;
    }
    const [p,b,c]=pts;
    if(pts.some(q=>q.z>1||q.z< -1))continue;
    const det=(b.x-p.x)*(c.y-p.y)-(b.y-p.y)*(c.x-p.x);
    if(det>=0)continue;
    const x1=Math.min(W,Math.ceil(Math.max(p.x,b.x,c.x))),y1=Math.min(H,Math.ceil(Math.max(p.y,b.y,c.y)));
    for(let y=Math.max(0,Math.floor(Math.min(p.y,b.y,c.y)));y<y1;y++)
    for(let x=Math.max(0,Math.floor(Math.min(p.x,b.x,c.x)));x<x1;x++){
      const l=((x-p.x)*(c.y-p.y)-(y-p.y)*(c.x-p.x))/det;
      const m=((b.x-p.x)*(y-p.y)-(b.y-p.y)*(x-p.x))/det,k=1-l-m;
      if(Math.min(k,l,m)<0)continue;
      const d=p.z*k+b.z*l+c.z*m,idx=y*W+x;
      if(d>=depth[idx])continue;
      depth[idx]=d;
      const at=j=>a[i+j]*k+a[i+j+8]*l+a[i+j+16]*m;
      const n=new V(at(3),at(4),at(5)).normalize();
      const s=at(6),r=at(7),t=Math.floor(s/128);
      const tx=Math.floor(w*((t%2)*.5+.005+.49*(s%1)));
      const ty=Math.floor(h*(Math.floor(t/2)*.25+.0025+.245*(1-r+Math.floor(r))));
      const light=(yard?.14:.31)+1.32*Math.max(0,n.dot(sun))**.65;
      const shine=100*Math.max(0,n.dot(half))**24;
      for(let j=0;j<3;j++){
        const albedo=t===8?220:t===9?17:map[(tx+ty*w)*3+j];
        rgba[3*idx+j]=Math.min(255,(albedo*light+shine)*(yard?[1,.94,.83]:[1,.76,.49])[j]);
      }
    }
  }
  return sharp(rgba,{raw:{width:W,height:H,channels:3}}).jpeg({quality:93}).toFile(job+'/rounds/'+key+stage+(process.env.DETAIL?'detail':'')+(close?'close':'')+'.jpg');
}
for(const key of keys){
  let obj=await readFile(job+'/'+key+stage+'.obj','utf8');
  if(key==='bow'||key==='stern'){
    const {carrier}=await import('./carrier.mjs');
    obj=carrier(key==='bow'?-1:1,obj);
  }
  const a=pack(obj);
  console.log(key,stage,a.length/24);
  if(!process.env.DETAIL && ['4','Mid','Far'].includes(stage))await writeFile(base+key+(stage==='4'?'':stage)+'.bin',a);
  if(!['Mid','Far'].includes(stage))for(const close of [false,true])await proof(a,key,close);
}
