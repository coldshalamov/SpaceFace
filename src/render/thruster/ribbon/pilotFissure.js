// A single flowing cut through the pilot's discharge. The field stores
// strata of ionised gas, hot veins, and the slivers leaving the vents.
// Planes share the actual path of their bell. Only the plasma travels.
import { FISSURE_DATA, FISSURE_HEIGHT, FISSURE_WIDTH } from '../textures/fissure.generated.js';

export function createFissureMap(T) {
  const src = atob(FISSURE_DATA);
  const pixels = new Uint8Array(src.length * 4);
  for (let i = 0; i < src.length; i++) {
    const cell = src.charCodeAt(i);
    pixels[4 * i] = (cell & 15) * 17;
    pixels[4 * i + 1] = ((cell >>> 4) & 3) * 85;
    pixels[4 * i + 2] = (cell >>> 6) * 85;
    pixels[4 * i + 3] = 255;
  }
  const map = new T.DataTexture(pixels, FISSURE_WIDTH, FISSURE_HEIGHT, T.RGBAFormat);
  map.name = 'Drive fissure';
  map.generateMipmaps = true;
  map.wrapS = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// Four crossed planes carry the dense, hot jet. A larger bank makes a
// blue penumbra, and four jets of ejecta shear off in the wake. Keep the
// pressure cells fixed to the nozzle while the gas streams through them.
export const FISSURE_VERT = /* glsl */`
  uniform vec3 uCamPos;
  varying vec3 vFault;
  void main() {
    float life = aStation / (uStationCount - 1.0);
    float pair = floor(aRibbon * 0.5);
    float kick = uPressure.x;
    float seed = aRibbon * 2.39996;
    float rim = step(1.5, pair);
    float ejecta = step(3.5, pair);
    float mouth = uThroatRadius;
    #ifdef USE_INSTANCING
      mouth *= seatScale();
      seed += float(gl_InstanceID) * 2.67;
    #endif
    // Whole cycles at the clock wrap. A little length modulation at the
    // tip, with no rocking or backwash across the engine mouth.
    float cycle = uTime * (6.2831853 / 3600.0);
    float pulse = sin(seed + cycle * 6760.0);
    float s = life * (1.0 - 0.031 * pair - (0.045 + 0.033 * pulse) * rim);
    vec3 x, y;
    vec3 p = jetFrame(s, x, y);
    float wake = smoothstep(0.0, 0.15, s);
    float cells = s * uPressure.w * 3.14159265;
    float pinch = sin(cells);
    float shear = sin(s * 22.0 - cycle * 8004.0 + seed);
    float flare = min(uPressure.y, uJetLength * 0.24) * kick;
    float end = 1.0 - smoothstep(0.16, 1.13, life);
    float cone = mouth * (0.97 - 0.18 * s) + wake * (0.41 * uSpread + 0.31 * flare);
    cone *= 1.0 - 0.105 * pinch * pinch + wake * (0.024 + 0.029 * rim) * shear;
    float width = cone * end * (1.0 + 0.74 * rim);
    // The hot flecks fly along straight rays, at four compass points.
    // Use the same transported frame as the pilot's recorded track.
    float slot = mod(aRibbon, 4.0);
    float bank = slot * 0.78539816 * (1.0 + ejecta) + 0.36 * rim;
    float theta = bank + s * (0.13 + uPressure.z * 0.19) + 0.045 * ejecta * pulse;
    vec3 wing = x * cos(theta) + y * sin(theta);
    vec3 normal = y * cos(theta) - x * sin(theta);
    float bleed = 0.60 * mouth + s * (1.28 * uSpread + 1.28 * flare) * (1.0 + 0.12 * pulse);
    width = mix(width, 0.36 * mouth + s * (0.61 * uSpread + 0.29 * flare), ejecta);
    vec3 world = p + wing * (ejecta * bleed + width * aSide);
    #ifdef USE_INSTANCING
      if (uUseLag < 1.5) {
        world = (instanceMatrix * vec4(world - uNozzlePos, 1.0)).xyz;
        normal = mat3(instanceMatrix) * normal;
      }
    #endif
    vLife = life;
    vAxial = s;
    vSide = aSide;
    vec3 sight = uCamPos - world;
    float facing = dot(normal, sight) * inversesqrt(max(1e-8, dot(normal, normal) * dot(sight, sight)));
    vPressure = vec2(kick, pair);
    vTongue = 0.5 + 0.5 * shear;
    vRadiusRatio = pinch * pinch;
    vFault = vec3(s * (0.56 + 0.05 * pair) + seed * 0.17
      - (uTime / 3600.0) * (2698.0 + 152.0 * pair + 1510.0 * ejecta),
      0.5 + 0.468 * aSide + 0.016 * shear, facing);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

export const FISSURE_FRAG = /* glsl */`
  varying vec3 vFault;
  uniform sampler2D uFissures;
  void main() {
    vec3 field = texture2D(uFissures, vFault.xy).rgb;
    float kick = vPressure.x;
    float rim = step(1.5, vPressure.y);
    float outer = step(3.5, vPressure.y);
    float side = abs(vSide);
    float heat = 1.0 - vLife;
    float throat = 1.0 - smoothstep(0.0, 0.19, vAxial);
    float run = 1.0 - smoothstep(0.52 - 0.23 * outer, 1.0, vLife);
    float graze = 1.0 - smoothstep(0.07, 0.72, abs(vFault.z));
    float spark = field.b * (.20 + 1.16 * kick + .63 * uDash);
    float streak = field.g * (.57 + .34 * vTongue + .34 * graze);
    float edge = 1.0 - smoothstep(.50 + .20 * field.r - .35 * rim, 1.0, side);
    float sheet = .86 + .21 * field.r;
    // A faint blue envelope, clear through the hot centre. Avoid laying
    // a second translucent colour over the white of the exhaust.
    sheet = mix(sheet, (.13 + .31 * field.r + .34 * streak) * (.24 + side), rim);
    sheet = mix(sheet, 1.21 * spark + .040 * streak * kick, outer);
    float opacity = min(1.0, uOpacity * 8.7 * edge * sheet * run * (.66 + .34 * uDrive));
    if (opacity < 0.002) discard;

    float warm = smoothstep(.07, .67, uMidColor.r - uMidColor.b);
    vec3 mantle = mix(vec3(.001, .040, 1.0), vec3(1.0, .065, .006), warm);
    vec3 gas = mix(mantle, uEdgeColor, .18 * rim);
    gas = mix(gas, uMidColor, .075 + .27 * field.r);
    gas = mix(gas, uPressureColor, (.06 + .20 * rim) * kick * streak);
    // Searing white diamonds bounded by blue/amber compression fronts.
    float shock = 1.0 - vRadiusRatio;
    float width = .139 + .16 * shock + .28 * throat + .055 * field.r;
    float core = 1.0 - smoothstep(width * .39, width + .13, side);
    float flame = (.24 + .43 * heat + .34 * shock + 1.0 * throat) * core;
    vec3 ink = gas * (.73 + .38 * field.r + .55 * streak + .22 * shock);
    ink += uMidColor * (.045 + .48 * core + .46 * streak);
    ink += uCoreColor * ((1.0 - rim) * flame + spark * (.43 + 2.45 * outer));
    // Only a few detached tips ionise violet, never the column itself.
    float violet = outer * (1.0 - warm) * smoothstep(.74, .99, vTongue)
      * smoothstep(.41, .78, vLife) * smoothstep(.14, .34, field.b);
    ink = mix(ink, vec3(.29, .028, 1.0), violet);
    float energy = uRadiance * (.87 + .25 * heat - .16 * uDash) * uFlicker;
    gl_FragColor = vec4(ink * energy, opacity);
  }
`;
