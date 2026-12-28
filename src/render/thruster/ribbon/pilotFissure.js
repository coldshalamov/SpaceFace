// A single flowing cut through the pilot's discharge. The field stores
// nested translucent strata, hot veins, and the slivers leaving the vents.
// Pairs share the actual path of their bell. Only the plasma travels.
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

// Instead of evaluating a three-point noise gradient on every vertex,
// roll the two wings of each sheet about the normal of the same station.
// Two pinched pairs light the throat. Two more turn over like breaking
// waves. The last two throw short slivers of hot gas beyond that lip.
export const FISSURE_VERT = /* glsl */`
  uniform vec3 uCamPos;
  varying vec3 vFault;
  void main() {
    float life = aStation / (uStationCount - 1.0);
    float pair = floor(aRibbon * 0.5);
    float hand = mod(aRibbon, 2.0) * 2.0 - 1.0;
    float kick = uPressure.x;
    float seed = aRibbon * 2.39996;
    float rim = step(1.5, pair);
    float ejecta = step(3.5, pair);
    // Whole revolutions through the stream clock's one-hour wrap.
    float cycle = uTime * (6.2831853 / 3600.0);
    float breath = sin(seed + cycle * 1089.0);
    float s = life * (1.0 - pair * 0.053 - (0.040 + 0.032 * breath) * rim);
    vec3 x, y;
    vec3 p = jetFrame(s, x, y);
    float mouth = uThroatRadius;
    #ifdef USE_INSTANCING
      mouth *= seatScale();
      seed += float(gl_InstanceID) * 2.67;
    #endif
    float cells = max(uPressure.w, 2.0);
    float wave = s * cells * 3.14159;
    float wake = smoothstep(0.0, 0.14, s);
    float bell = 1.0 - smoothstep(0.0, 0.18, s);
    float open = sin(3.14159 * (s + 0.19 * s * (1.0 - s)));
    float flow = s * (11.5 + pair * 1.65) - cycle * (3552.0 + pair * 246.0) + seed;
    float roll = sin(flow + 0.47 * cos(wave + seed));
    float curl = cos(0.5 * flow + seed * 0.62);
    float snap = sin(wave + 0.25 * roll);
    float shock = 1.0 - 0.33 * snap * snap;
    float flare = min(uPressure.y, uJetLength * 0.24) * kick;
    float bank = (pair < 2.0 ? pair * 1.37 + 0.18 : (pair - 2.0) * 1.14 - 0.45);
    float theta = bank + s * (0.70 + uPressure.z * 0.86)
      + wake * (0.14 * roll + 0.24 * curl + 0.13 * hand);
    vec3 wing = (x * cos(theta) + y * sin(theta)) * hand;
    vec3 wall = (y * cos(theta) - x * sin(theta)) * hand;
    float throat = mouth * (0.90 - 0.27 * pair * (1.0 - rim));
    float radius = mix(mouth * 0.33, mouth * 0.67, rim);
    radius += open * (uSpread * (0.21 + 0.41 * rim + 0.5 * ejecta)
      + flare * (0.18 + rim * 0.54 + ejecta * 0.48));
    radius *= shock + 0.10 * roll + 0.16 * curl;
    radius = mix(radius, throat, bell);
    float width = mix(0.24 * mouth, (0.52 + 0.17 * rim) * mouth, wake);
    width += open * (uSpread * 0.22 + flare * 0.21);
    width *= (1.0 + 0.27 * curl) * (1.0 - 0.52 * life * life);
    float fold = 0.66 + 0.39 * roll;
    float tilt = 0.15 * curl + 0.34 * roll;
    float v = aSide;
    vec3 world = p + wing * (radius + width * v)
      + wall * (width * ((v * v - 0.30) * fold + v * tilt) + wake * mouth * 0.37 * curl);
    vec3 normal = wall - wing * (2.0 * v * fold + tilt);
    #ifdef USE_INSTANCING
      if (uUseLag < 1.5) {
        world = (instanceMatrix * vec4(world - uNozzlePos, 1.0)).xyz;
        normal = mat3(instanceMatrix) * normal;
      }
    #endif
    vLife = life;
    vAxial = s;
    vSide = v;
    // The sheets already resolve the curved surface. Interpolate
    // signed incidence, preserving a glancing highlight on either face.
    vec3 sight = uCamPos - world;
    float facing = dot(normal, sight) * inversesqrt(max(1e-8, dot(normal, normal) * dot(sight, sight)));
    vPressure = vec2(kick, pair);
    vTongue = 0.5 + 0.5 * roll;
    vRadiusRatio = snap * snap;
    // Drift is continuous across ignition. Fire the outer shards faster.
    vFault = vec3(s * (0.91 + 0.08 * pair) + seed * 0.17
      - (uTime / 3600.0) * (2016.0 + 184.0 * pair + 1620.0 * ejecta),
      0.5 + hand * (0.46 * v + 0.065 * curl) + 0.037 * roll, facing);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

export const FISSURE_FRAG = /* glsl */`
  varying vec3 vFault;
  uniform sampler2D uFissures;
  void main() {
    vec3 map = texture2D(uFissures, vFault.xy).rgb;
    float kick = vPressure.x;
    float pair = vPressure.y;
    float rim = step(1.5, pair);
    float outer = step(3.5, pair);
    float face = abs(vFault.z);
    float bevel = 1.0 - smoothstep(0.08, 0.81, face);
    float run = 1.0 - smoothstep(0.54 - 0.21 * outer, 1.0, vLife);
    float border = 1.0 - smoothstep(0.61, 1.0, abs(vSide));
    float open = smoothstep(0.0, 0.105, vAxial);
    float heat = (1.0 - vLife) * (1.0 - vLife);
    float impact = (1.0 - vRadiusRatio) * (0.32 + 0.68 * vTongue);
    float ice = map.r;
    float edge = map.g * (0.66 + 0.63 * bevel);
    float fire = map.b * (0.23 + kick * 1.45 + uDash * 0.65);
    float chip = outer * (0.14 + 0.86 * open);
    float depth = (.39 + .49 * ice + .18 * bevel) * (1.0 - 0.26 * rim);
    depth = mix(depth, fire * 1.8 + edge * 0.19 * kick, chip);
    float opacity = clamp(uOpacity * 8.7 * depth * border * run * (0.57 + 0.43 * uDrive), 0.0, 1.0);
    if (opacity < 0.002) discard;

    // The pressure colour belongs to the installed engine. Cobalt plasmas
    // diffract into ultraviolet shadows, hot combustion drifts towards copper.
    vec3 spectrum = mix(vec3(.34, .009, 1.0), vec3(1.0, .063, .018),
      smoothstep(.08, .75, uMidColor.r - uMidColor.b));
    vec3 shadow = mix(uEdgeColor, spectrum, .84);
    vec3 glass = mix(shadow * .45, uMidColor, ice * ice * .97);
    float dye = min(1.0, (0.17 + .76 * rim) * (.55 + .45 * vTongue) * (.4 + .6 * kick));
    vec3 crest = mix(uMidColor, uPressureColor, dye);
    vec3 ink = glass * (.24 + ice * .57 + .12 * bevel + .23 * impact);
    ink += crest * (edge * 1.36 + .16 * ice * bevel + .045 * impact * kick);
    float throat = (1.0 - open) * heat;
    float pin = max(0.0, edge - .44) * (.65 + .55 * kick);
    float flare = fire * (.36 + 1.3 * outer) + pin * pin * (.7 + uDash);
    ink += uCoreColor * (throat * (.45 + .78 * ice) + flare * 1.64);
    float energy = uRadiance * (.66 + .23 * heat - .19 * uDash) * uFlicker;
    gl_FragColor = vec4(ink * energy, opacity);
  }
`;
