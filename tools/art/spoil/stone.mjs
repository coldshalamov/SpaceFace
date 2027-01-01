import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

import * as T from 'three';

export async function asteroid(name,subdivisions=0){
  const doc=await new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .read('assets/ships/parts/places/place_asteroid_'+name+'.glb');
  const values=[];
  for(const node of doc.getRoot().listNodes()){
    if(!/^LOD0_Stone/.test(node.getName()))continue;
    const p=node.getMesh().listPrimitives()[0],a=p.getAttribute('POSITION');
    const m=new T.Matrix4().fromArray(node.getWorldMatrix());
    for(const i of p.getIndices().getArray()){
      const v=new T.Vector3(...a.getElement(i,[])).applyMatrix4(m);
      for(const x of v)values.push(Math.round(x*10000)*.0001);
    }
  }
  // The game's convex hull supplies a closed topology. Restore the outside
  // profile by taking the outermost hit on the actual authored strata.
  const mesh=new T.Mesh(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(values,3)),
    new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster(),hits=[];
  const source=doc.getRoot().listNodes().find(n=>n.getName()==='COLLISION_HULL');
  const p=source.getMesh().listPrimitives()[0],a=p.getAttribute('POSITION');
  const world=new T.Matrix4().fromArray(source.getWorldMatrix());
  const points=Array.from(p.getIndices().getArray(),i=>new T.Vector3(...a.getElement(i,[])).applyMatrix4(world));
  const vertices=[],cache=new Map();
  function sample(v){
    const id=v.toArray().map(x=>Math.round(x*1e5)).join();
    if(!cache.has(id)){
      const dir=v.clone().normalize();
      ray.set(dir.clone().multiplyScalar(80),dir.negate());
      hits.length=0;
      ray.intersectObject(mesh,false,hits);
      const hit=hits[0]?.point;
      // At a disconnected vein a ray may otherwise land on the opposite side.
      const surface=hit&&hit.dot(v)>0?hit:v;
      cache.set(id,surface.clone().clampLength(.73*v.length(),1.25*v.length()).toArray());
    }
    vertices.push(...cache.get(id));
  }
  function split(a,b,c,depth){
    if(!depth){sample(a);sample(b);sample(c);return;}
    const u=a.clone().lerp(b,.5),v=b.clone().lerp(c,.5),w=c.clone().lerp(a,.5);
    split(a,u,w,depth-1);split(u,b,v,depth-1);split(v,c,w,depth-1);split(u,v,w,depth-1);
  }
  for(let j=0;j<points.length;j+=3)split(points[j],points[j+1],points[j+2],subdivisions);
  const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.center();g.computeBoundingBox();
  const size=g.boundingBox.getSize(new T.Vector3());
  g.scale(...Array(3).fill(2/Math.max(...size)));
  g.computeVertexNormals();
  return g;
}
