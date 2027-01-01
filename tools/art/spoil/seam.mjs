// Split the authored seamed asteroid in the stand camera basis. Each original
// triangle is clipped to all three sides of the same crooked mineral junction.
import * as T from 'three';
import {foundry,V} from '../tessera/cast.mjs';
import {asteroid} from './stone.mjs';

const f=foundry(),source=await asteroid('seamed',2);
source.scale(7,7,7);
const face=new V(-14,41,24).normalize(),right=new V(0,1,0).cross(face).normalize();
const up=face.clone().cross(right);
const directions=[.75,2.62,4.95].map(a=>right.clone().multiplyScalar(Math.cos(a)).addScaledVector(up,Math.sin(a)));
const p=source.attributes.position;
function vertex(i){
  const v=new V().fromBufferAttribute(p,i),x=v.dot(right),y=v.dot(up),z=v.dot(face);
  const u=x+.34*Math.sin(1.8*y+z*.32)+.23*Math.cos(6*y+x)+.24;
  const w=y+.28*Math.cos(2.3*x-z*.54)+.23*Math.sin(x*5-y)+.47;
  const q=right.clone().multiplyScalar(u).addScaledVector(up,w);
  return {v,d:directions.map(dir=>dir.dot(q))};
}
function clip(poly,owner,other){
  const out=[];
  for(let j=0;j<poly.length;j++){
    const a=poly[j],b=poly[(j+1)%poly.length];
    const h=a.d[owner]-a.d[other],k=b.d[owner]-b.d[other];
    if(h>=0)out.push(a);
    if((h<0)!==(k<0)){
      const t=h/(h-k);
      out.push({v:a.v.clone().lerp(b.v,t),d:a.d.map((x,i)=>x+t*(b.d[i]-x))});
    }
  }
  return out;
}
const key=v=>v.toArray().map(x=>Math.round(1e6*x)).join();
for(let id=0;id<3;id++){
  const rim=new Map(),shell=[],ore=[],colors=[],dir=directions[id];
  function edge(a,b){
    const l=key(a.v),r=key(b.v);
    if(!rim.delete(r+' '+l))rim.set(l+' '+r,[a,b]);
  }
  function chipped({v,d}){
    const margin=d[id]-Math.max(d[(id+1)%3],d[(id+2)%3]);
    const amount=1-T.MathUtils.smoothstep(margin,0,1.05);
    const width=.19+.084*Math.sin(v.x*4+v.y*3)+.036*Math.cos(v.z*7);
    return v.clone().multiplyScalar(1-.037*amount).addScaledVector(dir,width*amount);
  }
  for(let i=0;i<p.count;i+=3){
    let poly=[vertex(i),vertex(i+1),vertex(i+2)];
    for(let j=0;j<3;j++)if(j!==id)poly=clip(poly,id,j);
    for(let j=1;j+1<poly.length;j++){
      const a=poly[0],b=poly[j],c=poly[j+1];
      edge(a,b);edge(b,c);edge(c,a);
      shell.push(...chipped(a),...chipped(b),...chipped(c));
    }
  }
  // Under the chipped edge a dark lip drops to a thinner bronze layer.
  // The mating surfaces share the same ridges right to the centre.
  function layers(a){
    const v=a.v,noise=Math.cos(v.x*3+v.z*2);
    const fold=(scale,amplitude)=>v.clone().multiplyScalar(scale)
      .addScaledVector(right,amplitude*Math.sin(v.y*scale*1.8+v.z*.72))
      .addScaledVector(up,amplitude*Math.cos(v.x*1.1+v.y*scale))
      .addScaledVector(face,amplitude*.45*noise);
    return [chipped(a),v.clone().multiplyScalar(.922).addScaledVector(dir,.15),
      v.clone().multiplyScalar(.878+.021*noise),fold(.67,.22),fold(.43,.34),fold(.18,.13)];
  }
  const core=new V();
  for(const [a,b] of rim.values()){
    const l=layers(a),r=layers(b);
    const grit=.58+.42*Math.sin(a.v.x*51+a.v.y*38);
    const tones=[0x69402a,0xffa444,0x995126,0x593628,0x452f27,0x382722];
    for(let j=0;j<tones.length;j++){
      const col=new T.Color(tones[j]).multiplyScalar(.56+grit*.56);
      function faceTri(x,y,z){
        ore.push(...x,...y,...z);
        for(let k=0;k<3;k++)colors.push(col.r,col.g,col.b);
      }
      // Both halves use the same diagonal even though the rim reverses.
      if(j===tones.length-1)faceTri(r[j],l[j],core);
      else if(key(a.v)<key(b.v)){
        faceTri(r[j],l[j],l[j+1]);
        faceTri(r[j],l[j+1],r[j+1]);
      }else{
        faceTri(r[j],l[j],r[j+1]);
        faceTri(l[j],l[j+1],r[j+1]);
      }
    }
  }
  const skin=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(shell,3));
  const inside=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(ore,3));
  inside.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  skin.computeBoundingBox();
  const pivot=skin.boundingBox.getCenter(new V());
  for(const [part,g] of [['stone',skin],['ore',inside]]){
    g.translate(-pivot.x,-pivot.y,-pivot.z);
    g.computeVertexNormals();
    f.cast(part+id,g,part==='stone'?0x574f48:0xffffff,.43,.59,{direction:dir.toArray()});
    f.scene.listChildren().at(-1).setTranslation(pivot.toArray());
  }
  console.log(id,shell.length/9,ore.length/9);
}
await f.save('assets/opening/spoil/seam.glb');
