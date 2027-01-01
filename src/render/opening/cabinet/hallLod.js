import * as T from 'three';

// Built by scripts/tare-hall-lod.mjs from the same castings and trim coordinates.
export async function hallLod() {
  const base = './assets/opening/cabinet/hallLod.';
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

// Each pane in the bake is ten closed triangular prisms, 24 vertices apiece.
// Let them part and spin about their own centres after the first flash.
export function crackedGlass(geometry) {
  const count = geometry.attributes.position.count;
  const centre = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const v = new T.Vector3(), q = new T.Vector3();
  for (let i = 0; i < count; i += 24) {
    v.set(0, 0, 0);
    for (let j = i; j < i + 24; j++) v.add(q.fromBufferAttribute(geometry.attributes.position, j));
    v.multiplyScalar(1 / 24);
    for (let j = i; j < i + 24; j++) centre.setXYZ(j, v.x, v.y, v.z);
  }
  geometry.setAttribute('centre', centre);
  geometry.setAttribute('age', new T.InstancedBufferAttribute(new Float32Array(160), 1));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: `attribute vec3 centre; attribute float age; varying float shine;
      void main(){
        float a = age * (3. + centre.y * 4.);
        mat2 r = mat2(cos(a),sin(a),-sin(a),cos(a));
        vec3 p = (position - centre)*.86, n = normal;
        p.yz = r*p.yz; n.yz = r*n.yz;
        p += centre*(1. + age*2.);
        vec4 v = modelViewMatrix*instanceMatrix*vec4(p,1.);
        vec3 N = normalize(normalMatrix*mat3(instanceMatrix)*n);
        float f = abs(dot(reflect(normalize(v.xyz),N),normalize(vec3(-.27,.48,-.83))));
        shine = pow(f,190.)*4. + (1. - abs(normal.z))*.9;
        gl_Position = projectionMatrix*v;
      }`,
    fragmentShader: `varying float shine;
      void main(){gl_FragColor = vec4(vec3(.08,.068,.056)+shine*vec3(1.,.83,.61),min(1.,.17+shine));}`,
  });
  return { geometry, material };
}
