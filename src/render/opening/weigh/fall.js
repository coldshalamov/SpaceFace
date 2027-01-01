import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Weld the seam onto a coarse lattice, keeping the ore on the same grid as its host.
export async function fallStone(batch) {
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/spoil/seam.glb');
  const material=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.74});
  const tiers=[4,6,9].map((steps,i)=>{
    const shell=scene.getObjectByName('stone'+i).geometry;
    shell.computeBoundingBox();
    const centre=shell.boundingBox.getCenter(new T.Vector3());
    const unit=3.8/shell.boundingBox.getSize(new T.Vector3()).length();
    const positions=[],colors=[],tri=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
    const a=new T.Vector3(),b=a.clone();
    for(const [ore,g] of [shell,scene.getObjectByName('ore'+i).geometry].entries()){
      const {position,color}=g.attributes;
      for(let j=0;j<position.count;j+=3){
        tri.forEach((v,k)=>v.fromBufferAttribute(position,j+k).sub(centre)
          .multiplyScalar(unit*steps).round().multiplyScalar(1/steps));
        if(!a.subVectors(tri[1],tri[0]).cross(b.subVectors(tri[2],tri[0])).lengthSq())continue;
        const shade=.095+.052*Math.cos(j*.7);
        for(const v of tri){
          positions.push(v.x,v.y,v.z);
          if(ore)colors.push(.65+color.getX(j),.22+color.getY(j),.048);
          else colors.push(shade,shade*.91,shade*.79);
        }
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    return batch(g,material,250);
  });
  scene.traverse(m=>{m.geometry?.dispose();m.material?.dispose()});
  return tiers;
}

export function dust(root) {
  const cloud=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 p;
      varying float fade;
      void main(){
        vec4 eye=modelViewMatrix*vec4(instanceMatrix[3].xyz,1.);
        eye.xy+=position.xy*instanceMatrix[0][0];
        fade=instanceMatrix[1][1];
        p=uv*2.-1.;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float fade;
      void main(){
        float r=dot(p,p);
        float w=sin(p.x*11.+r*6.)*cos(p.y*13.-r*8.);
        gl_FragColor=vec4(.39,.29,.21,fade*pow(max(0.,1.-r),2.)*(.86+.14*w));
      }`,
  }),96);
  root.add(cloud);
  cloud.frustumCulled=false;
  const matrix=new T.Matrix4();
  cloud.count=0;
  function roll(x,y,z,age,size){
    if(age<0||age>1)return;
    for(let i=0;i<24;i++){
      const u=i*2.4+age, r=size*(.22+age)*(1+i%4*.27);
      matrix.makeScale(size*(.6+age*2),.32*(1-age),1);
      matrix.setPosition(x+r*Math.cos(u),y+size*age*(1+.45*Math.sin(i*7)),z+r*Math.sin(u));
      cloud.setMatrixAt(cloud.count++,matrix);
    }
    cloud.instanceMatrix.needsUpdate=true;
  }
  roll.clear=()=>{cloud.count=0};
  return roll;
}
