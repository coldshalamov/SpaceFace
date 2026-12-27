import * as THREE from 'three';
import { collectPresentedBodyLeaves, matchesPresentedOwner } from './worldObjectPicking.js';
import { readAsteroidDraw } from './instanceLayer/instanceLayer.js';

function presentedRoot(state, entity, out = null) {
  const root = state?.render?.meshes?.get?.(entity.id) || entity.mesh;
  if (!root || root.visible === false || !matchesPresentedOwner(root, entity)) return null;
  const body = root.userData?.asteroidInstanceBody;
  let member;
  if (body) {
    member = readAsteroidDraw(body, _drawMatrix);
    if (member === null || (member && (member.entityId !== entity.id || member.ownerRoot !== root
      || (member.generation != null && member.generation !== entity.occupantGeneration)))) return null;
  }
  if (out) {
    const x = member ? _drawMatrix.elements[12] : root.position?.x;
    const y = member ? _drawMatrix.elements[13] : root.position?.y;
    const z = member ? _drawMatrix.elements[14] : root.position?.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const origin = state.world?.frameOrigin;
    out.x = x + (Number.isFinite(origin?.x) ? origin.x : 0);
    out.y = Number.isFinite(y) ? y : entity.pos?.y || 0;
    out.z = z + (Number.isFinite(origin?.z) ? origin.z : 0);
  }
  return root;
}

const _drawMatrix = new THREE.Matrix4();

// The HUD projects the same frame-local draw that owns the hover silhouette.
export function readPresentedWorldPosition(state, entity, out) {
  const root = presentedRoot(state, entity, out);
  if (!root) {
    out.x = entity.pos.x;
    out.y = entity.pos.y || 0;
    out.z = entity.pos.z;
  } else if (entity.type === 'pickup') {
    // The intake lifts the direct child of a yaw-only pickup root. A pooled
    // leaf may be hidden while its matrix is drawn by the carrier. Keep the
    // root XZ for Line range and aim; only the label's height follows the lift.
    const body = root.userData?.gem || (root.userData?.pickupVisual === 'credit_chip' && root.children?.[0]);
    if (body?.parent === root) out.y += body.position.y * root.scale.y;
  }
  return out;
}

// A faint surface tint, weighted toward grazing edges, preserves the authored lighting and detail.
// Normal alpha blending keeps overlapping parts from accumulating a flat, luminous white wash.
const LIFT = 0.08;
// Large subjects need less tint because they cover much more of the picture.
const LIFT_BIG_FROM_WU = 50;
const LIFT_BIG_TO_WU = 260;
const LIFT_BIG_FLOOR = 0.055;
const _liftBox = new THREE.Box3();
const _liftSize = new THREE.Vector3();
export function hoverLiftForSize(sizeWu) {
  const t = Math.min(1, Math.max(0, (sizeWu - LIFT_BIG_FROM_WU) / (LIFT_BIG_TO_WU - LIFT_BIG_FROM_WU)));
  return LIFT + (LIFT_BIG_FLOOR - LIFT) * t;
}
export const HOVER_TINTS = Object.freeze({
  hostile: [1.0, 0.27, 0.31],
  friendly: [0.38, 0.82, 1.0],
  neutral: [1.0, 0.92, 0.72],
});

function ancestorChainVisible(object, stopAt) {
  for (let node = object.parent; node && node !== stopAt; node = node.parent) {
    if (node.visible === false) return false;
  }
  return true;
}

