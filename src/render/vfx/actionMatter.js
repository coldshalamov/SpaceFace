import * as THREE from 'three';
import { shearDensity } from './shearDensity.js';
import { createDynamicStream, publishDynamicPrefix } from '../dynamicBufferRanges.js';

// One compact stream for contact sparks, electrical segments and suspended dust.
// Each segment has two 3D endpoints. Expand across its projected axis only, so
// transfer grains can cross a vertical gap and still land on the right socket.
const vertexShader = /* glsl */`
attribute vec4 aStart, aEnd, aLight;
varying vec2 vLocal;
varying vec4 vLight;
varying float vKind;
void main(){
  vec3 a=(modelViewMatrix*vec4(aStart.xyz,1.)).xyz;
  vec3 b=(modelViewMatrix*vec4(aEnd.xyz,1.)).xyz;
  // Round light and dust footprints face the lens even in chase view.
  if(aEnd.w>.5 && aEnd.w<2.5){
    vec3 center=(a+b)*.5;
    a=center-vec3(aStart.w,0.,0.);
    b=center+vec3(aStart.w,0.,0.);
  }
  vec2 d=b.xy-a.xy;
  vec2 along=dot(d,d)>.0000001 ? normalize(d) : vec2(1.,0.);
  vec3 p=mix(a,b,position.x*.5+.5);
  if(aEnd.w>4.5){
    vec2 axis=normalize(aEnd.xz-aStart.xz);
    p+=mat3(modelViewMatrix)*vec3(-axis.y,0.,axis.x)*position.y*aStart.w;
  }else p.xy+=vec2(-along.y,along.x)*position.y*aStart.w;
  gl_Position=projectionMatrix*vec4(p,1.);
  vLocal=position.xy; vLight=aLight; vKind=aEnd.w;
}`;

const fragmentShader = /* glsl */`
uniform sampler2D density;
varying vec2 vLocal;
varying vec4 vLight;
varying float vKind;
void main(){
  float x=abs(vLocal.x),y=abs(vLocal.y);
  float opacity,absorption=0.;
  vec3 c=vLight.rgb;
  if(vKind<.5){
    float d=y*(1.15-.45*vLocal.x);
    float profile=exp(-d*d*5.)*.20+1.-smoothstep(.04,.11+min(.48,fwidth(d)*.48),d);
    opacity=profile*(1.-smoothstep(.84,1.,x));
  }else if(vKind<1.5){
    float r=length(vLocal);
    opacity=(1.-smoothstep(.0,1.,r))/(1.+19.*r*r);
  }else if(vKind<2.5){
    absorption=.88;
    opacity=1.-smoothstep(.06,.98,length(vLocal)); c*=.65+.52*vLocal.y;
  }else if(vKind<3.5){
    opacity=(1.-smoothstep(.27,.88,y+.28*x))*(1.-smoothstep(.50,1.,x));
  }else if(vKind<4.5){
    // Two sheets of entrained mass drift at different speeds. Compression
    // at both ports leaves the broadest eddies in the middle of the gap.
    float u=vLocal.x*.5+.5, t=c.r;
    float spread=.17+.81*(1.-x*x);
    float v=vLocal.y/spread-.19*sin(6.*u-5.*t);
    float a=texture2D(density,vec2(.53*u-.68*t,.5+v*.47)).r;
    float b=texture2D(density,vec2(.88*u-.92*t,.5-v*.62+.06*cos(9.*u-7.*t))).r;
    float load=.5+.5*cos(12.566*(u-t*1.27));
    opacity=(.64*a+.34*b+.08*exp(-v*v*12.))*(.27+.68*load)*(1.-smoothstep(.83,1.,x));
    c=mix(vec3(.035,.31,.91),vec3(1.2,2.2,2.9),a*a*load);
  }else{
    // Evaluate the whole front in polar coordinates. Each pixel belongs
    // to a single compression curve, including the thin specular lip.
    vec2 q=vec2(.59+.56*vLocal.x,vLocal.y*1.1);
    float a=atan(q.y,q.x), r=length(q);
    float edge=1.+.022*sin(8.*a+c.g)+.012*sin(13.*a-c.g);
    float d=edge-r, aa=max(.002,fwidth(r));
    float lip=1.-smoothstep(.001,.001+aa,abs(d));
    float v=(d-.09)*2.55;
    float cloud=texture2D(density,vec2(.38*a+c.g,.5+v)).r;
    float fine=texture2D(density,vec2(.62*a+c.g+.23*c.r,.5-v*.71+.06*sin(a*14.-c.r*6.))).r;
    float fade=(1.-smoothstep(.58,1.19,abs(a)))*(1.-smoothstep(.88,1.,y));
    float vapor=(cloud*.37+fine*.17)*smoothstep(-.02,.08,d);
    opacity=fade*(lip*(.36+.32*cos(6.*a-5.*c.r))+.24*exp(-abs(d)*59.)+vapor);
    c=mix(vec3(.14,.45,.79),vec3(1.4,1.9,2.1),lip);
  }
  float energy=opacity*vLight.a;
  gl_FragColor=vec4(c*energy,energy*absorption);
  #include <colorspace_fragment>
}`;

