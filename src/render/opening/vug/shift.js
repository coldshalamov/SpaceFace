import * as T from 'three';
import { looseBoot } from '../people.js';

// Old wheel ruts wind down to the bench. The overlay shares every floor vertex.
export async function lastShift(rock,cast,lamp) {
  const boot=await looseBoot();
  boot.rotation.set(.24,-.87,1.49);
  boot.scale.setScalar(1.65);
  boot.position.set(3.16,.18,23.8);
  const bit=cast.getObjectByName('bit1');
  bit.rotation.set(Math.PI/2,.25,-.85);
  bit.position.set(4.4,.22,24.98);
  bit.material=bit.material.clone();
  bit.material.emissive.setHex(0x372110);
  rock.cave.add(boot,bit);
  const floor=rock.deck;
  const marks=new T.Mesh(floor.geometry,new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    uniforms:{ore:{value:floor.material.map}},
    vertexShader:`varying vec3 p;
      void main(){p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 p; uniform sampler2D ore;
      void main(){
        vec2 rock=texture2D(ore,p.xz*.18).rg;
        float arc=p.x-3.7-.57*(p.z-23.)-.67*sin(.59*p.z);
        float groove=abs(abs(arc)-1.17+.09*rock.x);
        float tread=.52+.31*sin(p.z*21.+arc*8.);
        float wear=(1.-smoothstep(.08,.26,groove))*tread*(1.-smoothstep(6.,13.,abs(p.z-23.)));
        float glitter=texture2D(ore,p.xz*1.7).r;
        float vein=smoothstep(.32,.56,rock.x)*smoothstep(.18,.51,glitter);
        float alpha=min(.84,wear+.52*vein);
        gl_FragColor=vec4(mix(vec3(.078,.059,.042),vec3(.64,.37,.14),vein),alpha);
      }`
  }));
  floor.add(marks);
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
        gl_FragColor=vec4(vec3(.072,.093,.109)+vec3(.85,.58,.23)*beam,fade.x*fade.y*(.055+cloud*.36));
      }`
  }));
  haze.position.set(6,.87,30);
  rock.cave.add(haze);
  return now=>{
    haze.material.uniforms.time.value=now;
    haze.material.uniforms.power.value=Math.min(1,lamp.intensity/92);
  };
}
