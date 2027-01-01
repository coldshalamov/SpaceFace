// Offline turntable inspection. World-space facets with moving specular and a fixed warm key.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {job,V} from './cast.mjs';
import * as T from 'three';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import sharp from 'sharp';
const step=process.argv[2]||'4',tier=process.argv[3]||'near',path=job+'rounds/tessera'+step;
const root=(await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(path+'.glb')).getRoot();
const W=640,H=416, output=path+'-'+tier;
const xyz=[],nor=[],rgb=[];
for(const node of root.listNodes()){
  if(!node.getName().startsWith(tier)||node.getName().endsWith('_frost'))continue;
  const mat=new T.Matrix4().fromArray(node.getWorldMatrix());
  for(const p of node.getMesh().listPrimitives()){
    const m=p.getMaterial(),albedo=m.getBaseColorFactor(),glow=m.getEmissiveFactor();
    const a=p.getAttribute('POSITION'),n=p.getAttribute('NORMAL'),c=p.getAttribute('COLOR_0');
    for(const i of p.getIndices()?.getArray()||Array.from({length:a.getCount()},(_,j)=>j)){
      const color=c?c.getElement(i,[]):[1,1,1];
      xyz.push(...new V(...a.getElement(i,[])).applyMatrix4(mat));
      nor.push(...new V(...n.getElement(i,[])).transformDirection(mat));
      for(let j=0;j<3;j++)rgb.push(albedo[j]*color[j]+glow[j]);
    }
  }
}
const movie=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',W+'x'+H,'-r','12','-i','-','-an','-c:v','libx264','-threads','2','-preset','fast','-crf','15','-pix_fmt','yuv420p',output+'.mp4'],{stdio:['pipe','ignore','inherit']});
const points=new Float32Array(xyz.length),pixels=Buffer.alloc(W*H*3),z=new Float32Array(W*H);
const v=new V(),lamp=new V(.21,.87,-.41).normalize();
for(let frame=0;frame<60;frame++){
  const a=frame*Math.PI/30,eye=new V(Math.sin(a),.68,-Math.cos(a)).normalize(),half=eye.clone().add(lamp).normalize();
  const right=new V(0,1,0).cross(eye).normalize(),up=eye.clone().cross(right);
  pixels.fill(13);z.fill(-100);
  for(let i=0;i<xyz.length;i+=3){
    v.fromArray(xyz,i);
    points[i]=W/2+v.dot(right)*18;
    points[i+1]=H/2-v.dot(up)*18;
    points[i+2]=v.dot(eye);
  }
  for(let i=0;i<xyz.length;i+=9){
    const x=points[i],y=points[i+1],b=points[i+3],c=points[i+4],d=points[i+6],e=points[i+7];
    const area=(b-x)*(e-y)-(c-y)*(d-x);
    if(area>=-.001)continue;
    const X=Math.min(W-1,Math.max(x,b,d)),Y=Math.min(H-1,Math.max(y,c,e));
    for(let j=Math.max(0,Math.ceil(Math.min(y,c,e)));j<=Y;j++)for(let k=Math.max(0,Math.ceil(Math.min(x,b,d)));k<=X;k++){
      const t=((k-x)*(e-y)-(j-y)*(d-x))/area,u=((j-y)*(b-x)-(k-x)*(c-y))/area,l=1-t-u;
      if(Math.min(l,t,u)<0)continue;
      const p=j*W+k,h=points[i+2]*l+points[i+5]*t+points[i+8]*u;
      if(h<=z[p])continue;
      z[p]=h;
      for(let q=0;q<3;q++)v.setComponent(q,nor[i+q]*l+nor[i+q+3]*t+nor[i+q+6]*u);
      v.normalize();
      const light=.24+1.32*Math.max(0,v.dot(lamp)),shine=.23*Math.max(0,v.dot(half))**24;
      for(let q=0;q<3;q++){
        const base=rgb[i+q]*l+rgb[i+3+q]*t+rgb[i+6+q]*u;
        pixels[p*3+q]=Math.min(255,255*Math.max(0,(base*light+shine)*(1-q*.095))**.4545);
      }
    }
  }
  if(frame%15===0)await sharp(pixels,{raw:{width:W,height:H,channels:3}}).jpeg().toFile(output+frame+'.jpg');
  if(!movie.stdin.write(Buffer.from(pixels)))await once(movie.stdin,'drain');
}
movie.stdin.end();
if((await once(movie,'exit'))[0])throw Error(output);
