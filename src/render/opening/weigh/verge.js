import * as T from 'three';
import { punches } from './type.js';
import { centre } from './bore.js';

// The pour gangs measured from the shutter. Every fifty metres the foreman
// put the same tin stencil back down on the outside of the tyre marks.
export function shoulder(road, box) {
  const paint = punches(road, 320, 0x866d47);
  const lay = new T.Matrix4().makeRotationY(Math.PI).multiply(new T.Matrix4().makeRotationX(-Math.PI / 2));
  for (let m = 0; m <= 500; m += 50) {
    const z = m - 994, x = centre(z) + 5.2;
    paint.stamp(String(m).padStart(3, '0'), 0, 0, 0, 4.1, 3.4, lay.setPosition(x, -3.475, z));
    for (const d of [-1, 1]) box(2, x, -3.48, z + d * 2, 4.66, .04, .18);
    for (let i = 0; i < 17; i++) {
      const a = i * 7.12 + m;
      const depth = z + 6 + 4 * Math.sin(a) + .56 * i;
      const width = .12 + .24 * Math.cos(i) ** 2;
      box(4, centre(depth) - 9.34 + 4 * Math.sin(3.4 * a), -3.46, depth,
        width, .81 * width, width * 1.43, a, i, a * 1.57);
    }
  }
  const marks = paint.finish();
  marks.material.dispose();
  marks.material = new T.ShaderMaterial({
    vertexShader: `
      varying vec3 roadAt;
      void main(){
        roadAt=(instanceMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(roadAt,1.);
      }`,
    fragmentShader: `
      varying vec3 roadAt;
      void main(){
        float cut=sin(roadAt.x*41.+sin(roadAt.z))+.56*sin(roadAt.z*6.+roadAt.x*4.);
        if(cut<-.68 || (abs(roadAt.z+944.)<2. && roadAt.x<5.3+.27*cut)) discard;
        gl_FragColor=vec4(vec3(.17,.096,.029)*(.52+.24*cut)*exp(-.012*distance(cameraPosition,roadAt)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  box(5, 2.1, -3.435, -983, .38, .13, .45, 0, -.2);
  for (let i = 0; i < 4; i++) box(5, 1.97 + i * .104, -3.45, -982.68, .085, .1, .31, 0, .14 * i);
  box(5, 1.84, -3.43, -982.96, .125, .124, .31, 0, -.61);
}

// Loose weigh slips tumble down the lane before the locomotive reaches the camera.
export function slips(road) {
  const sheet = new T.PlaneGeometry(.56,.81,8,14).rotateX(-Math.PI/2);
  const points = sheet.attributes.position;
  const ink = [];
  for (let i=0;i<points.count;i++) {
    const x=points.getX(i), z=points.getZ(i);
    points.setY(i,.19*Math.abs(x)+.056*Math.max(0.,z*6+x*4-2));
    const print = i%9>0 && i%9<8 && Math.floor(i/9)%2 && z<.24;
    ink.push(...(print ? [.18,.11,.08] : [1,.95,.79]));
  }
  sheet.setAttribute('color',new T.Float32BufferAttribute(ink,3));
  sheet.computeVertexNormals();
  const paper = new T.InstancedMesh(sheet,
    new T.MeshStandardMaterial({ color: 0xe2cba4, vertexColors:true, side:T.DoubleSide, roughness: .85 }),40);
  paper.frustumCulled = false;
  road.add(paper);
  const pose = new T.Object3D();
  return engine => {
    for (let i = 0; i < paper.count; i++) {
      const start = -996 + i * 12 + 4 * Math.cos(i);
      const t = T.MathUtils.smoothstep(engine.z - start, i%3 ? -61 : 4, 79);
      const lift = Math.sin(Math.PI * t);
      const z = start + (34 + 13 * Math.sin(i)) * t;
      pose.position.set(centre(z) + 6 * Math.sin(i * 19.52) - 3 + lift * 4, -3.45 + lift * (4 + 2 * Math.sin(i)), z);
      pose.scale.set(.66+.28*(i%3),1,.67+.41*(i%3));
      pose.rotation.set(10 * Math.PI * t, i * 31 + t * 11, lift * 5);
      pose.updateMatrix();
      paper.setMatrixAt(i, pose.matrix);
    }
    paper.instanceMatrix.needsUpdate = true;
  };
}

