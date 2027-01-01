import * as T from 'three';
import { at } from '../well/kit.js';

// A tile of tangent-space caps. Alpha is the water mask, including the lip of each drop.
function water() {
  const size = 512, data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = 128;
    data[i + 2] = 255;
  }
  const hash = i => .5 + .5 * Math.sin(71.3 * i + Math.cos(i * 765.21) * 913);
  for (let i = 0; i < 1900; i++) {
    const x = Math.floor(512 * hash(i)), y = Math.floor(512 * hash(i + 2901));
    const r = 1 + 4 * hash(i + 5623) ** 7;
    for (let a = -5; a <= 5; a++) for (let b = -7; b <= 7; b++) {
      const u = a / r, v = b / (r * 1.35), d = u * u + v * v;
      if (d >= 1) continue;
      const j = 4 * (((y + b) & 511) * size + ((x + a) & 511));
      data[j] = 128 + 126 * u;
      data[j + 1] = 128 + 126 * v;
      data[j + 2] = 128 + 126 * Math.sqrt(1 - d);
      data[j + 3] = Math.min(255, 800 * (1 - d));
    }
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function coldStore(root, cast) {
  const drops = water(), clock = { value: 0 };
  const pane = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { drops: { value: drops }, clock },
    vertexShader: `
      varying vec2 p;
      void main(){
        p = position.xy;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D drops;
      uniform float clock;
      varying vec2 p;
      void main(){
        vec2 q = p/3.1;
        vec4 bead = texture2D(drops,q);
        vec4 run = texture2D(drops,vec2(q.x*.74,q.y*.27+clock*.026));
        vec4 cap = mix(bead,run,run.a*smoothstep(.4,.92,sin(17.*p.x)));
        vec3 n = cap.xyz*2.-1.;
        float wipe = smoothstep(.41,.59,abs(length((p-vec2(-7.7,-2.8))*vec2(.75,1.))-2.));
        float mist = .09+.25*smoothstep(-1.9,2.3,-p.y);
        float glint = pow(max(0.,dot(n,normalize(vec3(.41,.67,.61)))),9.);
        vec3 col = vec3(.54,.69,.57)*(.6+.4*n.z) + glint*vec3(2.,2.2,1.8);
        gl_FragColor = vec4(col,.025+wipe*(mist+.42*cap.a));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  pane.addEventListener('dispose', () => drops.dispose());
  const glass = at(root, new T.Mesh(new T.PlaneGeometry(30, 4.6), pane), 8.91, 2.05, -1040);
  glass.rotation.y = -Math.PI / 2;
  const bays = [];
  for (let i = 0; i < 6; i++) {
    if (i !== 1 && i !== 2) bays.push([9, -.25, -1052.5 + i * 5, -Math.PI / 2]);
  }
  cast.repeat(root, 'bay', bays);
  const drip = new T.InstancedMesh(new T.SphereGeometry(.043, 7, 5), new T.MeshStandardMaterial({
    color: 0xd4efd2, roughness: .11, metalness: .59,
  }), 12);
  drip.frustumCulled = false;
  root.add(drip);
  const pose = new T.Object3D();
  return now => {
    clock.value = now;
    for (let i = 0; i < 12; i++) {
      const t = (now * (.51 + .05 * (i % 4)) + .37 * i) % 1;
      pose.position.set(8.65, -.23 - .43 * t ** 6, -1054 + i * 2.42);
      pose.scale.set(.64, .43 + 2.6 * t ** 4, .64);
      pose.updateMatrix();
      drip.setMatrixAt(i, pose.matrix);
    }
    drip.instanceMatrix.needsUpdate = true;
  };
}
