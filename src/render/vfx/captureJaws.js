import * as THREE from 'three';
import { createDynamicStream, publishDynamicPrefix } from '../dynamicBufferRanges.js';

// A cast yoke with two pivoting dogs. Local +X points toward the load.
// Each piece is a bevelled extrusion. Build one shared set of faces at startup.
function yoke() {
  const positions=[],colors=[],pivots=[];
  const steel=0x607989, iron=0x203744, edge=0xadc2c8, ochre=0xe18b30;
  function cast(points,y,depth,paint,hinge=0,bevel=.011) {
    const shape=new THREE.Shape();
    points.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));
    shape.closePath();
    const part=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:1,
      bevelThickness:bevel,bevelSize:bevel,steps:1});
    part.rotateX(-Math.PI/2);
    const p=part.attributes.position,c=new THREE.Color(paint);
    for(let i=0;i<p.count;i++){
      positions.push(p.getX(i),p.getY(i)+y,p.getZ(i));
      colors.push(c.r,c.g,c.b);
      pivots.push(hinge);
    }
    part.dispose();
  }
  cast([[-.14,-.24],[-.08,-.34],[.04,-.32],[.065,-.21],[.065,.21],[.04,.32],[-.08,.34],[-.14,.24]],-.08,.14,iron);
  cast([[-.12,-.19],[-.075,-.24],[.02,-.19],[.02,.19],[-.075,.24],[-.12,.19]],.063,.043,steel);
  cast([[-.084,-.14],[-.034,-.14],[-.034,.14],[-.084,.14]],.114,.012,iron,0,.004);
  for(const side of [-1,1]){
    const dog=[[-.075,.24],[.025,.345],[.265,.27],[.326,.15],[.263,.15],[.19,.205],[.009,.187]];
    cast(dog.map(([x,z])=>[x,z*side]),-.049,.145,steel,side);
    cast([[.006,.224],[.15,.228],[.172,.277],[.049,.315]].map(([x,z])=>[x,z*side]),.10,.017,ochre,side,.006);
    cast([[.215,.191],[.287,.158],[.25,.248],[.205,.257]].map(([x,z])=>[x,z*side]),.102,.014,edge,side,.004);
    for(const [size,y,paint] of [[.074,.112,iron],[.046,.147,edge]]){
      const points=Array.from({length:6},(_,i)=>[Math.cos(i*Math.PI/3)*size,.26*side+Math.sin(i*Math.PI/3)*size]);
      cast(points,y,.023,paint,0,.005);
    }
  }
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('hinge',new THREE.Float32BufferAttribute(pivots,1));
  g.computeVertexNormals();
  return g;
}

const vertexShader=/* glsl */`
attribute vec4 aSeat;
attribute vec3 aGrip;
attribute float hinge;
varying vec3 vNormal,vView,vPaint;
varying float vOpacity;
void main(){
  vec3 p=position, n=normal;
  float angle=hinge*aGrip.y;
  mat2 swivel=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
  vec2 pivot=vec2(0.,hinge*.26);
  p.xz=pivot+swivel*(p.xz-pivot);
  n.xz=swivel*n.xz;
  float yaw=aGrip.x;
  mat2 turn=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
  p.xz=turn*p.xz; n.xz=turn*n.xz;
  vec4 view=modelViewMatrix*vec4(aSeat.xyz+p*aSeat.w,1.);
  vView=-view.xyz;vNormal=normalMatrix*n;
  vPaint=color;vOpacity=aGrip.z;
  gl_Position=projectionMatrix*view;
}`;
const fragmentShader=/* glsl */`
varying vec3 vNormal,vView,vPaint;
varying float vOpacity;
void main(){
  vec3 n=normalize(vNormal), v=normalize(vView);
  vec3 key=normalize(vec3(-.43,.54,.72));
  float spec=pow(max(0.,dot(n,normalize(key+v))),22.);
  vec3 rim=vec3(.27,.49,.62)*pow(1.-max(0.,dot(n,v)),3.);
  vec3 c=vPaint*(.27+1.4*max(0.,dot(n,key)))+spec*.86+rim;
  gl_FragColor=vec4(c,vOpacity);
  #include <colorspace_fragment>
}`;

export class CaptureJaws {
  constructor(parent) {
    const geometry=yoke();
    this.stream=createDynamicStream(geometry,96,{aSeat:4,aGrip:3});
    this.mesh=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
      name:'SF_CaptureJaws',vertexShader,fragmentShader,vertexColors:true,transparent:true,
      depthTest:true,depthWrite:true,toneMapped:false,
    }));
    this.mesh.renderOrder=15;
    this.mesh.name='SF_CaptureJaws';
    this.mesh.frustumCulled=false;
    this.count=0;
    this.end();
    parent.add(this.mesh);
  }
  seat(x,y,z,r,angle,open,opacity){
    if(opacity<.01||this.count>=this.stream.count)return;
    const b=this.stream.array;
    let j=this.count++*7;
    b[j++]=x;b[j++]=y;b[j++]=z;b[j++]=r;
    b[j++]=angle+Math.PI;b[j++]=open*.97;b[j]=opacity;
  }
  reproject(dx,dz){
    const b=this.stream.array;
    for(let i=0;i<this.count*7;i+=7){b[i]+=dx;b[i+2]+=dz;}
    publishDynamicPrefix(this.stream,this.count);
  }
  end(){
    this.mesh.geometry.instanceCount=this.count;
    this.mesh.visible=this.count>0;
    publishDynamicPrefix(this.stream,this.count);
  }
  dispose(){
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}