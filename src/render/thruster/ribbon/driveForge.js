/**
 * The drive FORGE — the steady mouth where the live plume begins.
 *
 * The forge is nozzle-local and belongs to the live engine, not to recorded history. It provides a
 * coaxial luminous collar so the plume visibly emerges from the bell at every camera angle. It has
 * no pulse clock and does not synchronize with the contrail: the contrail is immutable historical
 * light, while this is a steady source whose intensity follows the current drive envelope.
 */
import * as THREE from 'three';

/** Length of the collar in world units. Long enough to be a mouth, short enough not to be a jet. */
export const FORGE_LENGTH_WU = 5.4;
/** Mouth and aft radii as multiples of the throat radius. */
export const FORGE_MOUTH_SCALE = 0.94;
export const FORGE_AFT_SCALE = 1.52;
// Six axial spans for the luminous collar. The other eight rows of the
// original mesh budget now form the physical discharge channel at its lip.
const RINGS = 6;
const SEGS = 28;

const FORGE_VERT = /* glsl */`
  precision highp float;

  attribute float aTube;

  uniform float uLength;
  uniform float uMouthRadius;
  uniform float uAftRadius;

  varying float vTube;
  varying vec3  vWorldPos;
  varying vec3  vNormal;

  void main() {
    vTube = aTube;
    // An annular sheet converges just aft of the discharge channel, then
    // opens into the translucent shoulder at the base of the free jet.
    float radius = mix(uMouthRadius, uAftRadius, aTube)
      * (1.0 - 0.4 * smoothstep(0.0, 0.34, aTube) * (1.0 - smoothstep(0.34, 0.96, aTube)));
    vec3 local = vec3(position.x * radius, position.y * radius, aTube * uLength);
    // Every forge of one drive is one instance of one draw; the instance carries its nozzle pose.
    mat4 forgeMatrix = modelMatrix * instanceMatrix;
    vec4 world = forgeMatrix * vec4(local, 1.0);
    vWorldPos = world.xyz;
    vNormal = normalize(mat3(forgeMatrix) * vec3(position.x, position.y, 0.0));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FORGE_FRAG = /* glsl */`
  precision highp float;

  uniform vec3  uCoreColor;
  uniform vec3  uEdgeColor;
  uniform float uDrive;
  uniform float uBoost;
  uniform float uOpacity;
  uniform float uRadiance;
  uniform vec3  uCamPos;

  varying float vTube;
  varying vec3  vWorldPos;
  varying vec3  vNormal;

  void main() {
    vec3 V = normalize(uCamPos - vWorldPos);
    float facing = abs(dot(normalize(vNormal), V));
    float graze = clamp(1.0 - facing, 0.0, 1.0);
    float shell = 0.22 + graze * graze * 0.78;
    float lip = 1.0 - smoothstep(0.0, 0.18, vTube);
    float body = (1.0 - vTube) * (1.0 - vTube);
    float lit = smoothstep(0.0, 0.60, uDrive);
    float energy = (0.30 + uDrive * 0.8 + uBoost * 0.32) * lit;
    vec3 col = mix(uEdgeColor, uCoreColor, lip * (0.35 + uBoost * 0.32));
    float alpha = (lip * 0.68 + body * 0.68) * shell * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * uRadiance * energy, alpha);
  }
