import * as T from 'three';
import { at,mesh } from '../well/kit.js';

export function chaseLights(arch,kit) {
  const count=144, arc=2*Math.PI/count;
  const head={value:0};
  // Rolled steel lips stand proud of the glazing.
  for(const r of [22.42,23.58]) mesh(arch,new T.TorusGeometry(r,.16,7,144),kit.trim,0,0,2.95);
  const cover=new T.ShaderMaterial({
    uniforms:{head},
    vertexShader:`varying vec2 pane;
      flat varying float cell;
      void main(){
        pane=uv;
        cell=float(gl_InstanceID);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform float head;
      varying vec2 pane;
      flat varying float cell;
      void main(){
        vec2 p=pane-.5;
        float grit=fract(sin(dot(floor(pane*164.),vec2(11.7,81.3))+cell)*4198.);
        float score=abs(fract(5.*p.y+2.*p.x+cell*.7)-.5);
        float scratch=(1.-smoothstep(.002,.023,score))*step(.35,grit);
        float dead=1.-step(.5,mod(cell,6.));
        float trail=mod(head-cell+144.,144.);
        float hot=(.095+2.5*exp(-trail*.067))*(1.-dead);
        float wick=exp(-19.*abs(p.y))*(1.-smoothstep(.27,.43,abs(p.x)));
        float rib=.5+.5*cos(54.*p.x);
        vec3 glass=vec3(.046,.048,.043)*(.4+grit+rib*.42)+scratch*.17;
        vec3 light=vec3(1.,.54,.17)*hot*(wick*4.+.38+rib*.12);
        gl_FragColor=vec4(glass+light,1.);
      }`
  });
  const panes=at(arch,new T.InstancedMesh(new T.BoxGeometry(.93,1,.16),cover,count));
  const pose=new T.Object3D();
  for(let i=0;i<count;i++) {
    const a=i*arc;
    pose.position.set(23*Math.cos(a),23*Math.sin(a),2.91);
    pose.rotation.z=a;
    pose.updateMatrix();
    panes.setMatrixAt(i,pose.matrix);
  }
  const sparks=at(arch,new T.InstancedMesh(new T.BoxGeometry(.035,.035,.5),kit.amber,24));
  sparks.frustumCulled=false;
  return (s,now,light)=>{
    const t=now-s.docked;
    const i=head.value=Math.floor(96+8*t+2.4*t*t)%count;
    const a=arc*i;
    const bad=i-i%6, phase=(i%6)/6;
    sparks.visible=phase<.65 && bad%18===0;
    if(sparks.visible) for(let j=0;j<24;j++){
      const r=23-phase*(1+j%9);
      const b=arc*bad+phase*Math.sin(j)*.18;
      pose.position.set(r*Math.cos(b),r*Math.sin(b),3.2+phase*(j%7));
      pose.rotation.set(j,b+j,0);
      pose.updateMatrix();
      sparks.setMatrixAt(j,pose.matrix);
    }
    sparks.instanceMatrix.needsUpdate=true;
    light.color.setHex(0xffb85a);
    light.position.set(s.runner.x-16+23*Math.cos(a),1+23*Math.sin(a),s.runner.z+3);
    light.distance=55;
    light.intensity=4200+2800*(1-phase);
  };
}