export function createObjectHoverFeedback(env) {
  const scene = env && env.scene;
  const material = new THREE.ShaderMaterial({
    uniforms: { uLift: { value: LIFT }, uColor: { value: new THREE.Color(...HOVER_TINTS.neutral) } },
    vertexShader: `
      varying vec3 vHoverNormal;
      varying vec3 vHoverView;
      void main() {
        #include <begin_vertex>
        #include <project_vertex>
        vHoverNormal = normalMatrix * normal;
        vHoverView = -mvPosition.xyz;
      }`,
    fragmentShader: `
      uniform float uLift;
      uniform vec3 uColor;
      varying vec3 vHoverNormal;
      varying vec3 vHoverView;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vHoverNormal), normalize(vHoverView)));
        gl_FragColor = vec4(uColor, uLift * (0.28 + 0.72 * rim * rim));
      }`,
    transparent: true,
    blending: THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
  });
  const placeholderGeometry = new THREE.BufferGeometry();
  const group = new THREE.Group();
  group.name = 'worldObjectHover';
  group.visible = false;
  group.matrixAutoUpdate = false;
  if (scene && typeof scene.add === 'function') scene.add(group);

  const pool = [];
  const scratchLeaves = [];
  const leafMeshes = new Map();
  let subject = null;
  let warmGeometry = null;
  let warmMesh = null;
  let disposed = false;

  // The interface refreshes this before the frame has moved the bodies, so a fast one would leave its
  // tint a whole picture behind. Read the pose again as each mesh is drawn, once the body has its own.
  function placeOnDrawnLeaf() {
    const leaf = this.userData.leaf;
    if (!leaf) return;
    if (leaf.userData?.asteroidInstanceAdopted) readAsteroidDraw(leaf, this.matrixWorld);
    else this.matrixWorld.copy(leaf.matrixWorld);
  }

  function takeMesh() {
    let m = pool.pop();
    if (!m) {
      m = new THREE.Mesh(placeholderGeometry, material);
      m.matrixAutoUpdate = false;
      m.frustumCulled = true;
      m.renderOrder = 2;
      m.onBeforeRender = placeOnDrawnLeaf;
    }
    group.add(m);
    return m;
  }

  function releaseMesh(m) {
    group.remove(m);
    m.userData.leaf = null;
    m.visible = false;
    m.geometry = placeholderGeometry;
    pool.push(m);
  }

  function subjectPresented(root) {
    for (let node = root; node; node = node.parent) {
      if (node.visible === false) return false;
      if (scene && node === scene) return true;
      if (!node.parent) break;
    }
    return !scene;
  }

  function leafDrawn(leaf) {
    if (!ancestorChainVisible(leaf, subject)) return false;
    if (leaf.visible !== false) return true;
    const ud = leaf.userData || {};
    if (!(ud.asteroidInstanceAdopted === true || ud.spacefaceInstanceProxy === true
      || ud.spacefaceStaticBatchProxy === true || ud.spacefaceRenderPackagePooled === true)) {
      return false;
    }
    return ud.poolLeafVisible !== false;
  }

  function syncLeaves() {
    collectPresentedBodyLeaves(subject, scratchLeaves);
    if (!scratchLeaves.length) {
      for (const m of leafMeshes.values()) releaseMesh(m);
      leafMeshes.clear();
      return;
    }
    for (const leaf of scratchLeaves) {
      let m = leafMeshes.get(leaf);
      if (!m) { m = takeMesh(); m.userData.leaf = leaf; leafMeshes.set(leaf, m); }
      if (m.geometry !== leaf.geometry) m.geometry = leaf.geometry;
      const member = leaf.userData?.asteroidInstanceAdopted ? readAsteroidDraw(leaf, m.matrix) : undefined;
      if (member === null) { m.visible = false; continue; }
      if (!member) {
        if (typeof leaf.updateWorldMatrix === 'function') leaf.updateWorldMatrix(true, false);
        m.matrix.copy(leaf.matrixWorld);
      }
      m.matrixWorld.copy(m.matrix);
      m.matrixWorldNeedsUpdate = false;
      m.visible = leafDrawn(leaf);
    }
    // Traversal visits each drawn leaf once. After inserting new leaves, an excess slot is
    // the only way anything can have left (including a same-count LOD swap). Keep the
    // ordinary moving hover to a single linear pass, with no per-frame membership scratch.
    if (leafMeshes.size > scratchLeaves.length) {
      const current = new Set(scratchLeaves);
      for (const [leaf, m] of leafMeshes) {
        if (!current.has(leaf)) { releaseMesh(m); leafMeshes.delete(leaf); }
      }
    }
  }

  function setTint(kind) {
    const t = HOVER_TINTS[kind] || HOVER_TINTS.neutral;
    material.uniforms.uColor.value.setRGB(t[0], t[1], t[2]);
  }

  function setSubject(root) {
    if (disposed) return;
    if (root === subject) return;
    subject = root || null;
    if (!subject) {
      scratchLeaves.length = 0;
      for (const m of leafMeshes.values()) releaseMesh(m);
      leafMeshes.clear();
      group.visible = false;
      return;
    }
    try {
      _liftBox.setFromObject(subject);
      _liftBox.getSize(_liftSize);
      material.uniforms.uLift.value = hoverLiftForSize(Math.max(_liftSize.x, _liftSize.z) * 0.5);
    } catch (_) { material.uniforms.uLift.value = LIFT; }
    syncLeaves();
    group.visible = leafMeshes.size > 0;
  }

  function update() {
    if (disposed || !subject) return;
    if (!subjectPresented(subject)) {
      setSubject(null);
      return;
    }
    syncLeaves();
    group.visible = leafMeshes.size > 0;
  }

  function warmup() {
    if (disposed) return null;
    if (!warmGeometry) {
      warmGeometry = new THREE.PlaneGeometry(0.001, 0.001);
      warmMesh = new THREE.Mesh(warmGeometry, material);
      group.add(warmMesh);
    }
    return group;
  }

  function dispose(options = {}) {
    if (disposed) return;
    subject = null;
    scratchLeaves.length = 0;
    for (const m of leafMeshes.values()) releaseMesh(m);
    leafMeshes.clear();
    group.visible = false;
    disposed = true;
    for (const m of pool) m.geometry = placeholderGeometry;
    pool.length = 0;
    if (warmMesh && warmMesh.parent) warmMesh.parent.remove(warmMesh);
    if (group.parent) group.parent.remove(group);
    if (options.disposeGpu !== false) {
      try { material.dispose(); } catch (_) {}
      try { warmGeometry && warmGeometry.dispose(); } catch (_) {}
      try { placeholderGeometry.dispose(); } catch (_) {}
    }
    warmMesh = null;
    warmGeometry = null;
    subject = null;
  }

  return {
    setSubject,
    setTint,
    clear: () => setSubject(null),
    update,
    warmup,
    dispose,
    get subject() { return subject; },
    get overlayCount() { return leafMeshes.size; },
  };
}

