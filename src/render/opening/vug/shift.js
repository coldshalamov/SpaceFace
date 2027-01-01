import * as T from 'three';
import { looseBoot } from '../people.js';

export async function lastShift(rock,cast,lamp) {
  const boot=await looseBoot();
  boot.material.emissive.setHex(0);
  boot.rotation.set(.24,-.87,1.49);
  boot.scale.setScalar(1.65);
  boot.position.set(3.16,.18,23.8);
  const bit=cast.getObjectByName('bit1');
  bit.rotation.set(Math.PI/2,.25,-.85);
  bit.position.set(4.4,.22,24.98);
  bit.material=bit.material.clone();
  bit.material.emissive.setHex(0x000000);
  rock.cave.add(boot,bit);
  const floor=rock.deck;
  const haze=new T.Mesh(new T.PlaneGeometry(46,32).rotateX(-Math.PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{grain:{value:floor.material.map},time:{value:0},pool:{value:lamp.position},power:{value:0}},
    vertexShader:`varying vec3 p;varying vec2 st;
      void main(){st=uv;p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 p;varying vec2 st;uniform sampler2D grain;uniform vec3 pool;uniform float time,power;
      void main(){
        float cloud=texture2D(grain,st*vec2(1.6,3.7)+time*vec2(.008,-.003)).g;
        vec2 fade=smoothstep(vec2(0.),vec2(.21),min(st,1.-st));
        float beam=power*(1.-smoothstep(0.,7.,distance(pool,p)));
        float nearDeck=(1.-smoothstep(14.,24.,distance(cameraPosition,p)))*(1.-smoothstep(45.,49.,time));
        float grit=texture2D(grain,p.xz*.125).r;
        vec3 bounce=vec3(.09,.14,.2)*nearDeck*(.18+grit*2.8);
        gl_FragColor=vec4(vec3(.072,.093,.109)+bounce+vec3(.85,.58,.23)*beam,fade.x*fade.y*(.055+cloud*.36));
      }`
  }));
  haze.position.set(6,.87,30);
  rock.cave.add(haze);
  return now=>{
    haze.material.uniforms.time.value=now;
    haze.material.uniforms.power.value=Math.min(1,lamp.intensity/92);
  };
}
