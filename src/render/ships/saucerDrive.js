// The disc's pressure field belongs to its moving hull. All dimensions below are in
// the released lens's local frame (rim radius 9.6, ventral resonator at Y -2.45).
import * as THREE from 'three';
import { SAUCER_DRIVE, SAUCER_ID } from '../../data/saucer.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { bodyDamageTier } from '../vfx/bodyHitRead.js';

// Both the metal and the field see the same sampled thrust and phase. XY is the direction
// in hull space, Z the present drift load and W the transient from a change of momentum.
function fieldUniforms() {
  return {
    uDiscLoad: { value: new THREE.Vector4(1, 0, 0, 0) },
    // Phase, sustained boost, accessibility gain and a preview-only rotation weight.
    uDiscLife: { value: new THREE.Vector4(0, 0, 1, 1) },
    uDiscScar: { value: 0 },
  };
}

// The same released hull primitive spans -1..1 in local XZ at all three LODs. Cut the
// intaglio into its existing paint and roughness under the real headlamps and sun.
const LENS_GLSL = /* glsl */`
  varying vec2 vDiscPanel;
  uniform vec4 uDiscLoad;
  uniform vec4 uDiscLife;
  uniform float uDiscScar;
  float sfDiscLine(float d, float w) {
    float pixel = max(fwidth(d), 0.0001);
    return (1.0 - smoothstep(max(0.0, w - pixel * 0.5), w + pixel * 0.5, abs(d)))
      * min(1.0, w * 2.0 / pixel);
  }
`;
const LENS_FINISH = /* glsl */`
  {
    vec2 p = vDiscPanel;
    float r = max(length(p), 0.001);
    vec2 radial = p / r;
    float az = atan(p.y, p.x + 0.00001) * 1.90985932;
    float blade = abs(fract(az + 0.5) * 2.0 - 1.0);
    float arch = r + 0.115 * blade;
    float mid = smoothstep(0.23, 0.28, r) * (1.0 - smoothstep(0.94, 0.985, r));
    float gill = sfDiscLine(arch - 0.84, 0.009);
    float cut = max(gill, sfDiscLine(arch - 0.765, 0.005));
    float ridge = sfDiscLine(arch - 0.856, 0.006);
    float filigree = sfDiscLine(blade * r - 0.37 * (0.76 - r), 0.011)
      * smoothstep(0.26, 0.41, r) * (1.0 - smoothstep(0.60, 0.71, r));
    // The ordered coating changes colour at grazing angles. Keep the central clear
    // canopy and its actual hardware separate from the patterned metal.
    float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float sheen = 0.5 + 0.5 * cos(grazing * 9.0 + arch * 5.4 + 0.37 * floor(az + 0.5));
    vec3 film = mix(vec3(0.36, 0.18, 0.71), vec3(0.055, 0.59, 0.68), sheen);
    float bladeEdge = sfDiscLine((blade - 0.94) * r, 0.012);
    float seam = clamp((bladeEdge + cut + filigree) * mid, 0.0, 1.0);
    float leading = smoothstep(0.48, 0.98, dot(radial, uDiscLoad.xy));
    float pressure = leading * uDiscLoad.z + uDiscLoad.w * 0.64;
    float charge = (0.18 + pressure * 0.46 + uDiscLife.y * 0.19) * uDiscLife.z;
    diffuseColor.rgb *= (vec3(0.48, 0.57, 0.79) + film * 0.62) * (1.0 - 0.89 * seam);
    roughnessFactor = clamp(roughnessFactor * (0.72 + 0.22 * blade + 0.58 * seam), 0.19, 0.88);
    metalnessFactor = max(metalnessFactor, 0.54 + 0.26 * mid);
    totalEmissiveRadiance += film * (0.014 + 0.052 * grazing + 0.018 * mid) * (1.0 - seam);
    // Paired inlays narrow towards the real forward battery. They stay on the hull
    // while the pressure lobe moves freely around it.
    float prow = sfDiscLine(abs(p.y) - (0.90 - p.x) * 0.32, 0.016)
      * smoothstep(0.51, 0.64, p.x) * (1.0 - smoothstep(0.86, 0.91, p.x));
    vec3 acid = mix(vec3(0.14, 0.16, 1.0), vec3(0.035, 0.89, 1.0), sheen);
    float etch = sfDiscLine((blade - 0.89) * r, 0.006) * smoothstep(0.48, 0.62, r);
    totalEmissiveRadiance += acid * (ridge * (0.39 + 0.61 * blade) + filigree * 0.76 + etch * 0.41) * mid * charge;
    totalEmissiveRadiance += vec3(0.14, 1.15, 1.65) * prow * (0.62 + 0.38 * charge);
    // The port-aft electrode fails first. A fork in the interference
    // film advances from the rim and opens onto a cold, violet interior.
    if (uDiscScar > 0.0) {
      vec2 q = vec2(dot(p, vec2(-0.8,-0.6)), dot(p, vec2(0.6,-0.8)));
      float crack = q.y - (0.032 - abs(q.x - 0.82) * 0.48 + 0.93 * max(0.68 - q.x, 0.0));
      float fork = q.y - 0.0128 + (0.78 - q.x) * 0.81 - max(0.63 - q.x, 0.0) * 1.37;
      float tip = 1.01 - uDiscScar * 0.63;
      float branch = max(0.0, q.x - 0.78) + abs(fork);
      float split = min(abs(crack), branch);
      float lengthwise = smoothstep(tip, tip + 0.054, q.x);
      float fissure = sfDiscLine(split, 0.016 + 0.019 * uDiscScar) * lengthwise;
      diffuseColor.rgb *= 1.0 - 0.94 * fissure;
      roughnessFactor = mix(roughnessFactor, 0.87, fissure);
      totalEmissiveRadiance *= 1.0 - fissure;
      totalEmissiveRadiance += vec3(0.47, 0.21, 1.92) * sfDiscLine(split, 0.006)
        * lengthwise * (0.72 + pressure * 0.48) * uDiscLife.z;
    }
  }
`;

