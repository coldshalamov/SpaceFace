import * as T from 'three';
import { at } from '../well/kit.js';

// Three contiguous arcs peel off. Each grain has its own delay and lifetime.
export function shedding(root) {
  const geo=new T.BufferGeometry();
  const seed=[];
  for(let i=0;i<3012;i++) seed.push(i,i*.618034%1,i*.75487%1);
  geo.setAttribute('position',new T.Float32BufferAttribute(seed,3));
  const time=new T.Vector4();
  const points=at(root,new T.Points(geo,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{age:{value:time}},
    vertexShader:`uniform vec4 age;
      varying float heat;
      void main(){
        int k=int(position.x/1000.);
        float s=position.y, r=position.z;
        float t=age[k]-.38*s;
        vec3 p;
        if(k==3){
          float a=position.x*0.523599+age.w*.43;
          p=vec3(3.4*cos(a),1.+.68*sin(a*3.+age.w),3.4*sin(a));
          heat=.8+.35*sin(age.w*4.+a);
        }else{
          if(t<0. || t>1.2){gl_Position=vec4(2.,2.,2.,1.);return;}
          float a=2.0944*(float(k)+s);
          float f=t*(.8+.4*r);
          p=vec3(4.3*cos(a)+6.*sin(4.*f+a)*f,1.+sin(9.*f+a)*2.+r,4.3*sin(a)+19.*f);
          heat=1.-smoothstep(.18+.63*r,.43+.76*r,t);
        }
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((k==3?145.:51.)/max(1.,-eye.z),1.,10.);
      }`,
    fragmentShader:`varying float heat;
      void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(.16,.68,1.9,heat*(1.-smoothstep(.12,.5,d)));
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
