// Offline only. Photograph the released game meshes with their actual fits, paint
// and articulated hardware. No preview renderer or post-process is shipped to the UI.
import * as T from 'three';
import { loadModelTruthCensus } from '../../src/data/modelTruth.js';
import { SHIP_BY_ID } from '../../src/data/ships.js';
import { swarmOpeningGuns } from '../../src/data/survivalDraft.js';
import { buildWeaponList, fittingsFromDefaultModules } from '../../src/systems/shipSpec.js';
import { preloadAuthoredAssetsForEntity, buildComposedShip } from '../../src/render/partsLibrary.js';

const OPTIONS = { libraryScope: 'ship-preview', bootstrapPlan: {}, requiredWholeShip: true, releaseMode: true };

function lightDock(scene, renderer) {
  // Reflections from the warm strip fixtures across the gantry and the cold opening in the roof.
  const room = new T.Scene();
  room.background = new T.Color(0x162639);
  function strip(position, size, color, power) {
    const m = new T.Mesh(new T.BoxGeometry(...size), new T.MeshBasicMaterial({
      color: new T.Color(color).multiplyScalar(power),
    }));
    m.position.set(...position);
    room.add(m);
  }
  strip([-4, 4, -4], [6, 1, 2], 0xffcea1, 2.2);
  strip([2, 5, 3], [7, 1, 3], 0xc8ecff, 3.9);
  strip([-1, 1, 5], [6, .5, .5], 0xd9f9ff, 10);
  strip([-5, 1, 1], [.5, 2, 3], 0xffba73, 2.1);
  strip([3, 1, -4], [4, .26, .5], 0x57baff, 3.3);
  strip([-2, 3, -5], [1, 1, 3], 0x6ccaff, 3.6);
  strip([1, -4, 1], [5, 1, 3], 0x5483a8, 1.2);
  const probe = new T.PMREMGenerator(renderer);
  scene.environment = probe.fromScene(room, .025).texture;
  probe.dispose();
  for (const mesh of room.children) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  scene.add(new T.HemisphereLight(0xeaf8ff, 0x51627f, .45));
  function beam(position, color, intensity, casts = false) {
    const lamp = new T.DirectionalLight(color, intensity);
    lamp.position.set(...position).multiplyScalar(50);
    if (casts) {
      lamp.castShadow = true;
      lamp.shadow.mapSize.setScalar(2048);
      Object.assign(lamp.shadow.camera, { near: 2, far: 400, left: -44, right: 44, top: 44, bottom: -44 });
      lamp.shadow.normalBias = .022;
      lamp.shadow.bias = -.00006;
      lamp.shadow.radius = 2;
    }
    scene.add(lamp);
  }
  beam([2, 3, -1], 0xd2ebff, 2.27, true);
  beam([1, .45, 2], 0x7bd5ff, 3.25);
  beam([-1, .51, -.7], 0xffac55, 3.3);
}

