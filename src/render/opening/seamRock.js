import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {spoilStone} from './spoil.js';

// Same three closed pieces before and after the pull. Local origin at the stand's target.
export async function seamRock(){
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/spoil/seam.glb');
  const group=new T.Group(),stone=spoilStone();
  const ore=new T.MeshStandardMaterial({
    vertexColors:true,roughness:.43,metalness:.58,emissive:0x471702,emissiveIntensity:.62,
  });
  const pieces=[],rest=[],out=[];
  for(let i=0;i<3;i++){
    const shell=scene.getObjectByName('stone'+i),vein=scene.getObjectByName('ore'+i);
    const piece=new T.Group();
    piece.position.copy(shell.position);
    rest.push(piece.position.clone());
    out.push(new T.Vector3().fromArray(shell.userData.direction));
    shell.material=stone;
    vein.material=ore;
    shell.position.setScalar(0);
    vein.position.setScalar(0);
    piece.add(shell,vein);
    group.add(piece);
    pieces.push(piece);
  }
  return {group,pieces,split(amount){
    const t=T.MathUtils.clamp(amount,0,1);
    pieces.forEach((piece,i)=>{
      piece.position.copy(rest[i]).addScaledVector(out[i],t*5);
      piece.rotation.set(t*(i-1)*.39,t*(1.5-i)*.28,t*(i===1?.5:-.3));
    });
  },dispose(){
    for(const piece of pieces)for(const mesh of piece.children)mesh.geometry.dispose();
    stone.dispose();
    ore.dispose();
  }};
}
