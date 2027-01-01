import * as T from 'three';
import { createBody, MAX, shape, STRIDE } from './shape.js';
import { smoothstep } from '../../friendShape.js';

// Display-referred, after the grade. No additive light. The last instance
// is always on the glass, including when everything else has gone.
const vertexShader = `
  attribute vec4 blade;
  attribute vec2 face;
  uniform vec2 resolution, pointer;
  varying vec2 local, facet;
  varying float widthPx;
  void main(){
    local = position.xy;
    facet = face;
    if(face.y > 2.5){
      gl_Position = vec4(pointer + local*22./resolution,-1.,1.);
      widthPx = 11.;
      return;
    }
    vec4 c = projectionMatrix * modelViewMatrix * vec4(blade.x,0.,-blade.y,1.);
    vec4 t = projectionMatrix * modelViewMatrix * vec4(blade.z,0.,-blade.w,0.);
    vec2 axis = (t.xy - c.xy*t.w/c.w)*resolution*.5/c.w;
    float len = length(axis);
    vec2 along = axis/max(.00001,len);
    widthPx = max(1.1,len/12.);
    vec2 offset = along*local.x*len*.5 + vec2(-along.y,along.x)*local.y*widthPx;
    c.xy += offset*2.*c.w/resolution;
    gl_Position = c;
  }`;

const fragmentShader = `
  uniform float blue, work, dim, look, fade;
  uniform vec2 drift;
  varying vec2 local, facet;
  varying float widthPx;
  void main(){
    if(facet.y>2.5){
      float r=length(local);
      float cut=step(.33,local.x)*step(abs(local.y+.57*local.x),.085);
      float bulb=(1.-smoothstep(.31,.41,r))*(1.-cut);
      float ring=1.-smoothstep(.026,.095,abs(r-.54));
      vec3 glass=mix(vec3(.15,.67,1.),vec3(.83,.96,1.),bulb);
      gl_FragColor=vec4(glass*(1.-.24*dim),max(bulb,max(.84*ring*(1.-cut),.52*exp(-4.*r)))*fade);
      return;
    }
    float edge = abs(local.y)+max(0.,abs(local.x)-.63)*2.7;
    if(edge>1.) discard;
    vec2 p=gl_FragCoord.xy+drift;
    // Rows converge toward a vanishing line fixed behind the screen.
    float z=1.+abs(p.y-390.)*.002;
    vec2 cell=vec2((p.x-640.)/(6.*z),log(z)*123.);
    vec2 q=fract(cell)-.5;
    float hall=1.-smoothstep(.08,.24,length(q*vec2(1.,.6)));
    float tide=.5+.5*sin(.038*p.x+.063*p.y+2.*sin(.024*p.x));
    vec3 deep=vec3(176.,75.,255.)/255.;
    vec3 nearLight=vec3(255.,61.,219.)/255.;
    vec3 lip=vec3(255.,227.,251.)/255.;
    vec3 ink=vec3(8.,0.,10.)/255.;
    float reveal=facet.y;
    if(look==1.) reveal=.62+.36*facet.x;
    if(look==2.) reveal*=.52+.45*hall;
    vec3 pearl=mix(deep,nearLight,smoothstep(.1,.8,tide+facet.x*.24));
    float rim=smoothstep(.12,.64,local.y+max(0.,abs(local.x)-.65)*2.);
    float shine=clamp(.08+.28*tide+.53*hall+rim*.85,0.,1.);
    if(look==0.) reveal=smoothstep(.22,.79,reveal)*.91+.09;
    vec3 c=mix(ink,pearl,shine*reveal);
    c=mix(c,lip,smoothstep(.89,1.,reveal)*rim*.64);
    vec3 friendLight=mix(vec3(63.,208.,255.),vec3(140.,123.,255.),work)/255.;
    c=mix(c,friendLight*(.38+.62*reveal)+.2*rim,blue);
    if(facet.y>1.5) c=vec3(1.,.75,.14);
    gl_FragColor=vec4(c,fade*(1.-smoothstep(.65,1.2,edge)));
  }`;

export function createThing() {
  const body = createBody();
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2, 2));
  const stream = new T.InstancedInterleavedBuffer(new Float32Array((MAX+1)*STRIDE), STRIDE);
  stream.setUsage(T.DynamicDrawUsage);
  body.data = stream.array.subarray(0, MAX*STRIDE);
  geometry.setAttribute('blade', new T.InterleavedBufferAttribute(stream, 4, 0));
  geometry.setAttribute('face', new T.InterleavedBufferAttribute(stream, 2, 4));
  const u = {
    pointer: { value: new T.Vector2() }, resolution: { value: new T.Vector2() },
    drift: { value: new T.Vector2() }, blue: { value: 0 }, work: { value: 0 },
    dim: { value: 0 }, look: { value: 0 }, fade: { value: 1 },
  };
  const material = new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u,
    transparent: true, depthTest: true, depthWrite: false, toneMapped: false });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const projected = new T.Vector3();
  return {
    body, mesh,
    // Supply hand.nx,ny directly from the pointer for tilted/chase views.
    // The returned share belongs in today's createPointerFrame().fade.
    update(input, camera, width, height, look = 0) {
      shape(body, input);
      const { hand, mood } = input;
      const share = ['companion','fed','working','grown'].includes(mood)
        ? smoothstep((body.count - 120) / 200) * (1 - smoothstep((body.count - 320) / 160)) : 0;
      u.fade.value = 1 - share;
      mesh.visible = share < 1;
      u.resolution.value.set(width, height);
      projected.set(hand.x, 0, -hand.y).project(camera);
      u.pointer.value.set(hand.nx ?? projected.x, hand.ny ?? projected.y);
      u.drift.value.set(camera.position.x, -camera.position.z).multiplyScalar(input.pxPerM / 50);
      u.blue.value = body.blue;
      u.work.value = mood === 'working' ? 1 : 0;
      u.dim.value = body.dim;
      u.look.value = look;
      geometry.instanceCount = body.count + 1;
      stream.array[geometry.instanceCount * STRIDE - 1] = 3;
      stream.clearUpdateRanges();
      stream.addUpdateRange(0, geometry.instanceCount * STRIDE);
      stream.needsUpdate = true;
      return share;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
