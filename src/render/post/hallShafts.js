// The hall shares the quarter-size HDR pyramid tap on every preset. The
// resolved scene depth stops the rays at real hulls, doors and machinery.
import * as THREE from 'three';
import { extendProjectedBox } from './fullscreenPass.js';

export const HALL_STEPS = 8;
export const HALL_GRID = 16;
const SPAN = 512;
const halls = new WeakMap();

export function createHallShafts(scene, root, gate, floor, fixtures) {
  const counts = new Float32Array(HALL_GRID * HALL_GRID);
  // One uvec4 per row, four R8 cells per word. Keep the original quantization
  // and bilinear sampling without changing a texture during the bloom chain.
  const dust = new Uint32Array(counts.length / 4);
  const aperture = new THREE.Vector4(gate.x - gate.dir * gate.hx, gate.z, gate.doorHalfWidth, floor);
  // Vector4 defaults to w = 1. Before the first fixture frame that made
  // both volumes look alive, pinning scene depth for an empty room.
  const source = new THREE.Vector4(0, 0, 0, 0);
  const furnace = new THREE.Vector4(0, 0, 0, 0);
  const toHall = new THREE.Matrix4();
  const toClip = new THREE.Matrix4(), corner = new THREE.Vector4();
  const eye = new THREE.Vector3();
  let pool = null, active = false, dirty = false;
  const hall = {
    dust, source, aperture, furnace, toHall, root,
    projectBounds(u) {
      // Project the same hall space used by the ray, including any rebase.
      // The march spans floor through floor+68, with the furnace ending at
      // floor+45. Expand each volume by two world units for float roundoff.
      toClip.copy(u.uClipToHall.value).invert();
      const gate = u.uHallGateBounds.value.set(Infinity, Infinity, -Infinity, -Infinity);
      const mouth = u.uHallMouthBounds.value.set(Infinity, Infinity, -Infinity, -Infinity);
      if (source.x <= .01) gate.set(1, 1, 0, 0);
      else if (!extendProjectedBox(gate, toClip, corner, aperture.x + 165, aperture.w + 34, aperture.y,
          167, 36, 152)) gate.set(0, 0, 1, 1);
      const radius = 1.5 * furnace.z + 2;
      if (!furnace.w) mouth.set(1, 1, 0, 0);
      else if (!extendProjectedBox(mouth, toClip, corner, furnace.x, aperture.w + 22.5, furnace.y,
          radius, 24.5, radius)) mouth.set(0, 0, 1, 1);
    },
    // Births stir local dust, which settles on the room clock. The live
    // population stays on the GPU, never read back or walked on the CPU.
    charge(kind, x, y, z) {
      if (kind !== 'puff' && kind !== 'spark' && kind !== 'ember') return;
      const m = toHall.elements;
      const dx = x * m[0] + y * m[4] + z * m[8] + m[12] - aperture.x;
      const dz = x * m[2] + y * m[6] + z * m[10] + m[14] - aperture.y;
      const i = Math.floor((dx / SPAN + .25) * HALL_GRID);
      const j = Math.floor((dz / SPAN + .5) * HALL_GRID);
      if (i < 0 || j < 0 || i >= HALL_GRID || j >= HALL_GRID) return;
      const slot = j * HALL_GRID + i;
      counts[slot] = Math.min(1, counts[slot] + (kind === 'puff' ? .16 : .035));
      dirty = true;
    },
    frame(dt, camera, nextPool, time, open, gain, reduceMotion, worldToHall) {
      if (nextPool !== pool) {
        if (pool?.hallShafts === hall) pool.hallShafts = null;
        pool = nextPool;
        if (pool) pool.hallShafts = hall;
      }
      if (dirty || (active && dt > 0)) {
        const decay = Math.exp(-3.8 * Math.max(0, dt));
        active = dirty = false;
        for (let i = 0; i < counts.length; i += 4) {
          let word = 0;
          for (let j = 0; j < 4; ++j) {
            const value = counts[i + j] *= decay;
            word |= Math.round(255 * value) << (8 * j);
          }
          dust[i >> 2] = word;
          if (word) active = true;
        }
      }
      if (worldToHall) toHall.copy(worldToHall);
      else toHall.makeTranslation(-root.position.x, 0, -root.position.z);
      // W: 0 before first frame, 1 clear, 2 with nonzero quantized dust.
      source.set(open, gain, reduceMotion ? 0 : time, active ? 2 : 1);
      // Only the nearest furnace mouth needs the heat-haze accent. Fade it
      // off at distance so changing the nearest seat never flashes the room.
      furnace.w = 0;
      if (!camera?.position) return;
      eye.copy(camera.position).applyMatrix4(toHall);
      let best = Infinity;
      for (const fixture of fixtures) {
        const m = fixture.machine, hearth = m.kind === 'hearth';
        const z = hearth ? m.z : m.z - 14.25;
        const distance = (eye.x - m.x) ** 2 + (eye.z - z) ** 2;
        if (distance >= best) continue;
        best = distance;
        furnace.set(m.x, z, hearth ? 62 : 26, fixture.surging ? 1 : .38);
      }
      furnace.w *= Math.max(0, 1 - best / (440 * 440));
    },
    dispose() {
      if (pool?.hallShafts === hall) pool.hallShafts = null;
      if (halls.get(scene) === hall) halls.delete(scene);
    },
  };
  halls.set(scene, hall);
  return hall;
}

