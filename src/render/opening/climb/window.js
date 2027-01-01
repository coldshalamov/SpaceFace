import * as T from 'three';
import { at,mesh } from '../well/kit.js';

// The slit on the back of 612, in the same tilted plane as the rear plate.
export function lastBreath(root,kit) {
  const frame=at(root,new T.Group());
  const clock={value:0};
  mesh(frame,new T.BoxGeometry(1.27,.59,.08),kit.iron);
  mesh(frame,new T.BoxGeometry(1.19,.51,.04),kit.dark,0,0,.05);
  mesh(frame,new T.PlaneGeometry(1.11,.42),new T.ShaderMaterial({
    uniforms:{age:clock},
    vertexShader:`varying vec2 u;
      void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 u;
      uniform float age;
      float hash(vec2 p){return fract(sin(dot(p,vec2(37.1,113.7)))*43758.54);}
      float noise(vec2 p){
        vec2 i=floor(p), f=smoothstep(vec2(0.),vec2(1.),fract(p));
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=(u-.5)*vec2(2.64,1.);
        float pulse=1.-exp(-.85*age);
        float beat=.5+.5*cos(18.*pulse);
        vec3 glass=vec3(.012,.024,.033)+vec3(.009,.19,.68)*beat*
          exp(-8.*length(p-vec2(.28*sin(pulse*7.),.03)));
        float d=min(1.32-abs(p.x),.5-abs(p.y));
        vec2 q=p*16.;
        float ice=noise(q)*.12+noise(q*3.)*.08+noise(q*13.)*.045;
        float edge=.34*smoothstep(0.,3.3,age)+ice-.12;
        float vein=abs(fract((p.x+p.y*.48)*44.+noise(q)*2.)-.5);
        float frost=1.-smoothstep(edge-.055,edge+.04,d+.07*vein);
        vec3 tint=vec3(.53,.75,.88)*(.24+ice*3.+.38*vein);
        gl_FragColor=vec4(mix(glass,tint,frost),1.);
      }`
  }),0,.018,.075);
  const meter=at(frame,new T.InstancedMesh(new T.BoxGeometry(.032,.046,.018),kit.amber,19));
  const matrix=new T.Matrix4();
  for(let i=0;i<19;i++) meter.setMatrixAt(i,matrix.makeTranslation((i-9)*.047,-.232,.083));
  return (s,p,now)=>{
    const age=now-s?.arrival-4.8;
    frame.visible=!!s?.arrival && age<8;
    if(!frame.visible) return;
    frame.position.set(p.x,.31,p.z+2.42);
    frame.rotation.x=-.12;
    clock.value=Math.max(0,age);
    meter.count=Math.max(0,19-Math.floor(19*T.MathUtils.smoothstep(age,0,3.13)));
  };
}