`;

function buildForgeGeometry(T) {
  const verts = (RINGS + 1) * (SEGS + 1);
  const position = new Float32Array(verts * 3);
  const tube = new Float32Array(verts);
  let v = 0;
  for (let r = 0; r <= RINGS; r++) {
    const t = r / RINGS;
    for (let s = 0; s <= SEGS; s++) {
      const a = (s / SEGS) * Math.PI * 2;
      position[v * 3] = Math.cos(a);
      position[v * 3 + 1] = Math.sin(a);
      position[v * 3 + 2] = 0;
      tube[v] = t;
      v++;
    }
  }

  const quads = RINGS * SEGS;
  const index = new Uint16Array(quads * 6);
  let i = 0;
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < SEGS; s++) {
      const a = r * (SEGS + 1) + s;
      const b = a + 1;
      const c = a + (SEGS + 1);
      const d = c + 1;
      index[i++] = a; index[i++] = b; index[i++] = c;
      index[i++] = b; index[i++] = d; index[i++] = c;
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(position, 3));
  geo.setAttribute('aTube', new T.BufferAttribute(tube, 1));
  geo.setIndex(new T.BufferAttribute(index, 1));
  return geo;
}

// A detached nozzle aims its local +Z at the target. Use Object3D.lookAt's
// rotation directly, without updating a scratch scene node or its Euler.
export class NozzlePose {
  constructor(T) {
    this.position = new T.Vector3();
    this.scale = new T.Vector3();
    this.up = T.Object3D.DEFAULT_UP.clone();
    this.rotation = new T.Quaternion();
    this.matrix = new T.Matrix4();
  }

  aimAt(target) {
    this.rotation.setFromRotationMatrix(this.matrix.lookAt(target, this.position, this.up));
    return this.matrix.compose(this.position, this.rotation, this.scale);
  }
}

// Straight flight moves the anchor while the bells keep their local poses.
// Compare at buffer precision. Publish the small buffer as one unit if any
// row changed, so a skipped draw or a temporarily hidden row stays current.
export function writeNozzlePose(mesh, index, matrix) {
  const data = mesh.instanceMatrix.array;
  const offset = index * 16;
  for (let i = 0; i < 16; i++) {
    if (Object.is(data[offset + i], Math.fround(matrix.elements[i]))) continue;
    mesh.setMatrixAt(index, matrix);
    return true;
  }
  return false;
}

/**
 * The steady forges of one drive: one per nozzle, all drawn as instances of ONE submission. Each
 * forge sits at its nozzle and points along the direction the live plume leaves. The collar reads
 * the drive envelope, which every nozzle of one drive shares, so the uniforms are common and only
 * the pose is per instance. `opts.count` is the number of nozzles (default 1).
 */
export class DriveForge {
  constructor(T = THREE, opts = {}) {
    this.THREE = T;
    this.count = Math.max(1, Math.min(8, Math.floor(opts.count || 1)));
    this.mouthScale = opts.mouthScale ?? FORGE_MOUTH_SCALE;
    this.aftScale = opts.aftScale ?? FORGE_AFT_SCALE;
    this.geometry = buildForgeGeometry(T);
    this.material = new T.ShaderMaterial({
      uniforms: {
        uLength: { value: opts.lengthWU != null ? opts.lengthWU : FORGE_LENGTH_WU },
        uMouthRadius: { value: 1.3 },
        uAftRadius: { value: 2.1 },
        uCoreColor: { value: new T.Color(1.0, 0.99, 0.97) },
        uEdgeColor: { value: new T.Color(0.16, 0.66, 1.0) },
        uDrive: { value: 0 },
        uBoost: { value: 0 },
        uOpacity: { value: opts.opacity ?? 0.58 },
        uRadiance: { value: opts.radiance ?? 2.5 },
        uCamPos: { value: new T.Vector3() },
      },
      vertexShader: FORGE_VERT,
      fragmentShader: FORGE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: T.AdditiveBlending,
      // Both faces of the collar are shaded. Additive light with no depth write is
      // order-independent, so the back and front faces go out in one submission (the two-pass
      // transparent split adds an identical second draw and nothing to the picture).
      side: T.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    this.mesh = new T.InstancedMesh(this.geometry, this.material, this.count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.count = 0;
    this._aim = new T.Vector3();
    this._pose = new NozzlePose(T);
    this._shown = new Uint8Array(this.count);
    // Per-forge nozzle pose (world-in-parent). The draw sits at the first shown nozzle so the
    // transparent sort sees the collar where it is; instances are stored relative to it.
    this._poses = Array.from({ length: this.count }, () => new T.Matrix4());
    this._relative = new T.Matrix4();
  }

  attach(parent) {
    if (parent && this.mesh.parent !== parent) parent.add(this.mesh);
  }

  setCamera(camera) {
    if (camera) this.material.uniforms.uCamPos.value.copy(camera.position);
  }

  _hide(index) {
    this._shown[index] = 0;
    this._poses[index].makeScale(0, 0, 0);
  }

  _publishCount() {
    // Instances past the last shown forge are not submitted; a hidden forge below it is a
    // zero-scale instance (no fragments).
    let n = 0;
    let anchor = -1;
    for (let i = 0; i < this.count; i++) {
      if (!this._shown[i]) continue;
      n = i + 1;
      if (anchor < 0) anchor = i;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (anchor < 0) return;
    const e = this._poses[anchor].elements;
    const ax = e[12], ay = e[13], az = e[14];
    if (this.mesh.position.x !== ax || this.mesh.position.y !== ay || this.mesh.position.z !== az) {
      this.mesh.position.set(ax, ay, az);
      this.mesh.updateMatrixWorld();
    }
    let changed = false;
    for (let i = 0; i < n; i++) {
      const rel = this._relative.copy(this._poses[i]);
      rel.elements[12] -= ax; rel.elements[13] -= ay; rel.elements[14] -= az;
      if (writeNozzlePose(this.mesh, i, rel)) changed = true;
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * @param {{x:number,y:number,z:number,aftX?:number,aftY?:number,aftZ?:number}|null} nozzle where the bell is; its current aft axis is authoritative
   * @param {{x:number,y:number,z:number}|null} aft fallback direction for legacy callers only
   * @param {object} env current drive envelope; reads drive, boost and throatRadius
   * @param {number} [index] which nozzle's forge (0..count-1)
   */
  update(nozzle, aft, env, index = 0) {
    const slot = Number.isInteger(index) && index >= 0 && index < this.count ? index : 0;
    this._writePose(nozzle, aft, slot, nozzle && this._setEnvelope(env));
    this._publishCount();
  }

  // The bells share one envelope and one instance buffer. Settle every pose
  // before choosing the transparent sort anchor or writing any instance.
  updateNozzles(nozzles, count, env) {
    const shown = count > 0 && this._setEnvelope(env);
    for (let i = 0; i < this.count; i++) {
      this._writePose(i < count ? nozzles[i] : null, null, i, shown);
    }
    this._publishCount();
  }

  _setEnvelope(env) {
    const drive = Math.max(0, Math.min(1.4, env?.drive || 0));
    const u = this.material.uniforms;
    u.uDrive.value = drive;
    u.uBoost.value = Math.max(0, env?.boost || 0);
    const throat = env?.throatRadius ?? 1.32;
    u.uMouthRadius.value = throat * this.mouthScale;
    u.uAftRadius.value = throat * this.aftScale;
    return drive > 0.004;
  }

  _writePose(nozzle, aft, slot, shown) {
    if (!nozzle) return this._hide(slot);
    // A live collar follows its nozzle, never the tangent of recorded history.
    let aimX = nozzle.aftX, aimY = nozzle.aftY || 0, aimZ = nozzle.aftZ;
    let aimLen = Number.isFinite(aimX) && Number.isFinite(aimZ) ? Math.hypot(aimX, aimY, aimZ) : 0;
    if (!(aimLen > 1e-6)) {
      aimX = aft?.x || 0; aimY = aft?.y || 0; aimZ = aft?.z || 0;
      aimLen = Math.hypot(aimX, aimY, aimZ);
      if (!(aimLen > 1e-6)) return this._hide(slot);
    }

    const pose = this._pose;
    pose.position.set(nozzle.x, nozzle.y, nozzle.z);
    this._aim.set(
      nozzle.x + aimX / aimLen,
      nozzle.y + aimY / aimLen,
      nozzle.z + aimZ / aimLen,
    );
    // Local XY spans the lips. Keep axial length and the mounted aim intact.
    const scale = nozzle.seatScale || 1;
    if (shown) pose.scale.set(scale, scale, 1);
    else pose.scale.setScalar(0);
    this._poses[slot].copy(pose.aimAt(this._aim));
    this._shown[slot] = shown ? 1 : 0;
  }

  inspect() {
    return {
      element: 'forge',
      construction: 'coaxial-collar',
      billboard: false,
      temporalModulation: false,
      aimSource: 'current-nozzle-axis',
      visible: !!this.mesh.visible,
      instances: this.mesh.count,
      lengthWU: this.material.uniforms.uLength.value,
      mouthRadius: this.material.uniforms.uMouthRadius.value,
    };
  }

  contextLossResources() {
    return [this.mesh, this.geometry, this.material, this.mesh.instanceMatrix].filter(Boolean);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}

export default DriveForge;
