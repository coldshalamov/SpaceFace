// P9 supplies the hangers and loose cargo. All five castings are loaded before rehearsal.
import * as T from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

const names=['mast','boom','jib','bow','stern'];

export async function yard(kit) {
  const stock=await Promise.all(names.map(key=>kit.steel.part(key)));
  const finish=cloneMaterialPreservingShaderHooks(stock[0].material);
  finish.defines={...stock[0].material.defines};
  finish.vertexColors=true;
  const bunk=new T.MeshBasicMaterial({color:new T.Color(2.8,1.43,.39)});
  const owned=[finish,bunk];
  const parts={};
  for (let i=0;i<names.length;i++) {
    const {geometry,material}=stock[i];
    const name=names[i];
    if (i<3) {
      parts[name]=new T.Mesh(geometry,material);
    } else {
      // Keep lamp glass separate so moving() can instance it alongside the skin.
      const structural=[],strip=[];
      const {position,normal,uv}=geometry.attributes;
      const tint=new Uint8Array(position.count*3);
      for(let j=0;j<position.count;j++){
        const tile=Math.floor(uv.getX(j)/128);
        (tile===8 ? strip : structural).push(j);
        const y=position.getY(j),z=position.getZ(j);
        const dust=Math.max(0,normal.getY(j))*(.45+.31*Math.cos(z*2.19));
        const rubbed=y < -5.9 && tile===1;
        tint[3*j]=rubbed?205:178+66*dust;
        tint[3*j+1]=rubbed?191:165-29*dust;
        tint[3*j+2]=rubbed?171:148-64*dust;
      }
      const group=parts[name]=new T.Group();
      for (const [indices,surface] of [[structural,finish],[strip,bunk]]) {
        const g=new T.BufferGeometry();
        for(const [key,attribute] of Object.entries(geometry.attributes))g.setAttribute(key,attribute);
        if(surface===finish)g.setAttribute('color',new T.BufferAttribute(tint,3,true));
        g.setIndex(indices);
        group.add(new T.Mesh(g,surface));
        owned.push(g);
      }
    }
    parts[name].name=name;
  }
  return {...parts,dispose(){for(const resource of owned)resource.dispose();}};
}