const CAPACITY = 4096;
export const ARC=0, LIGHT=1, DUST=2, SPARK=3, FLOW=4, FRONT=5;
export class ActionMatter {
  constructor(parent) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([
      -1,-1,0, 1,-1,0, 1,1,0, -1,1,0,
    ],3));
    geometry.setIndex([0,1,2,0,2,3]);
    this.stream=createDynamicStream(geometry,CAPACITY,{aStart:4,aEnd:4,aLight:4});
    this.density=new THREE.DataTexture(shearDensity,512,128,THREE.RedFormat);
    this.density.wrapS=THREE.RepeatWrapping;
    this.density.magFilter=THREE.LinearFilter;
    this.density.minFilter=THREE.LinearMipmapLinearFilter;
    this.density.generateMipmaps=true;
    this.density.needsUpdate=true;
    this.mesh=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
      uniforms:{density:{value:this.density}},
      name:'SF_ActionMatter',vertexShader,fragmentShader,transparent:true,
      premultipliedAlpha:true,depthWrite:false,side:THREE.DoubleSide,
      forceSinglePass:true,toneMapped:false,
    }));
    this.mesh.name='SF_ActionMatter';
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=18;
    this.count=0;
    this.mesh.visible=false;
    geometry.instanceCount=0;
    parent.add(this.mesh);
  }
  begin(active) {
    this.count=0;
    // Every active slot keeps a share when the pool is crowded.
    this.allowance=Math.floor(CAPACITY/Math.max(1,active));
  }
  end() {
    this.mesh.visible=this.count>0;
    this.mesh.geometry.instanceCount=this.count;
    publishDynamicPrefix(this.stream,this.count);
  }
  line(x,y,z,u,v,w,width,kind,color,strength) {
    const alpha=strength*this.gain;
    if(this.count>=this.limit||alpha<.002)return;
    const b=this.stream.array;
    let j=this.count++*12;
    b[j++]=x;b[j++]=y;b[j++]=z;b[j++]=width;
    b[j++]=u;b[j++]=v;b[j++]=w;b[j++]=kind;
    b[j++]=color[0];b[j++]=color[1];b[j++]=color[2];b[j]=alpha;
  }
  mark(x,y,z,angle,halfLength,width,kind,color,strength) {
    const dx=Math.cos(angle)*halfLength,dz=Math.sin(angle)*halfLength;
    this.line(x-dx,y,z-dz,x+dx,y,z+dz,width,kind,color,strength);
  }
  dot(x,y,z,r,color,strength,kind=LIGHT) {
    this.line(x-r,y,z,x+r,y,z,r,kind,color,strength);
  }
  reproject(dx,dz) {
    const b=this.stream.array;
    for(let j=0;j<this.count*12;j+=12){
      b[j]+=dx;b[j+2]+=dz;b[j+4]+=dx;b[j+6]+=dz;
    }
    publishDynamicPrefix(this.stream,this.count);
  }
  dispose() {
    this.density.dispose();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