export function hallUniforms(empty) {
  return {
    tHallDepth: empty, uHallDust: new Uint32Array(HALL_GRID * 4), uHallGain: 0, uHallSource: new THREE.Vector4(),
    uHallGate: new THREE.Vector4(), uHallMouth: new THREE.Vector4(), uClipToHall: new THREE.Matrix4(),
    uHallGateBounds: new THREE.Vector4(), uHallMouthBounds: new THREE.Vector4(),
  };
}

export function bindHallShafts(u, scene, camera, depth, empty, divisor, levels) {
  const hall = halls.get(scene);
  if (!hall?.root.visible || !hall.root.parent || !hall.source.w
      || (!hall.source.x && !hall.furnace.w) || !depth || !camera?.projectionMatrixInverse) {
    u.tHallDepth.value = empty;
    u.uHallDust.needsUpdate = false;
    return -1;
  }
  u.tHallDepth.value = depth;
  u.uHallDust.value = hall.dust;
  u.uHallDust.needsUpdate = hall.source.w === 2 && hall.source.x > 0.01;
  u.uHallSource.value.copy(hall.source);
  u.uHallGate.value.copy(hall.aperture);
  u.uHallMouth.value.copy(hall.furnace);
  u.uClipToHall.value.multiplyMatrices(hall.toHall, camera.matrixWorld).multiply(camera.projectionMatrixInverse);
  hall.projectBounds(u);
  return divisor === 2 && levels > 1 ? 1 : 0;
}

