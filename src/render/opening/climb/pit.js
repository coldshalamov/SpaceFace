import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';
import { at, hull, mesh } from '../well/kit.js';

// A section through the quarry. The north end drops away below the queue.
export function floorAt(d) {
  return -24-94*T.MathUtils.smoothstep(d,640,1540)-42*(1-T.MathUtils.smoothstep(d,-40,150));
}

export function stock(root,part,n) {
  const batch=at(root,new T.InstancedMesh(part.geometry,part.material,n));
  const pose=new T.Object3D();
  batch.count=0;
  return (x,y,z,sx=1,sy=1,sz=1,yaw=0,roll=0,pitch=0) => {
    pose.position.set(x,y,z);
    pose.scale.set(sx,sy,sz);
    pose.rotation.set(pitch,yaw,roll,'YXZ');
    pose.updateMatrix();
    batch.setMatrixAt(batch.count++,pose.matrix);
  };
}

export async function quarry(root,kit) {
  const [stone,wreck]=await Promise.all([
    hull('places/place_asteroid_rock_a',2,2),hull('places/place_ceres_bait_wreck',20,2),
  ]);
  let seed=612;
  function rand() {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const rock=kit.rock.clone();
  rock.color.setRGB(.31,.28,.265);
  stone.updateMatrixWorld(true);
  const blocks=stone.children.map(m=>{
    const g=m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    return g.applyMatrix4(m.matrixWorld);
  });
  const stonePart={geometry:mergeGeometries(blocks),material:rock};
  for(const g of blocks) g.dispose();
  const block=stock(root,stonePart,380);
  const grit=stock(root,stonePart,720);
  const bore=stock(root,{geometry:new T.CircleGeometry(.14,7),material:kit.dark},1600);
  const hopper=stock(root,kit.carriers.cage,22);
  const belt=stock(root,kit.fragments.length1,8);
  const lamp=stock(root,kit.carriers.cabin,12);
  const cable=stock(root,{geometry:new T.CylinderGeometry(.12,.12,1,6),material:kit.dark},60);
  const xyz=[],uv=[],colors=[],indices=[];
  const section=[0,4,8,9,13,14,17,20,26,30,32,34,36,40,44,50,61,65,67,69,72,78,89,96,99,103,106,111,125,148,152,155,159,166,207,300];
  for (const side of [-1,1]) {
    // Adjacent blasts meet at different heights and leave a scalloped crest.
    const cuts=Array.from({length:4},()=>Array.from({length:75},()=>({
      bite:rand()*9, drop:rand()*8, ledge:rand()*5-2, seam:rand()*17,
    })));
    const start=xyz.length/3;
    for (let i=0;i<=450;i++) {
      const d=i*4-140, z=-1340-d, base=floorAt(d);
      const slump=side===1 ? Math.max(0,1-Math.abs(d-323)/55) : 0;
      const offset=side*Math.min(9,Math.abs(d-480)*.04)+4;
      const cutback=side<0 ? 20*Math.max(0,1-Math.abs(d-370)/135)
        : 31*T.MathUtils.smoothstep(d,435,530);
      for (const [j,u] of section.entries()) {
        const tier=Number(u>=40)+Number(u>=72)+Number(u>=106)+Number(u>=159);
        const face=[32,34,36,40,65,67,69,72,99,103,106,152,155,159].includes(u);
        const row=u<61?0:u<96?1:u<140?2:3;
        const cut=cuts[row][Math.floor(i/7)];
        const foot=[32,65,99,152][row];
        const scar=Math.max(0,1-Math.abs(i%7*4-cut.seam)/10);
        const lip=T.MathUtils.smoothstep(u,foot-4,foot+6);
        const dx=(face ? rand()*1.8 : 0)+lip*(cut.bite*scar+cut.ledge);
        const x=u+Math.min(1,u/30)*offset+dx+cutback*T.MathUtils.smoothstep(u,18,46);
        let h=tier*16;
        if (face) {

          h=16*([32,65,99,152].indexOf(foot)+(u-foot)/(foot===99||foot===152?7:8))+rand()*2;
        }
        // The ramp occupies one cut on the west wall.
        if (side<0 && u>=40 && u<=61) h+=16*T.MathUtils.smoothstep(d,170,380);
        if (side>0 && u>=26 && u<=89) h=T.MathUtils.lerp(h,(u-26)*.52,slump);
        const track=u===9 || u===13;
        // The exhausted upper cuts terminate at different survey lines.
        h-=16*T.MathUtils.smoothstep(u,112,160)*T.MathUtils.smoothstep(d,190+side*125,365+side*125);
        h-=16*T.MathUtils.smoothstep(u,77,110)*T.MathUtils.smoothstep(d,410-side*120,590-side*120);
        h+=lip*(cut.ledge-scar*cut.drop+rand()*1.3);
        if(face && lip>.7 && i%14===3 && row<3 && d<1300) {
          block(side*x,base+h,z,3.1,2.5,4.4,d,.4);
        }
        const wet=track && (Math.abs(d-270)<22 || Math.abs(d-506)<55);
        const tone=(face ? .46+rand()*.47:track ? .63:.79+rand()*.17)*(wet ? .36:1);
        xyz.push(side*x,base+h+(rand()-.5)*(track ? .12:.55),z);
        colors.push(tone,tone*(face ? .86:.97),tone*(face ? .79:1.04));
        uv.push(x/19,d/19);
        if (i && j) {
          const a=start+i*section.length+j,b=a-section.length;
          if(side>0) indices.push(b-1,b,a,a,a-1,b-1);
          else indices.push(a,b,b-1,b-1,a-1,a);
        }
      }
    }
    for(let i=0;i<90;i++) {
      const d=rand()*1470, z=-1340-d, level=d>370 ? 0 : i%3;
      const x=[30,63,97][level]+side*Math.min(9,Math.abs(d-480)*.04)+4;
      const y=floorAt(d)+16*level+(level===1 && side<0 ? 16*T.MathUtils.smoothstep(d,170,380) : 0);
      const size=1+rand()*4;
      const yaw=rand()*6;
      block(side*x,y+size*.2,z,size*1.2,size*.79,size,yaw,.5);
      for(let k=0;k<4;k++) {
        const r=.16+rand()**3*1.1;
        grit(side*(x-rand()*8),y+r*.18,z+rand()*12-6,r,r*.72,r*1.5,rand()*6);
      }
    }
    for(let d=18;d<1250;d+=85) {
      const x=side*(45+side*Math.min(9,Math.abs(d-480)*.04));
      for(let i=0;i<29;i++) {
        const along=d+i*1.25;
        bore(x,floorAt(along)+16.34,-1340-along,1,1,1,0,0,-Math.PI/2);
      }
      if (d%2) hopper(side*22,floorAt(d)+1,-1340-d,1,1,1,d,.6);
    }
  }
  const g=new T.BufferGeometry();
  for(const [key,data,n] of [['position',xyz,3],['color',colors,3],['uv',uv,2]]) {
    g.setAttribute(key,new T.Float32BufferAttribute(data,n));
  }
  g.setIndex(indices);
  // Separate the shoulders from the walls. Project steep triangles in height
  // and distance along the cut, so a vertical metre gets a metre of stone.
  const land=g.toNonIndexed();
  land.computeVertexNormals();
  const {position,normal,uv:tex}=land.attributes;
  for(let i=0;i<position.count;i++) {
    if(Math.abs(normal.getY(i))<.74) {
      tex.setXY(i,position.getY(i)/19,position.getZ(i)/19);
    }
  }
  g.dispose();
  const wall=rock.clone();
  wall.vertexColors=true;
  mesh(root,land,wall);
  const slick=rock.clone();
  slick.roughnessMap=null;
  slick.roughness=.19;
  slick.color.setRGB(.065,.058,.05);
  const puddle=new T.CircleGeometry(1,37);
  const rim=puddle.attributes.position;
  for(let k=1;k<rim.count;k++) {
    const angle=2*Math.PI*(k-1)/37;
    const r=.84+.18*Math.cos(angle*5)+.12*Math.sin(angle*11);
    rim.setXY(k,r*rim.getX(k),r*rim.getY(k));
  }
  const stains=stock(root,{geometry:puddle,material:slick},22);
  for(let i=0;i<22;i++) {
    const d=170+rand()*440;
    stains(rand()*30-15,floorAt(d)+.23,-1340-d,1+rand()*3,3+rand()*9,1,rand()*.4,0,-Math.PI/2);
  }
  // The broken conveyor stops at the slide. The cable bundle continues.
  const legs=stock(root,kit.fragments.length1,14);
  for(let i=0;i<7;i++) {
    const z=-1460-59*i;
    if(i!==3) belt(49,-5,z,2.78,.8,.82,Math.PI/2,i===2?-.3:0);
    lamp(49,-6,z+23);
    for(const dz of [-23,23]) legs(49,-15,z+dz,.91,.64,.67,0,Math.PI/2);
    for(let k=0;k<3;k++) cable(46+k*.44,-6,z,1,60,1,0,0,Math.PI/2);
  }
  const ruin=at(root,new T.Group(),23,-22,-1660);
  ruin.add(wreck);
  ruin.rotation.set(.21,.73,-.4);
  const batches=[];
  root.traverse(m=>{
    if(!m.isInstancedMesh) return;
    const matrices=m.instanceMatrix.array.slice(0,m.count*16);
    m.frustumCulled=false;
    batches.push({m,matrices});
  });
  const view=new T.Frustum(),vp=new T.Matrix4(),bound=new T.Sphere();
  return camera=>{
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    ruin.visible=camera.position.z>-1710 && camera.position.z<-1440;
    for(const {m,matrices} of batches) {
      m.count=0;
      for(let i=0;i<matrices.length;i+=16) {
        bound.center.fromArray(matrices,i+12);
        bound.radius=m.geometry===stonePart.geometry ? Math.hypot(matrices[i],matrices[i+1],matrices[i+2])*1.6 : 34;
        const range=Math.min(260,33+bound.radius*15);
        if(camera.position.distanceToSquared(bound.center)>range*range || !view.intersectsSphere(bound)) continue;
        const dst=m.count++*16;
        for(let j=0;j<16;j++) m.instanceMatrix.array[dst+j]=matrices[i+j];
      }
      m.visible=m.count>0;
      if(m.visible) m.instanceMatrix.needsUpdate=true;
    }
  };
}
