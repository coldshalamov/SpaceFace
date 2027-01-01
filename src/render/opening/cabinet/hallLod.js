import * as T from 'three';

// Built by scripts/tare-hall-lod.mjs from the same castings and trim coordinates.
export async function hallLod(morning = false) {
  const base = './assets/opening/cabinet/' + (morning ? 'morningLod.' : 'hallLod.');
  const [table, data] = await Promise.all([fetch(base + 'json').then(r => r.json()), fetch(base + 'bin').then(r => r.arrayBuffer())]);
  const result = {};
  for (const [name, [start, count]] of Object.entries(table)) {
    const g = result[name] = new T.BufferGeometry();
    const buffer = new T.InterleavedBuffer(new Float32Array(data, start * 4, count), 8);
    for (const [key, size, offset] of [['position', 3, 0], ['normal', 3, 3], ['uv', 2, 6]]) {
      const attr = new T.InterleavedBufferAttribute(buffer, size, offset);
      if (name.startsWith('LOD2_')) {
        // The drone weld merges these with ordinary GLTF attributes.
        const plain = new T.BufferAttribute(new Float32Array(attr.count * size), size);
        for (let i = 0; i < attr.count; i++) plain.array.set(buffer.array.subarray(i * 8 + offset, i * 8 + offset + size), i * size);
        g.setAttribute(key, plain);
      } else g.setAttribute(key, attr);
    }
  }
  return result;
}

// Split the baked pane along six curved fractures. Only the fresh lip
// on the clockwise side of each chip can catch the high lamp.
export function crackedGlass(pane) {
  pane.computeBoundingBox();
  const { min, max } = pane.boundingBox;
  const hub = min.clone().lerp(max,.43);
  const rim = [[min.x,min.y],[hub.x+.36,min.y],[max.x,min.y],
    [max.x,max.y],[hub.x-.21,max.y],[min.x,max.y]];
  const xyz = [], centres = [], edges = [];
  for (let i=0; i<6; i++) {
    const [x,y] = rim[i], [u,v] = rim[(i+1)%6];
    const shape = new T.Shape();
    shape.moveTo(hub.x,hub.y);
    shape.quadraticCurveTo((x+hub.x)/2+.26,(y+hub.y)/2-.18,x,y);
    shape.lineTo(u,v);
    shape.quadraticCurveTo((u+hub.x)/2+.26,(v+hub.y)/2-.18,hub.x,hub.y);
    const shard = new T.ExtrudeGeometry(shape,{depth:.085,curveSegments:4,bevelEnabled:false});
    const { position, normal } = shard.attributes;
    const a = new T.Vector2(x-hub.x,y-hub.y).normalize();
    for (let k=0; k<position.count; k++) {
      xyz.push(position.getX(k),position.getY(k),position.getZ(k)-.0425);
      centres.push((x+u+hub.x)/3,(y+v+hub.y)/3,0);
      edges.push(Math.abs(normal.getZ(k))<.1 && normal.getX(k)*a.y-normal.getY(k)*a.x>.8 ? 1 : 0);
    }
    shard.dispose();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('centre',new T.Float32BufferAttribute(centres,3));
  geometry.setAttribute('edge',new T.Float32BufferAttribute(edges,1));
  geometry.computeVertexNormals();
  geometry.setAttribute('age', new T.InstancedBufferAttribute(new Float32Array(160), 1));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: `attribute float edge; attribute vec3 centre; attribute float age; varying float shine;
      void main(){
        float a = age * (3. + centre.y * 4.);
        mat2 r = mat2(cos(a),sin(a),-sin(a),cos(a));
        vec3 p = (position - centre)*.86, n = normal;
        p.yz = r*p.yz; n.yz = r*n.yz;
        p += centre*(1. + age*2.);
        vec4 v = modelViewMatrix*instanceMatrix*vec4(p,1.);
        vec3 N = normalize(normalMatrix*mat3(instanceMatrix)*n);
        float f = abs(dot(reflect(normalize(v.xyz),N),normalize(vec3(-.27,.48,-.83))));
        shine = edge*pow(f,1600.)*3.;
        gl_Position = projectionMatrix*v;
      }`,
    fragmentShader: `varying float shine;
      void main(){gl_FragColor = vec4(vec3(.028,.043,.049)+shine*vec3(1.,.83,.61),min(1.,.17+shine));}`,
  });
  return { geometry, material };
}
