import { Matrix4, Vector4 } from 'three';
import { preserveIllustratedPass } from '../shaderPoseProvenance.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// Blowout and secondary tear for each pressurised hull, centred on a real
// skin or a replaceable panel, in the same local frame as the fitted gear.
// One side takes the load. Keep the canopy, silhouette and callsigns legible.
const breaches = {
  ship_wasp:       [[-.57, .042, -.344, .226], [-.465, .084, -.048, .127], .12],
  ship_kestrel:    [[-.516, .056, -.269, .22], [-.688, .136, -.075, .153], -.63],
  ship_mule:       [[-.549, .15, .232, .229], [-.606, .103, -.027, .137], 1.25],
  ship_hornet:     [[-.39, .019, -.326, .211], [-.64, .022, -.553, .123], -.79],
  ship_pelican:    [[-.47, .139, -.113, .254], [-.605, .043, -.279, .166], .58],
  ship_atlas:      [[-.29, .069, -.178, .198], [-.624, .084, -.064, .143], 1.08],
  ship_ranger:     [[-.49, .038, .285, .205], [-.334, .019, .175, .128], -.49],
  ship_drifter:    [[-.46, .081, .121, .188], [-.651, .019, .191, .133], .74],
  ship_ironback:   [[-.601, .074, -.121, .198], [-.447, .07, .028, .118], -.26],
  ship_hawser:     [[-.499, .075, -.157, .204], [-.67, .05, -.142, .135], .21],
  ship_warden:     [[-.484, .077, .141, .197], [-.663, .047, .076, .151], 1.19],
  ship_bastion:    [[-.506, .082, -.159, .21], [-.653, .039, .064, .128], -.61],
  ship_colossus:   [[-.551, .081, .104, .208], [-.724, .036, -.077, .121], .52],
  ship_leviathan:  [[-.593, .09, -.142, .212], [-.736, .047, -.09, .137], -1.28],
};

export const breachedSide = id => Math.sign(breaches[id][0][2]);

// A pristine plate has the ordinary ship finish. Keep the original shader
// alongside the private one, keyed by the actual hook so a copied tag or
// replacement material cannot accidentally authorize a shared draw.
const plateFinishes = new WeakMap();

export function rememberIntactPlate(material, source, tier) {
  const { onBeforeCompile, customProgramCacheKey } = source;
  plateFinishes.set(material.onBeforeCompile, { hooks: { onBeforeCompile, customProgramCacheKey }, tier });
}

export function intactPlateFinish(material) {
  const plate = plateFinishes.get(material.onBeforeCompile);
  if (!plate) return null;
  // Only used while fitting a carrier. Read the live paint, textures and
  // transforms without allocating or uploading a second direct material.
  const source = Object.assign(Object.create(material), plate.hooks);
  return { source, tier: plate.tier };
}

const FRAG = /* glsl */`
  uniform vec4 sfBreakA;
  uniform vec4 sfBreakB;
  uniform vec4 sfBreakAxis;
  uniform float sfBreakTier;
  varying vec3 vBreakPosition;

  float sfSplitGrain(vec2 p) {
    vec3 a = fract(vec3(floor(p).xyx) * vec3(.1031,.1030,.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.x + a.y) * a.z);
  }

  // A peeled metal lip around an open seam. Longitudinal scoring trails
  // aft from the fault. Restrict the fine marks to the exposed footprint.
  vec3 sfBreach(vec3 surface) {
    vec3 a = (vBreakPosition - sfBreakA.xyz) / sfBreakA.w;
    vec3 b = (vBreakPosition - sfBreakB.xyz) / sfBreakB.w;
    float stage = sfBreakTier;
    float secondary = step(1.5, stage);
    float mainSize = min(1.0, .16 + .41 * stage);
    a /= mainSize;
    b /= mix(.01, .79 + .18 * (stage - 2.0), secondary);
    bool primary = dot(a,a) < dot(b,b);
    vec3 p = primary ? a : b;
    vec2 axis = primary ? sfBreakAxis.xy : sfBreakAxis.zw;
    p.xz = mat2(axis.x, -axis.y, axis.y, axis.x) * p.xz;
    p.z -= .23 * p.x;
    p.y *= .82;
    vec2 cut = vec2(p.x - .36*p.z, p.z - .48*p.y);
    float aa = min(.18, max(.008, fwidth(cut.y)));
    float ribPhase = cut.x * 4.8 + cut.y * .6;
    float ribPx = fwidth(ribPhase);
    float d = length(p * vec3(.84, 1.06, 1.23));
    if (d > 1.52) return surface;
    float grain = sfSplitGrain(cut * vec2(16., 27.) + sin(cut.yx * 32.0));
    float soot = sfSplitGrain(cut * vec2(35., 69.) + grain);
    float strip = sfSplitGrain(vec2(cut.x * 2.2, cut.y * 27.));
    float track = smoothstep(.05, .5, -p.x) * strip;
    float depth = d + .12 * grain + .091 * soot - .31 * track;
    float ash = 1.0 - smoothstep(.42, 1.14, depth);
    float burnt = 1.0 - smoothstep(.32, .84, depth);
    vec3 oxide = mix(vec3(.016,.01,.012), vec3(.107,.035,.011), grain * .74);
    surface = mix(surface, surface * (.17 + .24 * soot) + oxide * .35, ash);
    surface = mix(surface, oxide * .42 + surface * .09, burnt);
    float cleft = abs(cut.y + .20 * cut.x + .047 * (strip - .5));
    float tear = max(cleft * 2.25 + .26 * abs(cut.x), .54 * d) + .093 * grain;
    float lip = 1.0 - smoothstep(.007, .040 + aa, abs(tear - .39));
    float openSeam = (1.0 - smoothstep(.29 - aa, .32 + aa, tear)) * burnt;
    // Widen each unresolved rib to one pixel, reducing its peak by the
    // same factor. The two smooth edges cover 2 * (.50 - .42) per period.
    float ribGain = .16 / clamp(ribPx, .16, .5);
    float ribDist = .5 - abs(fract(ribPhase) - .5);
    float ribs = (1.0 - smoothstep(.02, .14, ribDist * ribGain)) * ribGain;
    ribs = mix(ribs, .16, smoothstep(.30, .50, ribPx));
    float seam = 1.0 - smoothstep(.04, .095 + aa, cleft);
    float heat = openSeam * (1.0 - .8 * ribs) * (.17 + .82 * seam) * (.67 + .55 * strip);
    heat *= primary ? 1.0 : .62;
    surface = mix(surface, vec3(.011,.009,.007) + ribs * vec3(.12,.055,.031), openSeam);
    surface += (vec3(.38,.26,.17) + surface * .5) * lip * ash * (1.0 - .79 * soot);
    surface += vec3(2.84, .46, .042) * (heat + .15 * lip * grain * burnt) * min(1.0, .44 * stage);
    return surface;
  }
`;