export function createWorldObjectHoverPresentation(state) {
  let disposed = false;
  let overlay = null;
  let boundScene = null;
  let requestedSubject = null;
  let requestedTint = 'neutral';
  let api = null;

  function currentScene() {
    return (state && state.render && state.render.scene) || null;
  }

  function prewarm() {
    const render = state && state.render;
    if (!overlay || !render || typeof render.compileObjectPipelines !== 'function') return;
    try {
      const p = render.compileObjectPipelines(
        overlay.warmup(),
        { explicit: true, forceIncludeInvisible: true },
      );
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  function bindScene() {
    const scene = currentScene();
    if (scene === boundScene) return;
    if (overlay) {
      try { overlay.dispose(); } catch (_) {}
      overlay = null;
    }
    boundScene = scene;
    if (!scene) return;
    overlay = createObjectHoverFeedback({ scene });
    prewarm();
    try { overlay.setTint(requestedTint); } catch (_) {}
    if (requestedSubject) {
      try { overlay.setSubject(requestedSubject); } catch (_) {}
    }
  }

  function setTint(kind) {
    requestedTint = kind || 'neutral';
    if (overlay) { try { overlay.setTint(requestedTint); } catch (_) {} }
  }

  function setSubject(root) {
    if (disposed) return;
    requestedSubject = root || null;
    bindScene();
    if (overlay) {
      try { overlay.setSubject(requestedSubject); } catch (_) {}
    }
  }

  api = {
    setSubject: (root) => setSubject(root),
    clear: () => setSubject(null),
    get subject() { return overlay ? overlay.subject : null; },
  };

  function publishApi() {
    const render = state && state.render;
    if (render && render.worldObjectHover == null) render.worldObjectHover = api;
  }

  function update() {
    if (disposed) return;
    publishApi();
    bindScene();
    if (overlay) overlay.update();
  }

  publishApi();
  bindScene();

  return {
    setSubject,
    setEntity(entity) {
      const root = entity ? presentedRoot(state, entity) : null;
      if (root !== requestedSubject || root !== overlay?.subject) setSubject(root);
    },
    setTint,
    clear: () => setSubject(null),
    update,
    get subject() { return overlay ? overlay.subject : null; },
    get overlay() { return overlay; },
    dispose() {
      if (disposed) return;
      disposed = true;
      requestedSubject = null;
      if (overlay) {
        try { overlay.dispose(); } catch (_) {}
        overlay = null;
      }
      boundScene = null;
      const render = state && state.render;
      if (render && render.worldObjectHover === api) render.worldObjectHover = null;
    },
  };
}
