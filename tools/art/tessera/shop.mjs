import * as T from 'three';
import {execFileSync} from 'node:child_process';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {readFileSync} from 'node:fs';
import {pipe,job} from './cast.mjs';

// Coordinates on a 3 x 5 signwriter's grid, split strokes at spaces.
const letters={
 A:'050210203235 0333',B:'05002031322202 22343505',C:'300001041535',
 D:'05002031342505',E:'30000535 0222',F:'050030 0222',G:'3000010415353212',
 H:'0005 3035 0232',I:'0030 1015 0535',L:'000535',N:'05003530',
 P:'05002031322202',R:'05002031322202 1235',S:'300002323505',T:'0030 1015',
 U:'000415253430',0:'102031342515040110',1:'011015 0525',2:'0130320535',
 4:'200333 3035',6:'301001041525343202','.':'1525'
};
export function shop(foundry){
  let pos=[],rgb=[],triangles=0;
  function add(c,geo){
    const g=geo.index?geo.toNonIndexed():geo;
    const p=g.attributes.position,color=new T.Color(c);
    for(let i=0;i<p.count;i++){
      pos.push(p.getX(i),p.getY(i),p.getZ(i));rgb.push(color.r,color.g,color.b);
    }
    triangles+=p.count/3;
  }
  function box(c,x,y,z,a,b,d,r=0){add(c,new T.BoxGeometry(a,b,d).rotateZ(r).translate(x,y,z));}
  function pin(c,x,y,z,r,d,n=12,axis='z'){
    const g=new T.CylinderGeometry(r,r,d,n);
    if(axis==='z')g.rotateX(Math.PI/2);
    if(axis==='x')g.rotateZ(Math.PI/2);
    add(c,g.translate(x,y,z));
  }
  function wire(c,r,points,n=5,steps){add(c,pipe(points,r,n,steps));}
  function plate(c,x,y,z,a,h,d,bevel=.03){
    const cmd='box('+[a,d,h]+') | bevel(all,'+bevel+')';
    const path=job+'rounds/stock.obj';
    execFileSync('sculta',['eval','-o',path,'-'],{input:cmd});
    const obj=readFileSync(path,'utf8');
    const g=new OBJLoader().parse(obj).children[0].geometry;
    add(c,g.rotateX(-Math.PI/2).translate(x,y,z));
  }
  function text(c,str,x,y,z,size,plane='front'){
    const u=size/5;
    for(const [i,ch] of [...str].entries())for(const stroke of (letters[ch]||'').split(' ')){
      for(let j=2;j<stroke.length;j+=2){
        const [a,b,d,e]=[...stroke.slice(j-2,j+2)].map(Number);
        const l=(i*4.4-str.length*2.2+.7+(a+d)/2)*u,h=(2.5-(b+e)/2)*u;
        const angle=Math.atan2(b-e,d-a),len=Math.hypot(d-a,e-b)*u;
        const g=new T.PlaneGeometry(len+.44*u,u*.69).rotateZ(angle).translate(l,h,0);
        if(plane==='back')g.rotateY(Math.PI);
        if(plane==='port')g.rotateX(-Math.PI/2).rotateY(Math.PI);
        if(plane==='top')g.rotateX(-Math.PI/2);
        if(plane==='bottom')g.rotateX(Math.PI/2);
        add(c,g.translate(x,y,z));
      }
    }
  }
  function finish(name,origin=[0,0,0],world=origin,metal=.43,rough=.59){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    g.translate(...origin.map(v=>-v));g.computeVertexNormals();
    foundry.cast(name,g,0xffffff,metal,rough);
    foundry.scene.listChildren().at(-1).setTranslation(world);
    pos=[];rgb=[];
  }
  return {add,box,pin,plate,wire,text,finish,count:()=>triangles};
}