// The film is transparent. Light outside the silhouette (pilot lamps, pressure
// caustics) needs its own coverage so black rectangles never reach the dock.
function film(renderer, scene) {
  const target = new T.WebGLRenderTarget(1, 1, {
    samples: 4, type: T.HalfFloatType, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const lens = new T.Scene();
  const blit = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const exposure = new T.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      image: { value: target.texture }, depthMap: { value: target.depthTexture },
      invProjection: { value: new T.Matrix4() }, texel: { value: new T.Vector2() },
      span: { value: 20 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D image;
      uniform sampler2D depthMap;
      uniform mat4 invProjection;
      uniform vec2 texel;
      uniform float span;
      vec3 at(vec2 uv) {
        vec4 p=invProjection*vec4(uv*2.0-1.0,texture2D(depthMap,uv).r*2.0-1.0,1.0);
        return p.xyz/p.w;
      }
      float cavity() {
        vec3 p=at(vUv);
        vec3 dx=dFdx(p), dy=dFdy(p);
        vec3 n=normalize(cross(dx,dy));
        float radius=span*.085, bias=.0005*span;
        float sum=0.0;
        vec2 axis=vec2(.88,.475);
        for(int i=0;i<28;i++) {
          float a=(float(i)+1.0)/28.0;
          vec2 q=vUv+texel * axis * (2.5 + 114.0*a*a);
          vec3 ray=at(q)-p;
          float r=length(ray);
          float angle=max(dot(n,ray)-bias,0.0)/(r+.0001);
          sum+=angle*(1.0-smoothstep(0.0,radius,r));
          axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
        }
        return clamp(1.0-2.4*sum/28.0,0.31,1.0);
      }
      void main(){
        vec4 base=texture2D(image,vUv);
        vec3 rgb=base.rgb;
        float coverage=base.a;
        float shade=cavity();
        rgb*=mix(vec3(shade,shade*.97+.03,shade*.91+.09),vec3(1.0),smoothstep(0.82,2.0,max(max(rgb.r,rgb.g),rgb.b)));
        vec3 halo=vec3(0.0);
        vec2 axis=vec2(-.36,.933);
        for(int i=0;i<52;i++) {
          float a=(float(i)+1.0)/52.0;
          vec3 sampleColor=texture2D(image,vUv+axis*texel*(1.0+21.0*a*a)).rgb;
          halo+=clamp(sampleColor-vec3(1.12),0.0,4.0);
          axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
        }
        rgb+=halo*(.34/52.0);
        float energy=clamp(max(max(rgb.r,rgb.g),rgb.b),0.0,1.0);
        float alpha=max(coverage,sqrt(energy));
        gl_FragColor=vec4(rgb/max(alpha,.001),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb*=alpha;
      }`,
  });
  lens.add(new T.Mesh(new T.PlaneGeometry(2, 2), exposure));
  return (camera, span, width, height) => {
    target.setSize(width, height);
    renderer.setSize(width, height, false);
    exposure.uniforms.texel.value.set(1 / width, 1 / height);
    exposure.uniforms.invProjection.value.copy(camera.projectionMatrix).invert();
    exposure.uniforms.span.value = span;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(lens, blit);
    return renderer.domElement.toDataURL('image/png').split(',')[1];
  };
}

function hullEnvelope(root) {
  const bounds = new T.Box3();
  const vertex = new T.Vector3();
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = !mesh.material?.transparent;
    if (mesh.name === 'Saucer pressure field') {
      // Emissive field triangles add radiance without painting their whole
      // underlying ribbon opaque. The lens supplies the visible coverage.
      Object.assign(mesh.material, {
        blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor,
        blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
      });
      return;
    }
    const points = mesh.geometry.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      bounds.expandByPoint(vertex.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld));
    }
  });
  return bounds;
}

function cameras(root, bounds, id) {
  const size = bounds.getSize(new T.Vector3());
  const center = bounds.getCenter(new T.Vector3());
  const span = Math.max(size.x, size.z);
  const extent = span * 1.18 * .5;
  const near = span * 1.5, far = span * 5;
  const top = new T.OrthographicCamera(-extent, extent, extent, -extent, near, far);
  top.up.set(1, 0, 0);
  top.position.copy(center);
  top.position.y += span * 3;
  const halfHeight = Math.max(extent * (1100 / 2400), size.y * .58);
  const halfWidth = halfHeight * (2400 / 1100);
  const side = new T.OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, near, far);
  side.position.copy(center);
  side.position.z += span * 3;
  const hero = new T.PerspectiveCamera(18, 16 / 9, near, far);
  hero.position.set(id === 'ship_wasp' ? 1.52 : 1.29, .789, -1.15).normalize().multiplyScalar(3.25 * span).add(center);
  for (const cam of [hero, top, side]) {
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
  }
  // Use the real silhouette, then hold this camera for every weapon on the
  // hull. A new barrel cannot pull the entire ship across the screen.
  const frame = new T.Box3(), vertex = new T.Vector3();
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.name === 'Saucer pressure field') return;
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) frame.expandByPoint(vertex.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).project(hero));
  });
  const offset = frame.getCenter(new T.Vector3());
  const half = frame.getSize(new T.Vector3()).multiplyScalar(.5);
  const fill = { ship_saucer: .74, ship_wasp: .73, ship_kestrel: .8, ship_mule: .90 }[id] || .87;
  hero.zoom = fill / Math.max(half.x, half.y);
  hero.updateProjectionMatrix();
  hero.projectionMatrix.elements[8] = offset.x * hero.zoom;
  hero.projectionMatrix.elements[9] = offset.y * hero.zoom;
  return { hero, side, top, span, hullSize: [size.x, size.z, size.y].map(n => +n.toFixed(3)) };
}

function projectHooks(root, camera) {
  const marks = {};
  root.traverse(obj => {
    if (!/^(SOCKET_|HOOK_|HARDPOINT_)/.test(obj.name)) return;
    const pos = obj.getWorldPosition(new T.Vector3());
    const depth = -pos.clone().applyMatrix4(camera.matrixWorldInverse).z;
    pos.project(camera);
    marks[obj.name] = [+(pos.x * .5 + .5).toFixed(4), +(.5 - pos.y * .5).toFixed(4), +depth.toFixed(3)];
  });
  return marks;
}

export async function createHullStudio(id) {
  await loadModelTruthCensus();
  const def = SHIP_BY_ID.get(id);
  const renderer = new T.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  lightDock(scene, renderer);
  const photograph = film(renderer, scene);
  let frame, root, mounted, serial = 0;
  async function assemble(gun) {
    if (root) scene.remove(root);
    const fittings = fittingsFromDefaultModules(id, gun ? [] : def.stockGuns);
    if (gun) {
      const opening = swarmOpeningGuns(id).find(g => g.defId === gun);
      if (!opening) throw new Error('No such starting weapon ' + gun);
      fittings[opening.slotIndex] = gun;
    }
    const weapons = buildWeaponList(def, fittings, true, null, false);
    const entity = {
      id: ++serial, type: 'ship', isPlayer: true, alive: true, team: 0, factionId: 'faction_free',
      rot: 0, bank: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: def.collisionRadius,
      data: { defId: id, weapons, fittings, showFittedGuns: true },
    };
    const library = await preloadAuthoredAssetsForEntity(renderer, entity, OPTIONS);
    const authored = buildComposedShip(entity, library, scene, new T.Group(), OPTIONS);
    if (!authored?.wholeShip) throw new Error('Missing hull ' + id);
    root = authored.root;
    if (id !== 'ship_saucer' && weapons.length && !root.getObjectByName('FittedGuns')) throw new Error('Missing guns ' + id);
    scene.add(root);
    root.updateMatrixWorld(true);
    const bounds = hullEnvelope(root);
    frame ??= cameras(root, bounds, id);
    mounted = gun;
  }
  return async ({ view, width, height, gun = null }) => {
    if (!root || mounted !== gun) await assemble(gun);
    const camera = frame[view];
    const png = photograph(camera, frame.span, width, height);
    return { png, marks: projectHooks(root, camera), hullSize: frame.hullSize };
  };
}
