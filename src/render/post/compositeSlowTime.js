import * as THREE from 'three';

export const SLOW_TIME_GREY = 0.65;
export const SLOW_TIME_MASK_THRESHOLD = 0.02 * SLOW_TIME_GREY;
export const SLOW_TIME_BOX_LIMIT = 4;
export const SLOW_TIME_BODY_LIMIT = 12;
// A rectangle clipped to the frame rectangle can have eight vertices (six triangles).
export const SLOW_TIME_BOX_FLOATS = SLOW_TIME_BOX_LIMIT * 6 * 3 * 3;

export const SLOW_TIME_POST_UNIFORMS = Object.freeze({
  uSlowTime: { value: 0 },
  uSlowTimeMaskReady: { value: 0 },
  uSlowTimeMaskBlur: { value: new THREE.Vector2() },
  tSlowTimeMask: { value: null },
});

export const SLOW_TIME_POST_GLSL = /* glsl */`
  uniform float uSlowTime;
  #ifdef SF_SLOW_TIME_MASK
    uniform float uSlowTimeMaskReady;
    uniform vec2 uSlowTimeMaskBlur;
    uniform sampler2D tSlowTimeMask;
    vec2 slowTimeMaskUv;
  #endif

  vec3 applySlowTimeColour(vec3 colour) {
    if (uSlowTime <= 0.001) return colour;
    float drain = uSlowTime;
    #ifdef SF_SLOW_TIME_MASK
      if (uSlowTimeMaskReady > 0.5) {
        vec2 dx = vec2(uSlowTimeMaskBlur.x, 0.0);
        vec2 dy = vec2(0.0, uSlowTimeMaskBlur.y);
        float mask = 0.5 * texture2D(tSlowTimeMask, slowTimeMaskUv).r;
        mask += 0.125 * (texture2D(tSlowTimeMask, slowTimeMaskUv - dx).r + texture2D(tSlowTimeMask, slowTimeMaskUv + dx).r
          + texture2D(tSlowTimeMask, slowTimeMaskUv - dy).r + texture2D(tSlowTimeMask, slowTimeMaskUv + dy).r);
        drain *= 1.0 - mask;
      }
    #endif
    return mix(colour, vec3(dot(colour, vec3(0.2126, 0.7152, 0.0722))), drain);
  }
`;