export const HALL_SHAFT_GLSL = /* glsl */`
  uniform sampler2D tHallDepth;
  uniform highp uvec4 uHallDust[${HALL_GRID}];

  float hallCell(ivec2 p) {
    uint word = uHallDust[p.y][p.x >> 2];
    return float((word >> uint((p.x & 3) * 8)) & 255u) / 255.0;
  }

  float hallDust(vec2 uv) {
    vec2 p = clamp(uv * ${HALL_GRID.toFixed(1)} - 0.5, 0.0, ${(HALL_GRID - 1).toFixed(1)});
    ivec2 lo = ivec2(p), hi = min(lo + 1, ivec2(${HALL_GRID - 1}));
    vec2 f = fract(p);
    return mix(mix(hallCell(lo), hallCell(ivec2(hi.x, lo.y)), f.x),
               mix(hallCell(ivec2(lo.x, hi.y)), hallCell(hi), f.x), f.y);
  }
  uniform mat4 uClipToHall;
  uniform vec4 uHallSource, uHallGate, uHallMouth;
  uniform float uHallGain;
  uniform vec4 uHallGateBounds, uHallMouthBounds;

  bool outsideHallLight(vec2 uv, vec4 bounds) {
    return any(lessThan(uv, bounds.xy)) || any(greaterThan(uv, bounds.zw));
  }

  // Parametric interval between the lens and the first opaque surface.
  // Restrict all eight taps to the actual volumes. A horizontal or upward
  // view from inside a shaft must not cut it in half at the vanishing line.
  vec2 hallInterval(vec3 origin, vec3 invRay, vec3 centre, vec3 halfSize) {
    vec3 t = (centre - origin) * invRay;
    vec3 r = halfSize * abs(invRay);
    vec3 lo = t - r, hi = t + r;
    return vec2(max(0.0, max(lo.x, max(lo.y, lo.z))), min(1.0, min(hi.x, min(hi.y, hi.z))));
  }
  vec3 hallRay(vec2 uv) {
    bool gate = !outsideHallLight(uv, uHallGateBounds);
    bool mouth = !outsideHallLight(uv, uHallMouthBounds);
    if (!gate && !mouth) return vec3(0.0);
    vec2 clip = uv * 2.0 - 1.0;
    vec4 nearP = uClipToHall * vec4(clip, -1.0, 1.0);
    vec4 hitP = uClipToHall * vec4(clip, 2.0 * textureLod(tHallDepth, uv, 0.0).x - 1.0, 1.0);
    vec3 start = nearP.xyz / nearP.w;
    vec3 ray = hitP.xyz / hitP.w - start;
    vec3 invRay = mix(vec3(-1.0), vec3(1.0), step(vec3(0.0), ray)) / max(abs(ray), vec3(0.0001));
    vec2 span = vec2(1.0, 0.0);
    if (gate) {
      vec2 g = hallInterval(start, invRay, vec3(uHallGate.x + 165.0, uHallGate.w + 34.0, uHallGate.y),
        vec3(165.0, 34.0, 150.0));
      gate = g.x < g.y;
      if (gate) span = g;
    }
    if (mouth) {
      float radius = 1.5 * uHallMouth.z;
      vec2 m = hallInterval(start, invRay, vec3(uHallMouth.x, uHallGate.w + 22.5, uHallMouth.y),
        vec3(radius, 22.5, radius));
      mouth = m.x < m.y;
      if (mouth) span = vec2(min(span.x, m.x), max(span.y, m.y));
    }
    if (!gate && !mouth) return vec3(0.0);
    float from = span.x, to = span.y;
    vec3 stepRay = ray * ((to - from) / float(${HALL_STEPS}));
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${HALL_STEPS}; ++i) {
      vec3 p = start + ray * from + stepRay * (jitter + float(i));
      float h = p.y - uHallGate.w;
      vec2 q = p.xz - uHallGate.xy;
      // The moving leaves expose the source. Incoming bands fan out and
      // rake down from the gate while lifted dust picks up their light.
      float open = uHallSource.x;
      if (gate && q.x > 0.0 && q.x < 330.0 && abs(q.y) < 150.0 && h > 0.0 && h < 68.0) {
        float lane = (q.y - q.x * .10) / (uHallGate.z * open + .17 * q.x);
        float height = (h - 41.0 + .136 * q.x) / (12.0 + q.x * .055);
        float envelope = 1.0 - smoothstep(.18, 1.0, lane * lane + height * height);
        if (envelope > 0.0) {
          float grate = .18 + .82 * smoothstep(.21, .43, abs(fract(lane * 2.5) - .5));
          float dust = uHallSource.w > 1.5 ? hallDust(q / ${SPAN.toFixed(1)} + vec2(.25, .5)) : 0.0;
          float drift = .90 + .10 * sin(q.x * .06 + q.y * .08 + uHallSource.z);
          float light = open * envelope * grate * drift * (.62 + dust * 1.35)
            * (1.0 - smoothstep(80.0, 330.0, q.x));
          // The door's white maintenance lights cut through its warm exhaust.
          sum += mix(vec3(.64, .26, .08), vec3(.55, .82, 1.0), grate * grate) * light;
        }
      }
      if (mouth && h > 0.0 && h < 45.0) {
        vec2 v = (p.xz - uHallMouth.xy) / uHallMouth.z;
        if (dot(v,v) < 1.5) {
          v.x += .12 * sin(h * .26 + v.y * 4.0 - uHallSource.z * 2.8);
          sum += vec3(1.0, .28, .045) * uHallMouth.w * uHallSource.y
            * (1.0 - smoothstep(.1, 1.0, dot(v,v))) * (1.0 - h / 45.0);
        }
      }
    }
    return sum * (uHallGain * min(length(stepRay), 13.0) * .006);
  }
`;
