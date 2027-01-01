import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { people } from '../people.js';

function grating(steel) {
  const parts=[];
  for(let i=0;i<23;i++){
    const bent=i===8 || i===9;
    const bar=new RoundedBoxGeometry(.16,.31,10,bent?7:1,.037);
    const {position,uv}=bar.attributes;
    for(let j=0;j<position.count;j++){
      const z=position.getZ(j);
      uv.setXY(j,z*.49,.073*i+position.getY(j));
      const crush=bent ? Math.max(0,1-Math.abs(z-.6)*.35) : 0;
      position.setY(j,position.getY(j)+crush*(i===8?.96:.62));
      position.setX(j,position.getX(j)+crush*(i===8?-.25:.23));
    }
    if(bent) bar.computeVertexNormals();
    parts.push(bar.translate((i-22)*.47,0,0));
  }
  for(const z of [-5,-3.25,-1.5,.25,2,3.75,5]){
    parts.push(new RoundedBoxGeometry(10.63,.24,.16,1,.03).translate(-5.17,-.19,z));
  }
  for(const x of [-10.48,.14]) parts.push(new RoundedBoxGeometry(.23,.54,10.32,1,.04).translate(x,-.1,0));
  const mesh=new T.Mesh(mergeGeometries(parts),steel);
  for(const g of parts)g.dispose();
  return mesh;
}

export async function landing(floor) {
  const [crew,map]=await Promise.all([people(),new T.TextureLoader().loadAsync('./assets/opening/cabinet/grime.webp')]);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.colorSpace=T.SRGBColorSpace;
  const steel=new T.MeshStandardMaterial({map,color:0x89563c,metalness:.54,roughness:.77,roughnessMap:map});
  const grate=grating(steel);
  const plate=new T.Mesh(new RoundedBoxGeometry(2.2,.19,3.1,2,.05),steel);
  floor.add(grate,plate,crew.root);
  const g=new T.BufferGeometry(), dust=new Float32Array(660*3);
  g.setAttribute('position',new T.BufferAttribute(dust,3));
  const haze=new T.Points(g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{age:{value:0}},
    vertexShader:`uniform float age; varying float fade;
      void main(){
        float i=float(gl_VertexID);
        float a=i*2.39996;
        float t=max(0.,age-.28*fract(i*.731));
        float r=(1.-exp(-t*2.1))*(1.+5.*fract(i*.357));
        vec3 p=vec3(cos(a)*r,.13+sin(min(t*2.,3.14))*(.18+fract(i*.618)),sin(a)*r);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=(i<120.?35.:3.)*16./max(1.,gl_Position.w);
        fade=smoothstep(0.,.16,t)*(1.-smoothstep(.32,1.67,t))*(i<120.?.14:.57);
      }`,
    fragmentShader:`varying float fade;
      void main(){gl_FragColor=vec4(1.,.42,.21,fade*(1.-smoothstep(0.,.5,length(gl_PointCoord-.5))));}`
  }));
  haze.position.set(-5.6,0,4.7);
  haze.frustumCulled=false;
  floor.add(haze);
  const person=new T.Object3D();
  const workers=[[602,-3.6,8,.05],[611,-1.4,9.1,.27],[624,5.6,8.9,.49]];
  function update(t,lid,camera){
    const kick=lid ? T.MathUtils.smoothstep(lid.age,0,.13) : 0;
    grate.position.set(5.17+kick*2.2,kick*.54,0);
    grate.rotation.z=-kick*(1.87+.1*Math.exp(-3*Math.max(0,t-25))*Math.sin(15*t));
    // The cover leaves the grate just before it tips. A second corner
    // touches after the first, kicking fine dust out across the floor.
    const age=Math.max(0,t-24.83);
    const hit=Math.max(0,age-.85);
    const bounce=Math.abs(Math.sin(14*hit))*Math.exp(-5*hit);
    plate.position.set(-5.6,.13+Math.max(0,3.55-4.91*age*age)+.73*bounce,4.7);
    plate.rotation.set(.45*Math.max(0,1-age/.85)+.36*bounce,.65,-.27*bounce);
    plate.visible=t>=24.83;
    haze.material.uniforms.age.value=hit;
    haze.visible=hit>0 && hit<2;
    crew.begin(camera);
    for(const [id,x,z,delay] of workers){
      const turn=T.MathUtils.smoothstep(t-delay,24.94,25.66);
      person.position.set(x,1.03,z);
      person.rotation.y=.23+turn*(Math.PI+Math.atan2(x,z)-.23);
      person.updateMatrix();
      crew.put(id,person.matrix,'stand',t);
    }
    crew.finish();
  }
  return {update,dispose:crew.dispose};
}
