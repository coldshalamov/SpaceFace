import * as T from 'three';
import { at } from '../well/kit.js';

// Three contiguous arcs peel off. Each grain has its own delay and lifetime.
export function shedding(root) {
  const geo=new T.BufferGeometry();
  const seed=[];
  let state=612;
  const pick=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  let clump=0;
  for(let i=0;i<3012;i++) {
    if(i%19===0) clump=pick();
    seed.push(i,clump+.044*(pick()-.5),pick());
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(seed,3));
  const time=new T.Vector4();
  const points=at(root,new T.Points(geo,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{age:{value:time}},
    vertexShader:`uniform vec4 age;
      varying float heat,cold,spin;
      void main(){
        int k=int(position.x/1000.);
        float s=position.y, r=position.z;
        float t=age[k]-.38*s;
        cold=k==3 ? 0. : smoothstep(.09,.84,t+.17*r);
        spin=age.w*(4.+11.*r)+s*27.;
        vec3 p;
        if(k==3){
          float a=position.x*0.523599+age.w*.43;
          p=vec3(3.4*cos(a),1.+.68*sin(a*3.+age.w),3.4*sin(a));
          heat=.8+.35*sin(age.w*4.+a);
        }else{
          if(t<0. || t>1.2){gl_Position=vec4(2.,2.,2.,1.);return;}
          float a=2.0944*(float(k)+s);
          float f=t*(.68+.6*r);
          p=vec3(4.3*cos(a)+6.*sin(4.*f+a)*f,1.+sin(9.*f+a)*2.+r,4.3*sin(a)+19.*f);
          p.xy+=vec2(cos(spin),sin(spin))*(.14+.41*t);
          heat=(.43+.46*r)*(1.-smoothstep(.18+.53*r,.43+.67*r,t));
        }
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((k==3?170.:95.)*(.62+r*.65)/max(1.,-eye.z),1.,10.);
      }`,
    fragmentShader:`varying float heat,cold,spin;
      void main(){
        vec2 q=(gl_PointCoord-.5)*4.2;
        vec2 axis=vec2(cos(spin),sin(spin));
        float d=length(vec2(max(0.,abs(dot(q,axis))-.52),dot(q,vec2(-axis.y,axis.x))));
        float core=1.-smoothstep(.55,1.05,d);
        float halo=exp(-2.2*d*d)*.34*(1.-smoothstep(1.5,2.1,d));
        vec3 tint=mix(vec3(.035,.32,1.42),vec3(.28,.34,.42),cold);
        gl_FragColor=vec4(tint,heat*(core+halo));
      }`
  })));
  points.frustumCulled=false;
  return (b,p,now)=>{
    points.visible=!!b?.spent.close && !b.stand?.arrival;
    if(!points.visible) return;
    const {close,pull,shove}=b.spent;
    points.position.copy(p);
    time.set(now-close,now-(pull??1e8),now-(shove??1e8),now);
    geo.setDrawRange(0,shove?3012:3000);
  };
}