// The package may be quantised, merged or have animated parents. Stamp
// the neutral transform once per skin to make the scar follow the metal
// even when the damaged armour is pried away or the ship rolls.
function skin(mesh, hull, uniforms, owned) {
  const local = new Matrix4();
  for (let n = mesh; n && n !== hull; n = n.parent) {
    if (n.matrixAutoUpdate) n.updateMatrix();
    local.premultiply(n.matrix);
  }
  const material = cloneMaterialPreservingShaderHooks(mesh.material);
  material.userData.spacefaceSharedAsset = false;
  material.userData.spacefaceBatchKey = material.uuid;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function hullBreach(shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.sfBreakFrame = { value: local };
    // Keep the hall's lighting functions in a common prefix across all
    // plated and intact surfaces when the baker combines their hooks.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 sfBreakFrame;\nvarying vec3 vBreakPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBreakPosition = (sfBreakFrame * vec4(position,1.)).xyz;');
    shader.fragmentShader = FRAG + shader.fragmentShader.replace('#include <opaque_fragment>',
      'if (sfBreakTier > .5) outgoingLight = sfBreach(outgoingLight);\n#include <opaque_fragment>');
  };
  preserveIllustratedPass(material, before);
  material.customProgramCacheKey = () => key + '|sf-plating-breach-1';
  rememberIntactPlate(material, mesh.material, uniforms.sfBreakTier);
  mesh.material = material;
  mesh.userData.keepSeparate = true;
  owned.push(material);
}

const PLATE = /(?:^|_)LOD[012]_.*(?:Hull|Armor|Livery|BrushedMetal|Mechanical(?:Dark)?)(?:_\d+)?$|^(?:Shiv_27|Mule_RecoveryCoach|ServicePlates_ship_\w+)$/;

export function installHullBreach(hull, id, owned, tier) {
  const holes = breaches[id];
  if (!holes || !owned) return;
  const axis = holes[2], cross = axis + 1.25;
  const direction = new Vector4(Math.cos(axis), Math.sin(axis), Math.cos(cross), Math.sin(cross));
  const second = new Vector4().fromArray(holes[1]);
  const uniforms = {
    sfBreakA: { value: new Vector4().fromArray(holes[0]) },
    sfBreakB: { value: second },
    sfBreakAxis: { value: direction },
    sfBreakTier: { value: tier },
  };
  hull.traverse(node => {
    if (node.isMesh && !node.isInstancedMesh && node.material?.isMeshStandardMaterial && !node.material.transparent
        && (PLATE.test(node.name) || /^(?:Hitch|Drifter|Hawser)_/.test(node.geometry?.name))) {
      skin(node, hull, uniforms, owned);
    }
  });
  // Only the primary failure is tied to a fixed weak point. In flight the
  // secondary tear opens where the last confirmed hit or slam actually sat.
  // Latch its position once visible so later fire can't slide it around.
  hull.userData.scoreHullBreach = seat => {
    if (uniforms.sfBreakTier.value >= 2 || !seat?.part?.isMesh || !seat.attached) return;
    if (!Number.isFinite(seat.x + seat.y + seat.z)) return;
    second.set(seat.x, seat.y, seat.z, holes[1][3]);
    const len = Math.hypot(seat.skidX, seat.skidZ);
    direction.z = len > .01 ? seat.skidX / len : Math.cos(cross);
    direction.w = len > .01 ? seat.skidZ / len : Math.sin(cross);
  };
  return current => {
    if (current === 0 && uniforms.sfBreakTier.value !== 0) {
      second.fromArray(holes[1]);
      direction.z = Math.cos(cross);
      direction.w = Math.sin(cross);
    }
    uniforms.sfBreakTier.value = current;
  };
}