export function createSlowTimeMask(renderer, width, height) {
  const scene = new THREE.Scene();
  scene.name = 'sf-slow-time-mask';
  scene.background = new THREE.Color(0);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RedFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  target.texture.name = 'sf-slow-time-mask';
  const silhouette = new THREE.MeshBasicMaterial({
    name: 'sf-slow-time-silhouette', color: 0xffffff, side: THREE.DoubleSide,
    depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  const boxes = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(SLOW_TIME_BOX_FLOATS), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  boxes.setAttribute('position', positions);
  boxes.setDrawRange(0, 0);
  const boxMesh = new THREE.Mesh(boxes, silhouette);
  boxMesh.frustumCulled = false;
  scene.add(boxMesh);

  // Draw only the live leaves of the capped bodies. Reuse their geometry and prepared world
  // matrices, including the source leaves whose ordinary draws moved to a rigid instance batch.
  const leaves = [];
  let leafCount = 0;
  let cameraMask = 0;
  const selection = new THREE.Mesh(boxes, silhouette);
  selection.matrixAutoUpdate = false;
  selection.visible = false;
  selection.frustumCulled = false;
  scene.add(selection);
  let selectionSource = null;
  let selectionMaterial = null;
  let selectionLinked = false;
  let ready = null;

  function resize(w, h) {
    target.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    SLOW_TIME_POST_UNIFORMS.uSlowTimeMaskBlur.value.set(1.5 / w, 1.5 / h);
  }
  resize(width, height);

  function addHull(object) {
    const adoptedRock = object.userData.asteroidInstanceAdopted && object.userData.poolLeafVisible !== false;
    if (object.visible === false && !adoptedRock) return;
    // Layer zero is used by the rigid opaque batch to retire its source leaf. The mesh and its
    // matrix remain the source of that instance's geometry and pose.
    if (object.isMesh && !object.isInstancedMesh && object.geometry?.attributes?.position
        && (object.layers.mask === 0 || (object.layers.mask & cameraMask) !== 0)
        && (Array.isArray(object.material)
          ? object.material.some(isOpaqueMaterial) : isOpaqueMaterial(object.material))) {
      let mesh = leaves[leafCount++];
      if (!mesh) {
        mesh = new THREE.Mesh(object.geometry, silhouette);
        mesh.matrixAutoUpdate = false;
        leaves.push(mesh);
        scene.add(mesh);
      }
      mesh.visible = true;
      mesh.geometry = object.geometry;
      mesh.matrix.copy(object.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
    }
    for (const child of object.children) addHull(child);
  }

  function isOpaqueMaterial(material) {
    return material?.visible === true && (!material.transparent || material.alphaTest > 0);
  }

  function linked(material) {
    const program = renderer.properties?.get(material).currentProgram?.program;
    const gl = renderer.getContext?.();
    return !!program && gl.getProgramParameter(program, gl.LINK_STATUS);
  }

  function prepare(camera, selectionInk) {
    if (ready !== null) return ready;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(target);
      const gl = renderer.getContext();
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return (ready = false);
      setSelection(selectionInk);
      renderer.compile(scene, camera);
      ready = linked(silhouette) && (!selectionMaterial || (selectionLinked = linked(selectionMaterial)));
    } catch {
      ready = false;
    } finally {
      selection.visible = false;
      selection.geometry = boxes;
      renderer.setRenderTarget(previous);
    }
    return ready;
  }

  function setSelection(source) {
    selection.visible = !!source?.visible;
    if (!source) return;
    if (source.material !== selectionSource) {
      selectionMaterial?.dispose();
      selectionSource = source.material;
      selectionMaterial = selectionSource.clone();
      selectionMaterial.name = 'sf-slow-time-selection-ink';
      selectionMaterial.uniforms = selectionSource.uniforms;
      selectionMaterial.transparent = false;
      selectionMaterial.depthTest = false;
      selectionMaterial.blending = THREE.NoBlending;
      // The ink shader already discards everything outside the actual selection mark.
      selectionMaterial.fragmentShader = `#define main selectionInk\n${selectionSource.fragmentShader}
        #undef main
        void main() { selectionInk(); gl_FragColor = vec4(1.0); }`;
      selection.material = selectionMaterial;
      selectionLinked = false;
    }
    selection.geometry = source.geometry;
    selection.matrix.copy(source.matrixWorld);
    selection.matrixWorldNeedsUpdate = true;
  }

  function draw(camera, inputs, roots, selectionInk) {
    if (!inputs || !camera || !prepare(camera, selectionInk)) return null;
    const previous = renderer.getRenderTarget();
    try {
      cameraMask = camera.layers.mask;
      for (let i = 0; i < inputs.bodyCount; i++) {
        const root = roots?.get(inputs.bodyIds[i]);
        if (root?.parent) addHull(root);
      }
      const count = inputs.boxVertexCount;
      boxes.setDrawRange(0, count);
      if (count) {
        for (let i = 0; i < count * 3; i++) positions.array[i] = inputs.boxPositions[i];
        positions.needsUpdate = true;
      }
      setSelection(selectionInk);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera); // A solid scene background clears the single channel to black.
      if (selection.visible && !selectionLinked) {
        selectionLinked = linked(selectionMaterial);
        if (!selectionLinked) {
          ready = false;
          return null;
        }
      }
      return target.texture;
    } catch {
      ready = false;
      return null;
    } finally {
      for (let i = 0; i < leafCount; i++) {
        leaves[i].visible = false;
        leaves[i].geometry = boxes;
      }
      leafCount = 0;
      selection.visible = false;
      selection.geometry = boxes;
      renderer.setRenderTarget(previous);
    }
  }

  return {
    draw, prepare, resize,
    resources: () => [target, boxes, silhouette, selectionMaterial],
    rebuild() {
      target.dispose();
      ready = null;
      selectionLinked = false;
    },
    dispose() {
      target.dispose();
      boxes.dispose();
      silhouette.dispose();
      selectionMaterial?.dispose();
    },
  };
}