export function installSaucerLens(material, uniforms = fieldUniforms()) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function saucerLens(shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vDiscPanel;\n' + shader.vertexShader.replace(
      '#include <color_vertex>', '#include <color_vertex>\n vDiscPanel = position.xz;');
    // Surface weaving owns the normal-map / panel relief block. Apply the film after
    // those inputs are complete, just before Three feeds them into the physical BRDF.
    shader.fragmentShader = LENS_GLSL + shader.fragmentShader.replace(
      '#include <lights_physical_fragment>', LENS_FINISH + '\n#include <lights_physical_fragment>');
  };
  material.customProgramCacheKey = () => key + '|sf-saucer-lens-1';
  material.needsUpdate = true;
  return material;
}

// Two families of bent caustics, lofted between the rim electrodes in one draw.
// Every third pair of lamps sits at a hardpoint or hull axis. Leave a clear break there.
let fieldGeometry;
function causticGeometry() {
  if (fieldGeometry) return fieldGeometry;
  const points = [], uv = [], indices = [];
  const steps = 18;
  for (let rail = 0; rail < 2; rail++) {
    for (let panel = 0; panel < 8; panel++) {
      const begin = points.length / 3;
      const gap = rail ? 0.16 : 0.055;
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const theta = (panel + gap + (1 - 2 * gap) * t) * Math.PI / 4;
        const x = Math.cos(theta), z = Math.sin(theta);
        for (let side = -1; side <= 1; side += 2) {
          points.push(x, rail, z);
          uv.push(t, side);
        }
        const i = begin + j * 2;
        if (j) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  // Position stores radial directions, not distances. Give CPU consumers the physical envelope.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 16);
  geo.userData.spacefaceSharedAsset = true;
  fieldGeometry = geo;
  return geo;
}

const FIELD_VERTEX = /* glsl */`
  uniform vec4 uDiscLoad;
  uniform vec4 uDiscLife;
  uniform float uDiscScar;
  varying vec4 vField;
  varying vec3 vLight;
  void main() {
    vec2 ray = position.xz;
    float rail = position.y;
    float t = uv.x;
    float arch = 4.0 * t * (1.0 - t);
    float lead = dot(ray, uDiscLoad.xy);
    float thrust = uDiscLoad.z;
    float boost = uDiscLife.y;
    float kick = uDiscLoad.w;
    float front = smoothstep(0.42, 1.0, lead);
    float lee = smoothstep(0.16, 1.0, -lead);
    // In the hangar only, charge follows the presentation turntable. There is no
    // wall-clock animation to leak through a held frame or reduced-motion preview.
    vec2 axis = normalize(modelMatrix[0].xz + vec2(0.00001, 0.0));
    float phase = uDiscLife.x + uDiscLife.w * 2.5 * dot(axis, ray);
    float beat = sin(phase * 2.6 + ray.x * 4.0 - ray.y * 5.0 + 2.3 * rail);
    float bow = 0.52 + 0.21 * beat + 0.71 * rail;
    float load = thrust * (0.75 + 0.55 * lee - 0.40 * front) + boost * 0.86 + 1.75 * kick;
    float width = (0.41 + 0.24 * load) * (0.35 + 0.65 * arch);
    float radius = 9.71 + arch * (bow + load * (0.86 + rail * 0.47)) + uv.y * width;
    float drop = 0.19 + arch * (0.48 + 0.62 * rail + 0.21 * beat + 0.53 * load);
    float loss = smoothstep(0.96 - uDiscScar * 0.34, 0.99, dot(ray, vec2(-0.8,-0.6))) * uDiscScar;
    radius -= loss * arch * (0.83 + rail * 0.38);
    drop += loss * arch * (0.39 + rail * 0.73);
    vec3 world = vec3(ray.x * radius, -drop + uv.y * width * (rail * 2.0 - 0.9), ray.y * radius);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
    float swept = 0.5 + 0.5 * sin(phase * 3.4 + dot(ray, vec2(2.4, 4.8)) + t * 3.6);
    vField = vec4(t, uv.y, rail, swept);
    vLight = vec3(0.34 + 0.30 * swept + thrust * (0.30 + 0.61 * front) + 0.56 * boost + 1.0 * kick,
      front * thrust + kick, arch);
    vLight.x *= (1.0 - loss) * (1.0 - loss);
  }
`;

const FIELD_FRAGMENT = /* glsl */`
  uniform vec4 uDiscLife;
  varying vec4 vField;
  varying vec3 vLight;
  void main() {
    float u = vField.x;
    float g = vField.w;
    // Rays split at the electrodes and converge twice per arc. A crease stays
    // narrow through the chase view, then integrates down to one line overhead.
    float sweep = 4.0 * u - 2.0 + (g - 0.5) * 0.74;
    float split = clamp(abs(sweep) - 0.95, -1.0, 1.0) * 0.41;
    float v = vField.y;
    float pixel = max(0.055, 0.58 * fwidth(v));
    float line = 1.0 - smoothstep(0.0, 0.095 + pixel, abs(v - split));
    float ghost = 1.0 - smoothstep(0.0, 0.085 + pixel, abs(v + split));
    float knot = 1.0 - smoothstep(0.0, 0.088, abs(split));
    float veil = max(0.0, 1.0 - v * v);
    float ends = smoothstep(0.0, 0.16, min(u, 1.0 - u));
    float spark = knot * (0.35 + 0.95 * g) + 0.24 * smoothstep(0.69, 0.99, g);
    float power = vLight.x * mix(0.54 + 0.52 * g, 0.65 * g + vLight.y * 0.18, vField.z) * uDiscLife.z;
    vec3 tint = mix(vec3(0.22, 0.055, 1.0), vec3(0.018, 0.78, 1.0),
      clamp(0.95 - vField.z * 0.9 + 0.3 * g + vLight.y * 0.21, 0.0, 1.0));
    vec3 light = tint * (0.16 * veil * veil + 1.52 * line);
    light += vec3(0.33, 0.19, 1.0) * ghost * (0.28 + 0.73 * g);
    light += vec3(0.71, 0.96, 1.0) * line * (1.55 * spark + 0.31 * vLight.y);
    light *= min(1.0, 0.58 / pixel);
    gl_FragColor = vec4(light * power, ends * (0.44 + 0.56 * vLight.z));
    #include <colorspace_fragment>
  }
`;

export function createSaucerFieldMesh() {
  const material = new THREE.ShaderMaterial({
    name: 'Saucer momentum caustics',
    uniforms: fieldUniforms(),
    vertexShader: FIELD_VERTEX, fragmentShader: FIELD_FRAGMENT,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    forceSinglePass: true, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const field = new THREE.Mesh(causticGeometry(), material);
  field.name = 'Saucer pressure field';
  field.renderOrder = 5;
  return field;
}

// Runs after package instantiation, once per live hull, including template-backed hulls.
// No extra body, mesh copy, transform writer or independent animation clock.
export function installSaucerDrive(root, hull, entity, ownedMaterials) {
  if (entity?.data?.defId !== SAUCER_ID || !hull) return;
  const body = hull.getObjectByName('MOTION_HULL_CORE');
  if (!body || body.getObjectByName('Saucer pressure field')) return;
  const field = createSaucerFieldMesh();
  const uniforms = field.material.uniforms;
  const load = uniforms.uDiscLoad.value;
  const life = uniforms.uDiscLife.value;
  let rim;
  body.traverse(node => {
    if (!node.isMesh || !node.material?.isMeshStandardMaterial) return;
    const shell = /_HULL_CORE_Hull$/.test(node.name);
    const electrode = /_HULL_CORE_Lights_Cyan$/.test(node.name);
    const crown = /_HULL_CORE_Lights_Warm$/.test(node.name);
    const hardware = /_HULL_CORE_Mechanical$/.test(node.name);
    const muzzle = /_HULL_CORE_Beacon_Amber$/.test(node.name);
    if (!shell && !electrode && !crown && !hardware && !muzzle) return;
    const mat = cloneMaterialPreservingShaderHooks(node.material);
    mat.userData.spacefaceSharedAsset = false;
    mat.userData.spacefaceBatchKey = mat.uuid;
    if (shell) {
      installSaucerLens(mat, uniforms);
    } else if (hardware) {
      // The dome and barrel jackets share this cold metal. Retain a faint reflected
      // edge in unlit rooms so that the three amber muzzles never float off the rim.
      mat.color.setHex(0x547087);
      mat.emissive.setRGB(0.016, 0.038, 0.054);
      mat.emissiveIntensity = 1;
      mat.roughness = 0.36;
      mat.metalness = 0.72;
    } else if (muzzle) {
      mat.emissiveIntensity = 2.8;
    } else if (electrode) {
      rim = mat;
      rim.emissive.setHex(0x39c4ff);
      rim.emissiveIntensity = 1.62;
    } else {
      mat.emissive.setHex(0x9a73ff);
      mat.emissiveIntensity = 1.15;
    }
    node.material = mat;
    ownedMaterials.push(mat);
  });
  body.add(field);
  ownedMaterials.push(field.material);
  const motion = root.userData.updateAuthoredMotion;
  let last = NaN, lastVX = 0, lastVZ = 0, boosting = false, lastDash = 0;
  root.userData.updateAuthoredMotion = (live, now, a11y, state) => {
    motion?.(live, now, a11y, state);
    field.visible = live?.alive !== false && !live?.flags?.docked && !live?.data?.disabled;
    if (!Number.isFinite(now)) return;
    uniforms.uDiscScar.value = bodyDamageTier(live?.hull, live?.hullMax) / 3;
    const dt = Number.isFinite(last) ? Math.max(0, Math.min(0.1, now - last)) : 0;
    const vx = live?.vel?.x || 0, vz = live?.vel?.z || 0;
    const speed = Math.hypot(vx, vz);
    const boost = !!live?.flags?.boosting;
    const dash = live?.boost?.dashCdT || 0;
    const impulse = dt > 0 ? Math.min(1, Math.hypot(vx - lastVX, vz - lastVZ) / SAUCER_DRIVE.cruiseSpeed) : 0;
    const hit = (boost && !boosting) || dash > lastDash ? 1 : impulse;
    const yaw = live?.rot || 0;
    if (speed > 0.1) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      load.x = (c * vx + s * vz) / speed;
      load.y = (c * vz - s * vx) / speed;
    }
    load.z = Math.min(1, speed / SAUCER_DRIVE.cruiseSpeed);
    load.w = a11y?.reducedMotion ? 0 : Math.max(hit, load.w * Math.exp(-dt * 8.5));
    if (!a11y?.reducedMotion) life.x += dt * (0.64 + load.z * 0.77);
    life.y = boost ? 1 : 0;
    life.z = a11y?.reducedFlash ? 0.55 : 1;
    life.w = 0;
    if (rim) rim.emissiveIntensity = 1.62 + (0.68 * load.z + 0.82 * life.y + load.w) * life.z;
    lastVX = vx; lastVZ = vz; lastDash = dash; boosting = boost; last = now;
  };
}
