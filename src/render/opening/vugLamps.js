import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function lampShapes() {
  const {scene} = await new GLTFLoader().loadAsync('./assets/opening/vug/lamps.glb');
  return ['near','far'].map(prefix => Array.from({length:10}, (_,i) => {
    const shape = {};
    for (const key of ['stone','glass']) {
      const obj = scene.getObjectByName(prefix+i+key);
      const g = shape[key] = obj.geometry;
      shape.height = obj.userData.height;
      g.setAttribute('bend',g.attributes._bend);
      g.deleteAttribute('_bend');
    }
    return shape;
  }));
}

// Store the ten different cuts as rows. Degenerate padding costs no fragments.
// One vertex fetch for the vertex and bend weight, another for the facet normal.
function batch(shapes, glass) {
  const parts = shapes.map(s => glass ? s.glass : s.stone);
  const count = Math.max(...parts.map(g => g.attributes.position.count));
  const data = new Float32Array(count*8*parts.length);
  for (const [i,g] of parts.entries()) {
    const {position,normal,bend} = g.attributes;
    for (let j=0;j<position.count;j++) {
      const k = (i*2*count+j)*4;
      data.set([position.getX(j),position.getY(j),position.getZ(j),bend.getX(j)],k);
      data.set([normal.getX(j),normal.getY(j),normal.getZ(j),shapes[i].height],k+4*count);
    }
  }
  const atlas = new T.DataTexture(data,count,20,T.RGBAFormat,T.FloatType);
  atlas.needsUpdate = true;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3));
  const state = new T.InstancedBufferAttribute(new Float32Array(288*3),3);
  geometry.setAttribute('growth',state);
  const shader = { ...T.ShaderLib.standard, uniforms:T.UniformsUtils.clone(T.ShaderLib.standard.uniforms) };
  shader.uniforms.diffuse.value.setHex(glass ? 0x133663 : 0x262322);
  shader.uniforms.metalness.value = .19;
  shader.uniforms.lampStock = {value:atlas};
  const vary = 'varying vec2 shine;';
  shader.vertexShader = vary + 'uniform highp sampler2D lampStock; attribute vec3 growth;\n' +
    shader.vertexShader.replace('#include <beginnormal_vertex>',`
        ivec2 key = ivec2(gl_VertexID,int(growth.x)*2);
        vec4 p = texelFetch(lampStock,key,0), n = texelFetch(lampStock,key+ivec2(0,1),0);
        float a = p.w*growth.z;
        mat2 turn = mat2(cos(a),sin(a),-sin(a),cos(a));
        vec3 objectNormal = n.xyz;
        objectNormal.yz = turn*objectNormal.yz;
        shine = vec2(growth.y,smoothstep(.74,.97,p.y/max(.01,n.w)));
      `).replace('#include <begin_vertex>',`
        vec3 transformed = p.xyz;
        vec2 pivot = vec2(n.w*.38,0.);
        transformed.yz = pivot + turn*(p.yz-pivot);
      `);
  shader.fragmentShader = vary+'\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor = mix(.91,.23,shine.y);')
      .replace('#include <emissivemap_fragment>',glass ?
        'totalEmissiveRadiance = vec3(.035,.58,2.8)*shine.x;' : 'totalEmissiveRadiance = vec3(.001,.009,.032)*shine.x*shine.y;');
  const material = new T.ShaderMaterial({...shader,lights:true});
  const mesh = new T.InstancedMesh(geometry,material,288);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.addEventListener('dispose',()=>{atlas.dispose();geometry.dispose();material.dispose();});
  return mesh;
}
export async function vugLamps(root) {
  const shapes = await lampShapes();
  const batches = shapes.flatMap(row => [batch(row,false),batch(row,true)]);
  root.add(...batches);
  return {
    batches,
    begin(){for (const m of batches) m.count=0;},
    put(id,matrix,shape=id%10,far=false,lit=0,bend=0){
      for(let j=0;j<2;j++){
        const m=batches[(far?2:0)+j];
        m.geometry.attributes.growth.setXYZ(m.count,shape,lit,bend);
        m.setMatrixAt(m.count++,matrix);
      }
    },
    end(){
      for(const m of batches){
        m.visible=!!m.count;
        m.geometry.attributes.growth.needsUpdate=m.instanceMatrix.needsUpdate=true;
      }
    },
    dispose(){for(const m of batches){root.remove(m);m.dispose();}},
  };
}
