/**
 * The player drive PLUME. Nozzle-local, about two hull lengths long, and internally animated.
 *
 * WHAT THIS IS NOT, AND WHY
 * ------------------------
 * Four earlier constructions were rejected here. The first two failed on their rendering primitive:
 *
 *   1. Camera-facing sheets — a translucent cone carrying a scrolling stripe texture, plus spark
 *      cards. A flat card has no interior, so strands that pass in front of each other cannot exist
 *      in it (ban B3).
 *   2. Isotropic volumetric raymarching — integrating a smooth density field per pixel can only
 *      produce soft shoulders, which reads as smoke (ban B12).
 *
 * The next two failed on their MODEL, which is the harder mistake and the reason this comment is
 * long:
 *
 *   3. "The plume is the contrail." One object was made to serve as both, so the plume had to be two
 *      seconds long, which is hundreds of world units at cruise. A jet that long is not a jet; it is
 *      a tail welded to the hull and dragged around. The plume and the contrail are separate things
 *      with separate lengths, separate lifetimes and separate causes, and they are separate modules
 *      now — the trail lives in `contrailTrail.js`.
 *   4. Deformation keyed to frozen emission state. Every swirl, wobble and curl was a function of a
 *      parcel's age, and a parcel's age-to-position mapping never changes, so the plume's shape was
 *      constant in the ship's frame. It was a still form being translated and stretched. It read as
 *      exactly that.
 *
 * WHAT THIS IS
 * ------------
 * A steady jet IS anchored to its engine — the shock structure of a real nozzle stands still relative
 * to the bell, and that part was never wrong. What has to move is the gas INSIDE it. So the geometry
 * is a fixed swept form in nozzle-local space, and every feature on it is a function of
 *
 *     flow = axialFraction * axialFreq - time * flowRate
 *
 * which is a travelling wave: structures appear at the lip, run aft, and burn out. A second slow time
 * axis is mixed in so the turbulence EVOLVES rather than only translating, because a field that just
 * scrolls reads as a conveyor belt.
 *
 * Each bright line in the target reference is the fold of a thin sheet seen edge-on: a sheet is
 * brilliant where the view catches its edge, because the optical path through it is long there, and
 * nearly invisible face-on. That grazing term is the whole visual signature and it only exists if the
 * sheet is real geometry with a real normal. Hence sheets, with curved cross-sections, and no cards.
 *
 * Placement is entirely in the vertex shader from a handful of uniforms, so per-frame CPU cost is a
 * pose update regardless of ribbon count.
 */
import * as THREE from 'three';

/** Streamer sheets in the jet. Each has its own flow rate, phase and breakup behaviour. */
export const RIBBON_COUNT = 12;
/**
 * Vertices across each sheet's width.
 *
 * Not a tessellation detail — the reason the effect reads as sheets at all. A two-vertex strip has ONE
 * normal across its whole width, so the grazing term is constant across it and it can only look like a
 * wire. With a curved cross-section the normal rotates from one edge to the other, so a bright crease
 * appears where the surface turns edge-on while the rest stays dim.
 */
export const RIBBON_ACROSS = 7;
/** Stations along the jet axis. */
export const STATION_COUNT = 56;

// Subset of the player mesh, denser at the lip where the shock cells are visible. Keep
// the edges, centre crease and both shoulders of every sheet, in their original order.
const SMALL_STATIONS = [0, 1, 2, 4, 6, 8, 10, 13, 16, 19, 22, 25, 28, 31, 35, 39, 44, 49, 55];
const SMALL_SIDES = [0, 2, 3, 4, 6];

/**
 * Designed jet length at full drive, in world units. Recipe scale: hull ~8 WU, bell radius ~1.35 WU,
 * so this is a little over two hull lengths — a jet, not a tail. The contrail is what carries length.
 */
export const JET_LENGTH_WU = 17;

const UP = new THREE.Vector3(0, 1, 0);

const NOISE_GLSL = /* glsl */`
  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    return fract(p * (p + p));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }

  // Smooth 2D value noise over (flow, evolution). Used to DISPLACE geometry and to gate which
  // structures are alight — never sampled as visible art, which is what ban B1 prohibits. The visible
  // art here is sheet geometry read through its grazing term.
  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // Two octaves. One octave gives a single eddy filling the jet; three costs more than it shows at
  // this on-screen size.
  float fbm2(vec2 x) {
    return vnoise2(x) * 0.65 + vnoise2(x * 2.17 + 11.3) * 0.35;
  }
`;

/**
 * Vertex stage. Places every sheet vertex in world space from the nozzle pose, and hands the fragment
 * stage the sheet normal the grazing term needs.
 */
const RIBBON_VERT = /* glsl */`
  precision highp float;

  attribute float aStation;
  attribute float aSide;
  attribute float aRibbon;

  uniform float uStationCount;
  uniform float uRibbonCount;
  uniform float uTime;

  // Nozzle pose. The jet is built in this frame, which is why it stands still relative to the bell.
  uniform vec3  uNozzlePos;
  uniform vec3  uAft;
  uniform vec3  uSideRef;

  uniform float uJetLength;     // world units, current — this is what grows out of the bell
  uniform float uEmbed;         // WU the jet root sits INSIDE the bell: exhaust is born in the throat
  uniform float uThroatRadius;
  #ifdef USE_INSTANCING
    uniform vec4 uSeatScale;
  #endif
  uniform float uSpread;        // radial billow over the jet's length
  uniform float uCoherence;     // fraction of the length that stays an unbroken column
  uniform float uFlowRate;      // travelling-wave speed: structures per second down the jet
  uniform float uAxialFreq;     // structures along the jet's length
  uniform float uRollAmp;       // vortex roll-up amplitude
  uniform float uSwirl;
  uniform float uWobble;
  uniform float uWidthNear;
  uniform float uWidthFar;
  uniform float uCurve;         // how hard each sheet is curled across its width
  uniform float uBoost;
  uniform float uDash;

  // Lagged centerline (exhaustLag.js). When uUseLag is 0 the jet is the straight nozzle-local
  // extrusion it always was; the plasma stream binds the world-space spine it integrates from the
  // bell's heading history, so a turn bends the jet instead of swinging it like a bolted tail.
  uniform highp vec4 uCenters[SF_SPINE_STATIONS];
  uniform float uUseLag;
  uniform float uCenterCount;

  // Standing shock-cell train, in world units (pitch, decay reach) with a boost gain. Zero
  // amplitude disables it entirely.
  uniform float uShockAmp;
  uniform float uShockFreq;      // rad per world unit aft
  uniform float uShockDecay;     // 1/decay reach, per world unit
  uniform float uShockBoostGain;
  // Petal clumping: pull the sheet fan toward a few coarse lobes. 0 restores the even fan.
  uniform float uClump;
  uniform vec4 uPressure;  // opening, radius, twist, cell count

  varying float vAxial;         // 0 at the lip, 1 at the designed tip — absolute, for temperature
  varying float vLife;          // 0 at the lip, 1 at THIS sheet's own end — for its run-out
  varying float vRadiusRatio;   // local column radius / throat radius; >= 1
  varying float vTongue;        // 0..1 which structures are currently alight
  varying float vSide;
  varying vec3  vWorldPos;
  varying vec2 vPressure;
  varying vec3  vNormal;

  ${NOISE_GLSL}

  // The moving spine fits in the WebGL2 vertex uniform budget. Read the
  // original Float32 positions directly and interpolate at the same stations.
  vec3 lagCenter(float station) {
    float s = clamp(station, 0.0, uCenterCount - 1.0);
    float i0 = floor(s);
    float i1 = min(i0 + 1.0, uCenterCount - 1.0);
    // Only the two addresses are packed. Subtracting a packed address from
    // a local station extrapolates the second jet a whole plume ahead.
    float along = s - i0;
    #ifdef USE_INSTANCING
      // A packed player spine is already in world space for each bell.
      if (uUseLag > 1.5) {
        float first = float(gl_InstanceID) * uCenterCount;
        i0 += first;
        i1 += first;
      }
    #endif
    vec3 a = uCenters[int(i0)].xyz;
    vec3 b = uCenters[int(i1)].xyz;
    return mix(a, b, along);
  }

  /**
   * How far down the jet one sheet gets before it is gone, as a fraction of the jet length.
   *
   * Real shear layers do not all break down at the same station: some strands punch a long way
   * downstream and others are shredded early. Giving every sheet the same reach is what gave the plume
   * a flat back edge — a plane where all the geometry stopped at once, like a chopped haircut. It also
   * wanders slowly in time, so the tail is never at a fixed distance from one frame to the next.
   *
   * Capped at 1.0 so no sheet can extend past the designed jet length.
   */
  float sheetReach(float ribbon) {
    float seed = hash11(ribbon * 2.71 + 0.37);
    float wander = 0.86 + 0.14 * vnoise2(vec2(uTime * 0.5, seed * 61.0));
    return (0.34 + seed * 0.66) * wander;
  }

  vec3 jetFrame(float s, out vec3 sideAxis, out vec3 upAxis) {
    // WHERE THE SPINE LIVES. Analytic (default): straight off the current bell axis — the shock
    // structure of a real nozzle stands still relative to the bell. Lagged (uUseLag): the spine is
    // the world-space centerline the stream integrated from the bell's heading history, so the far
    // jet still points where the gas in it was actually emitted, and the jet flows back onto the
    // bell through a turn instead of swinging rigidly with the hull.
    vec3 base;
    if (uUseLag > 0.5) {
      float stationF = s * (uCenterCount - 1.0);
      vec3 spine = lagCenter(stationF);
      vec3 spinePrev = lagCenter(max(stationF - 1.0, 0.0));
      vec3 spineNext = lagCenter(min(stationF + 1.0, uCenterCount - 1.0));
      vec3 tanLag = normalize(spineNext - spinePrev + vec3(1e-5, 1e-5, 1e-5));
      // The radial fan stands perpendicular to the LOCAL flow, so a bent jet's cross-sections
      // stay round instead of shearing against the chord.
      sideAxis = normalize(cross(tanLag, vec3(0.0, 1.0, 0.0)) + vec3(1e-5, 0.0, 0.0));
      upAxis = cross(sideAxis, tanLag);
      // Exhaust is born inside the throat: the root sits uEmbed back up the local flow.
      base = spine - tanLag * uEmbed;
    } else {
      base = uNozzlePos + uAft * (uJetLength * s - uEmbed);
      sideAxis = uSideRef;
      upAxis = cross(uSideRef, uAft);
    }
    return base;
  }

  // During a burn six of the twelve folded sheets become the outer layer
  // of the plume. This path uses one spine sample frame per vertex instead
  // of deforming three points and evaluating three octaves at each.
  void pressureSheet(float life) {
    float pair = floor(aRibbon * 0.5);
    float hand = mod(aRibbon, 2.0) * 2.0 - 1.0;
    float kick = uPressure.x;
    float s = life * (1.0 - 0.112 * pair);
    vec3 sideAxis, upAxis;
    vec3 center = jetFrame(s, sideAxis, upAxis);
    float mouth = uThroatRadius;
    #ifdef USE_INSTANCING
      mouth *= uSeatScale[gl_InstanceID];
    #endif
    // The near wave is pinned to the nozzle. The hot knots run down the
    // outside of the burn, breaking up as they cool. Pair two is the inner
    // compression train. Paired sides meet in a point at each pinch.
    float clock = uTime * (1.42 + 0.21 * pair);
    float phase = life * uPressure.w;
    float flow = cos(6.283185 * (phase - clock + pair * 0.21));
    float cells = abs(sin(3.141593 * phase));
    float edge = sin(3.141593 * (0.63 * life + 0.37 * sqrt(life)));
    float shear = pair > 1.5 ? 0.58 * cells : (1.0 - pair * 0.32) * (0.86 + 0.14 * flow);
    float opening = smoothstep(0.0, 0.095, life);
    float flare = min(uJetLength * 0.29, uPressure.y) * kick;
    float radius = mouth * (0.87 - 0.28 * life) + flare * edge * shear;
    float theta = uPressure.z * (s + flow * 0.053) + (pair - 0.5) * 0.45 * opening;
    float cs = cos(theta), sn = sin(theta);
    vec3 wing = (sideAxis * cs + upAxis * sn) * hand;
    vec3 normal = upAxis * cs - sideAxis * sn;
    // A glass-thin fin and a wider skirt of ionized gas share the same fold.
    float width = (0.17 + edge * (0.59 - 0.11 * pair)) * (0.89 + 0.19 * flow);
    vec3 world = center + wing * (radius + width * aSide)
      + normal * (width * (0.40 - aSide * aSide) + (pair - 0.8) * edge * flare * 0.22);
    #ifdef USE_INSTANCING
      if (uUseLag < 1.5) world = (instanceMatrix * vec4(world - uNozzlePos, 1.0)).xyz;
    #endif
    vAxial = s;
    vLife = life;
    vRadiusRatio = 1.0;
    vTongue = 0.5 + flow * 0.5;
    vSide = aSide;
    vNormal = normal;
    vWorldPos = world;
    vPressure = vec2(kick, pair);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }

  /**
   * Centreline of one streamer at a fraction of ITS OWN length. Called three times per vertex so the
   * sheet's own tangent — and therefore its normal, and therefore the grazing term — is exact rather
   * than approximated from the jet axis.
   */
  vec3 streamerPoint(float life, float ribbon, float reach, out float radiusRatio, out float tongue) {
    float seedA = hash11(ribbon * 7.13 + 1.7);
    float seedB = hash11(ribbon * 3.71 + 9.4);
    float seedC = hash11(ribbon * 11.9 + 4.3);

    // Absolute distance along the jet, so shape and heat stay keyed to real distance from the throat.
    // A short sheet is a short sheet; it does not become a squashed copy of a long one.
    float s = life * reach;

    // THE TRAVELLING WAVE. Structures are a function of axial position MINUS time, so they are born at
    // the lip and run aft. Per-streamer rate spread means neighbours shear past one another instead of
    // marching in step. The evo term is a second, slow, independent time axis so the turbulence
    // changes shape as it travels rather than scrolling rigidly like a conveyor belt.
    float flow = s * uAxialFreq - uTime * uFlowRate * (0.82 + seedA * 0.42);
    float evo = uTime * 0.65 + seedC * 47.0;

    // A luminous annulus pinches into a column just behind the lip. Keep the
    // first sheets nearly concentric so we can see into it from the chase view.
    // Fit the charged annulus and first pinch to the aperture. The gas
    // downstream expands freely into the shared wake profile.
    float lipR = uThroatRadius;
    #ifdef USE_INSTANCING
      lipR *= mix(uSeatScale[gl_InstanceID], 1.0, smoothstep(0.04, 0.42, s));
    #endif
    float coreR = lipR * 0.62 * (0.86 + seedB * 0.28);
    float breakup = smoothstep(uCoherence, min(uCoherence * 3.5 + 0.22, 1.0), s);
    float fan = mix(1.0, 0.30 + seedA * 1.7, breakup);
    float throat = 1.0 - smoothstep(0.0, 0.19, s);
    float compression = 0.83 + 0.17 * cos(s * 24.0 - 0.45);
    float radius = mix(coreR * compression + uSpread * pow(s, 0.7) * fan * 1.3,
      lipR, throat);

    // STANDING SHOCK-CELL TRAIN (recipe jet.shock). Over-expanded nozzles pinch into a short run
    // of diamonds hard by the lip and the train decays before the shear layer takes over — a
    // machined, engine-specific signature the generic compression term cannot give. Zero
    // amplitude leaves the column exactly as shipped.
    float sAbs = uJetLength * s;
    float shock = uShockAmp * (1.0 + uBoost * uShockBoostGain)
      * exp(-sAbs * uShockDecay) * cos(sAbs * uShockFreq - 0.45);
    radius *= 1.0 + shock;

    // Kelvin-Helmholtz roll-up: the shear layer curls into rings that grow as they convect. Amplitude
    // grows downstream, and because it rides the flow term the curls visibly travel.
    float roll = fbm2(vec2(flow, evo)) - 0.5;
    radius *= 1.0 + roll * uRollAmp * breakup;

    // Azimuth: a standing per-sheet swirl plus a travelling meander, so strands hook and fold.
    // PETAL CLUMPING (uClump): a real plume's shear layer breaks into a few coarse lobes, not an
    // even 12-way fan. Sheets keep their seeds but are pulled toward cluster centres, so the bright
    // folds bunch into petals with dark interior between the lobes instead of a uniform pinwheel.
    float even = (ribbon / max(uRibbonCount, 1.0)) * 6.2831853;
    float clumps = 3.0;
    float cluster = (floor(ribbon * clumps / max(uRibbonCount, 1.0)) + 0.5) / clumps * 6.2831853;
    float theta = even + (1.0 - throat) * ((cluster - even) * uClump + (seedB - 0.5) * 1.3)
      + uSwirl * s * breakup * (seedA > 0.5 ? 1.0 : -1.0)
      + (fbm2(vec2(flow * 0.6, evo * 0.8)) - 0.5) * uWobble * breakup;

    // Which structures are burning right now. Also travelling, so tongues of flame appear at the lip,
    // run down the jet and burn out — instead of every streamer glowing at a constant value forever,
    // which is what made this read as a still image.
    tongue = fbm2(vec2(flow * 1.35 + 23.0, evo * 1.4));

    // Boost drives the jet longer and tighter rather than fatter: a uniform width multiply is what
    // made boost read as a triangle inflating in place.
    radius *= 1.0 - uBoost * 0.14 + uDash * 0.35;

    radiusRatio = radius / max(lipR * 0.62, 1e-3);

    vec3 sideAxis, upAxis;
    vec3 base = jetFrame(s, sideAxis, upAxis);
    return base
      + sideAxis * (cos(theta) * radius)
      + upAxis * (sin(theta) * radius);
  }

  void main() {
    float ds = 1.0 / max(uStationCount - 1.0, 1.0);
    float life = aStation * ds;
    if (uPressure.x > 0.02 && aRibbon < 6.0) {
      pressureSheet(life);
      return;
    }
    vPressure = vec2(0.0);
    float reach = sheetReach(aRibbon);

    float rr, tongue, ra, rb, ta, tb;
    vec3 p = streamerPoint(life, aRibbon, reach, rr, tongue);
    vec3 pPrev = streamerPoint(max(life - ds, 0.0), aRibbon, reach, ra, ta);
    vec3 pNext = streamerPoint(min(life + ds, 1.0), aRibbon, reach, rb, tb);

    vec3 tangent = normalize(pNext - pPrev + vec3(1e-5));

    // The sheet's width axis, twisted along its length. The twist is what makes a single strand flash
    // bright where it turns edge-on and fade where it turns face-on, instead of holding one constant
    // brightness like a strip of tape (ban B7). Twist rides the flow so the flashes travel too.
    float seedT = hash11(aRibbon * 5.37 + 4.1);
    float s = life * reach;
    vec3 ref = normalize(cross(tangent, vec3(0.0, 1.0, 0.0)) + vec3(0.0, 1e-4, 0.0));
    vec3 ref2 = cross(ref, tangent);
    float twist = (s * uAxialFreq * 0.5 - uTime * uFlowRate * 0.5) * 1.7 + aRibbon * 2.399;
    vec3 wide = normalize(ref * cos(twist) + ref2 * sin(twist));

    // Sheets widen as the column billows, and the flow term keeps that width breathing.
    float halfWidth = mix(uWidthNear, uWidthFar, pow(s, 0.8)) * 0.5;
    halfWidth *= 0.75 + tongue * 0.5;
    // Sheets are not all the same size to begin with. Identical sheets read as a manufactured fan;
    // a spread of widths is most of what makes a plume look like it has depth in it.
    halfWidth *= 0.62 + hash11(aRibbon * 4.11 + 2.9) * 0.38;
    halfWidth *= 1.0 + uDash * 1.6;

    vec3 sheetN = normalize(cross(tangent, wide));

    // Curl the cross-section, varying along the length AND with the flow, so the bright crease travels
    // down the sheet instead of sitting as a static stripe.
    float curveAmt = uCurve * (0.45 + 1.1 * vnoise2(vec2(s * 6.0 - uTime * uFlowRate, seedT * 31.0)));

    float v = aSide;
    // Quadratic across the width, mean-centred so curling does not shift the sheet bodily.
    vec3 offset = wide * (halfWidth * v) + sheetN * (curveAmt * halfWidth * (v * v - 0.3333));
    // Analytic derivative of that offset gives the true across-width tangent.
    vec3 acrossTan = wide * halfWidth + sheetN * (curveAmt * halfWidth * 2.0 * v);

    vec3 world = p + offset;

    vAxial = s;
    vLife = life;
    vRadiusRatio = max(rr, 1.0);
    vTongue = tongue;
    vSide = aSide;
    vNormal = normalize(cross(tangent, acrossTan));
    #ifdef USE_INSTANCING
      // All bells share the hull's turn history. Apply each fitted bell's
      // position and relative aim about the mouth, including its pitch.
      if (uUseLag < 1.5) {
        world = (instanceMatrix * vec4(world - uNozzlePos, 1.0)).xyz;
        vNormal = mat3(instanceMatrix) * vNormal;
      }
    #endif
    vWorldPos = world;

    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

/**
 * Fragment stage.
 *
 * TRANSPARENCY AND BRIGHTNESS ARE DIFFERENT PHYSICAL QUANTITIES AND ARE KEPT APART HERE.
 *
 * Alpha is how much exhaust material is in front of the pixel. It falls only because the material
 * genuinely thins: the column dilutes as it billows out, and the sheet runs out at its rim. Nothing
 * else touches it. Fading a plume up and down with an alpha multiplier tied to the throttle is the
 * cheat that made this read as a decal switching on; real exhaust is opaque where the material is and
 * see-through where it has thinned, and that is all.
 *
 * Radiance is temperature. The gas leaves the throat white-hot and radiates its energy away as it
 * travels. Because the material blends additively, temperature falling to nothing is what makes a cold
 * jet invisible — the plume never needs to be faded out, it needs to be cold.
 */
const RIBBON_FRAG = /* glsl */`
  precision highp float;

  uniform vec3  uCoreColor;
  uniform vec3  uMidColor;
  uniform vec3  uEdgeColor;
  uniform float uRadiance;
  uniform float uOpacity;
  uniform vec3 uPressureColor;
  uniform float uGrazeGain;
  uniform float uGrazeFloor;
  uniform vec3  uCamPos;
  uniform float uDrive;
  uniform float uBoost;
  uniform float uDash;
  uniform float uFlicker;

  varying float vAxial;
  varying float vLife;
  varying float vRadiusRatio;
  varying float vTongue;
  varying float vSide;
  varying vec3  vWorldPos;
  varying vec2 vPressure;
  varying vec3  vNormal;

  void main() {
    if (vPressure.x > 0.0) {
      float pair = vPressure.y;
      float fin = 1.0 - abs(vSide);
      float spine = fin * fin;
      float heat = vTongue * vTongue;
      float gas = smoothstep(0.0, 0.055, vLife) * (1.0 - smoothstep(0.52, 1.0, vLife));
      float crest = smoothstep(0.38, 0.98, fin) * (0.38 + 0.62 * heat);
      vec3 ink = mix(uPressureColor, uMidColor, min(1.0, pair * 0.42 + 0.19 * spine));
      ink = mix(ink, uCoreColor, (0.065 + 0.18 * heat) * crest);
      float energy = (0.42 * fin + 2.25 * crest) * gas * vPressure.x;
      gl_FragColor = vec4(ink * uRadiance * 1.65, min(1.0, uOpacity * 3.75 * energy));
      return;
    }
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 N = normalize(vNormal);

    // Optical path through a thin sheet goes as 1/|N·V|: long when edge-on, short when face-on. A real
    // thickness term, so it scales alpha as well as brightness.
    float facing = abs(dot(N, V));
    float graze = min(uGrazeGain, 1.0 / max(facing, uGrazeFloor));

    // ---- how much material is here (alpha) --------------------------------------------------
    // Broad folded ribbons carry mass farther than hairline streamers. Keep the
    // expanding body readable, then let each sheet's own runout break its tail.
    float dilute = 1.0 / max(vRadiusRatio * sqrt(vRadiusRatio), 1.0);
    // The sheet runs out at its rim, so the rim is where you can see through it and the body is not.
    // Deliberately not a gaussian (ban B6) — flat across the body, hard fall at the very edge.
    float across = 1.0 - pow(abs(vSide), 4.0);
    // Mass flow rises with the throttle, so density does too. Held deliberately weak: a firing engine
    // is a firing engine, and the throttle is meant to show up as a longer, wider, hotter jet rather
    // than as the same jet at a different opacity.
    float mflow = 0.72 + uDrive * 0.28;

    // EVERY SHEET RUNS OUT OF MATERIAL BEFORE IT RUNS OUT OF GEOMETRY.
    //
    // This is the fix for the flat chopped-off back edge. Each sheet reaches a different distance, and
    // over the last part of its own length its material thins to literally zero, so it ends on nothing.
    // The plume's tail is then just where a lot of sheets independently happen to run out — a ragged,
    // dissolving front — rather than a plane where the mesh stops (ban B9).
    // Runout stays late on purpose: the last third of the jet still has mass, so the history trail
    // has a real column to be the ghost of instead of growing out of a pin at the bells.
    float runout = 1.0 - smoothstep(0.64, 1.0, vLife);
    // And the far end fragments: the tongue term takes over from the smooth body, so the tail breaks
    // into separate wisps that come and go instead of fading as one solid shape.
    float shred = mix(1.0, vTongue * 1.8, smoothstep(0.50, 0.98, vLife));

    float density = dilute * mflow * (0.55 + vTongue * 0.75) * runout * shred;

    float alpha = clamp(uOpacity * density * across * graze, 0.0, 1.0);
    if (alpha < 0.003) discard;

    // ---- how hot it is (radiance) ------------------------------------------------------------
    // Two spatial scales. The sear term is the short stretch at the lip that is too hot to have a
    // colour; keeping it short stops the tone mapper rendering the whole jet white. The burn term is
    // the luminous body. Both are keyed to axial position, and the jet's LENGTH is what the throttle
    // moves, so a light touch gives a genuinely short jet rather than a full-length faint one.
    float sear = exp(-vAxial * 9.0);
    float burn = exp(-vAxial * 1.35);
    // Keep white confined to the discharge ring and the first contraction.
    // Through the rest of the column the fitted drive colour shows between folds.
    float alight = 0.35 + vTongue * 1.15;
    float emit = (sear * 1.15 + burn * 1.3) * alight * uFlicker;

    // Temperature ramp. The steps are far apart on purpose: with this many thin additive sheets a
    // narrow ramp averages to pale grey, and the character being aimed at is the distance between a
    // white throat and a deep saturated blue fringe. Boost and dash push the heat-coloured core
    // further down the jet so effort reads immediately from top-down camera height (CX-086).
    vec3 col = mix(uEdgeColor, uMidColor, smoothstep(0.05, 0.55, burn * alight));
    col = mix(col, uCoreColor, smoothstep(0.46, 1.0, sear * (0.6 + uDrive * 0.55 + uBoost * 0.45)));
    col = mix(col, uCoreColor, clamp(uBoost * 0.13 * burn + uDash * 0.8, 0.0, 1.0));

    // HDR headroom on purpose: cores must exceed 1.0 for bloom to have anything to catch (ban B8).
    float fold = smoothstep(0.32, 0.78, facing);
    col *= mix(vec3(0.29, 0.24, 0.70), vec3(1.0), fold * 0.65 + sear * 0.35);
    float rad = uRadiance * (emit + graze * 0.22 + uBoost * 0.40 + uDash * 3.0);
    gl_FragColor = vec4(col * rad, alpha);
  }
`;

/** Builds the static sheet mesh. Only indices and per-vertex ids — all placement is in the shader. */
function buildRibbonGeometry(T, ribbons, stations, across = RIBBON_ACROSS, adaptive = false) {
  const verts = ribbons * stations * across;
  const station = new Float32Array(verts);
  const side = new Float32Array(verts);
  const ribbon = new Float32Array(verts);
  // position is required by three's attribute plumbing but is fully overwritten in the vertex shader;
  // the mesh disables frustum culling since its real bounds live on the GPU.
  const position = new Float32Array(verts * 3);

  let v = 0;
  for (let r = 0; r < ribbons; r++) {
    for (let s = 0; s < stations; s++) {
      for (let k = 0; k < across; k++) {
        station[v] = s;
        side[v] = across <= 1 ? 0 : (k / (across - 1)) * 2 - 1;
        ribbon[v] = r;
        v++;
      }
    }
  }

  const full = ribbons * (stations - 1) * (across - 1) * 6;
  const small = adaptive ? ribbons * (SMALL_STATIONS.length - 1) * (SMALL_SIDES.length - 1) * 6 : 0;
  // Two ranges in the same immutable element buffer. Even with both, the player's
  // 4,704 vertices fit in 16-bit indices and take less space than the old full range.
  const index = adaptive && verts < 65536 ? new Uint16Array(full + small) : new Uint32Array(full + small);
  let i = 0;
  function writeRange(rows, sides) {
    const rowCount = rows ? rows.length : stations;
    const sideCount = sides ? sides.length : across;
    for (let r = 0; r < ribbons; r++) {
      for (let s = 0; s < rowCount - 1; s++) {
        const rowA = (r * stations + (rows ? rows[s] : s)) * across;
        const rowB = (r * stations + (rows ? rows[s + 1] : s + 1)) * across;
        for (let k = 0; k < sideCount - 1; k++) {
          const left = sides ? sides[k] : k;
          const right = sides ? sides[k + 1] : k + 1;
          const a = rowA + left, b = rowA + right, c = rowB + left, d = rowB + right;
          index[i++] = a; index[i++] = b; index[i++] = c;
          index[i++] = b; index[i++] = d; index[i++] = c;
        }
      }
    }
  }
  writeRange(null, null);
  if (adaptive) writeRange(SMALL_STATIONS, SMALL_SIDES);

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(position, 3));
  geo.setAttribute('aStation', new T.BufferAttribute(station, 1));
  geo.setAttribute('aSide', new T.BufferAttribute(side, 1));
  geo.setAttribute('aRibbon', new T.BufferAttribute(ribbon, 1));
  geo.setIndex(new T.BufferAttribute(index, 1));
  if (adaptive) geo.setDrawRange(0, full);
  return geo;
}

// Use the submitting camera, including when switching views with the world clock held.
// The original station numbers still index the exact same shader wave and per-bell spine.
function bindPlayerPlumeDetail(T, mesh) {
  const viewport = new T.Vector4();
  const geometry = mesh.geometry;
  const full = geometry.drawRange.count;
  const small = geometry.index.count - full;
  const u = mesh.material.uniforms;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const view = camera?.matrixWorldInverse?.elements;
    let compact = false;
    // A shallow, down-the-nozzle chase view needs all the folds even when foreshortened.
    if (camera?.isPerspectiveCamera && Math.abs(view[6]) > 0.72
        && u.uBoost.value < 0.01 && u.uDash.value < 0.01 && renderer.getCurrentViewport) {
      const p = u.uNozzlePos.value;
      const depth = -(view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14]);
      renderer.getCurrentViewport(viewport);
      // About four pixels per longitudinal segment. Hysteresis covers normal zoom breathing.
      const extent = Math.max(u.uJetLength.value, 2 * u.uThroatRadius.value);
      const limit = geometry.drawRange.start === 0 ? 72 : 86;
      compact = viewport.w > 0 && extent * camera.projectionMatrix.elements[5] * viewport.w < 2 * depth * limit;
    }
    const start = compact ? full : 0;
    if (geometry.drawRange.start !== start) geometry.setDrawRange(start, compact ? small : full);
  };
}

export function createPlasmaRibbonMaterial(T, opts = {}) {
  const core = opts.coreColor || [1.0, 0.99, 0.97];
  // Red is held very low in the mid and edge tones on purpose. These are additive HDR values and
  // radiance pushes green and blue past 1.0, so the tone mapper compresses those channels while red
  // stays put — the surviving red is what decides how saturated the plume reads. Lift red anywhere
  // near green and the whole thing desaturates to pale grey on the way through ACES.
  const mid = opts.midColor || [0.09, 0.55, 1.0];
  const edge = opts.edgeColor || [0.12, 0.07, 0.70];
  const stations = opts.stations || STATION_COUNT;
  return new T.ShaderMaterial({
    defines: { SF_SPINE_STATIONS: stations },
    uniforms: {
      uStationCount: { value: STATION_COUNT },
      uRibbonCount: { value: RIBBON_COUNT },
      uTime: { value: 0 },
      uNozzlePos: { value: new T.Vector3() },
      uAft: { value: new T.Vector3(-1, 0, 0) },
      uSideRef: { value: new T.Vector3(0, 0, 1) },
      // Scale reference (recipe): hull ~8 WU long, bell radius ~1.35 WU, designed jet ~17 WU opening
      // to roughly a third of its length across. These are that geometry, not free parameters.
      uJetLength: { value: JET_LENGTH_WU },
      uEmbed: { value: opts.embedWU ?? 1.05 },
      uThroatRadius: { value: 1.32 },
      uSeatScale: { value: new T.Vector4(1, 1, 1, 1) },
      uSpread: { value: 1.75 },
      uCoherence: { value: 0.42 },
      // Structures per jet length, and how many of them pass a fixed point each second. Together these
      // set the visible flow speed. Too slow reads as a still image; too fast reads as strobing.
      uAxialFreq: { value: 3.2 },
      uFlowRate: { value: 2.6 },
      uRollAmp: { value: 0.55 },
      uSwirl: { value: 1.9 },
      uWobble: { value: 2.2 },
      // Sheets have to be wide enough that neighbours OVERLAP, everywhere. Narrow sheets do not read
      // as separate strands, they read as wires: each one becomes a bright line with a gap either side
      // and the plume turns into pen-and-ink. Overlapping sheets build a continuous volume, and what
      // the eye then picks out is the creases where individual sheets turn edge-on.
      uWidthNear: { value: 0.95 * (opts.filamentScale ?? 1) },
      uWidthFar: { value: 3.3 * (opts.filamentScale ?? 1) },
      uCurve: { value: 1.55 },
      uDrive: { value: 0 },
      uBoost: { value: 0 },
      uPressure: { value: new T.Vector4(0, 0, 0, 0) },
      uPressureColor: { value: new T.Color() },
      uDash: { value: 0 },
      uFlicker: { value: 1 },
      uCoreColor: { value: new T.Color(core[0], core[1], core[2]) },
      uMidColor: { value: new T.Color(mid[0], mid[1], mid[2]) },
      uEdgeColor: { value: new T.Color(edge[0], edge[1], edge[2]) },
      // Twelve broad folds share the column. Normal blending preserves a cool dark
      // back face while the hot creases remain HDR; fewer overlaps also cut fill cost.
      uRadiance: { value: 1.5 },
      uOpacity: { value: 0.115 },
      uGrazeGain: { value: 5.0 },
      uGrazeFloor: { value: 0.22 },
      uCamPos: { value: new T.Vector3() },
      // Lagged centerline. Default OFF: every consumer that does not bind a spine (retro jets,
      // lab pages, unit tests) renders the straight analytic jet.
      uCenters: { value: new Float32Array(stations * 4) },
      uUseLag: { value: 0 },
      uCenterCount: { value: 2 },
      // Shock-cell train and petal clumping. Zero by default: the player stream opts in from its
      // recipe, nothing else changes look.
      uShockAmp: { value: 0 },
      uShockFreq: { value: 4.2 },
      uShockDecay: { value: 0.2 },
      uShockBoostGain: { value: 0 },
      uClump: { value: 0 },
    },
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.NormalBlending,
    side: T.DoubleSide,
    // Each sheet is one thin surface and uses |N·V| on both sides. Preserve
    // authored sheet order instead of regrouping by face and sweeping twice.
    forceSinglePass: true,
    toneMapped: false,
  });
}

/**
 * One drive plume. Owns its sheet mesh; holds no history, because history is the contrail's job.
 */
export class PlasmaRibbonPlume {
  constructor(T = THREE, opts = {}) {
    this.THREE = T;
    this.ribbons = opts.ribbons || RIBBON_COUNT;
    this.stations = opts.stations || STATION_COUNT;
    this.across = opts.across || RIBBON_ACROSS;

    const adaptive = opts.maxNozzles > 1 && this.stations === STATION_COUNT && this.across === RIBBON_ACROSS;
    this.geometry = buildRibbonGeometry(T, this.ribbons, this.stations, this.across, adaptive);
    this.material = createPlasmaRibbonMaterial(T, opts);
    this.material.uniforms.uStationCount.value = this.stations;
    this.material.uniforms.uRibbonCount.value = this.ribbons;
    this.jetLength = opts.jetLength != null ? opts.jetLength : JET_LENGTH_WU;

    if (opts.maxNozzles > 1) {
      this.mesh = new T.InstancedMesh(this.geometry, this.material, opts.maxNozzles);
      this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.mesh.count = 0;
      this._bellAim = new T.Vector3();
      this._bellTurn = new T.Quaternion();
      this._bellPose = new T.Matrix4();
      if (adaptive) bindPlayerPlumeDetail(T, this.mesh);
    } else {
      this.mesh = new T.Mesh(this.geometry, this.material);
    }
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;

    this._aft = new T.Vector3(-1, 0, 0);
    this._sideRef = new T.Vector3(0, 0, 1);
    this._time = 0;
  }

  attach(parent) {
    if (parent && this.mesh.parent !== parent) parent.add(this.mesh);
  }

  reset() {
    this._time = 0;
    this.mesh.visible = false;
    if (this.mesh.isInstancedMesh) this.mesh.count = 0;
  }

  /**
   * @param {number} dt seconds
   * @param {{x:number,y:number,z:number,aftX:number,aftZ:number}} nozzle world pose; aft is the
   *   direction exhaust leaves along
   * @param {object} env drive envelope: { spool, drive, boost, dash, jetLength, ... }
   */
  update(dt, nozzle, env, bells = null, count = 1) {
    const d = Math.max(0, dt || 0);
    this._time += d;

    const drive = Math.max(0, Math.min(1.4, (env && env.drive != null ? env.drive : env && env.spool) || 0));
    // A caller that models the gas itself (the player plume slug) says whether any of it is still
    // visible; otherwise the old drive gate applies. Either way the hide happens only when the
    // jet has already run out of length and radiance, never while it is still a body.
    const live = env && env.live != null ? !!env.live : drive > 0.002;
    if (!nozzle || !live) {
      this.mesh.visible = false;
      if (this.mesh.isInstancedMesh) this.mesh.count = 0;
      return;
    }

    const u = this.material.uniforms;
    u.uNozzlePos.value.set(nozzle.x, nozzle.y, nozzle.z);
    this._aft.set(nozzle.aftX || 0, nozzle.aftY || 0, nozzle.aftZ || 0);
    if (this._aft.lengthSq() < 1e-8) this._aft.set(-1, 0, 0);
    this._aft.normalize();
    // Stable perpendicular. The jet lies in the XZ plane, so world up is never parallel to aft.
    this._sideRef.crossVectors(this._aft, UP);
    if (this._sideRef.lengthSq() < 1e-8) this._sideRef.set(0, 0, 1);
    else this._sideRef.normalize();
    u.uAft.value.copy(this._aft);
    u.uSideRef.value.copy(this._sideRef);
    if (this.mesh.isInstancedMesh) {
      this.mesh.count = count;
      for (let i = 0; i < count; i++) {
        const bell = bells ? bells[i] : nozzle;
        u.uSeatScale.value.setComponent(i, bell.seatScale || 1);
        this._bellAim.set(bell.aftX, bell.aftY, bell.aftZ);
        this._bellTurn.setFromUnitVectors(this._aft, this._bellAim);
        this._bellPose.makeRotationFromQuaternion(this._bellTurn).setPosition(bell.x, bell.y, bell.z);
        this.mesh.setMatrixAt(i, this._bellPose);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    u.uTime.value = this._time % 3600;
    u.uDrive.value = drive;
    u.uBoost.value = env.boost || 0;
    u.uDash.value = env.dash || 0;

    // Optional lagged spine + authored shock/clump structure. Absent env fields leave the
    // shipped analytic straight jet untouched.
    if (env.centerData && env.centerCount >= 2) {
      u.uCenters.value = env.centerData;
      u.uCenterCount.value = env.centerCount;
      u.uUseLag.value = env.perBellSpine ? 2 : 1;
    } else {
      u.uUseLag.value = 0;
    }
    if (env.shock) {
      u.uShockAmp.value = env.shock.amplitude || 0;
      u.uShockFreq.value = env.shock.freqPerWU || u.uShockFreq.value;
      u.uShockDecay.value = env.shock.decayPerWU || u.uShockDecay.value;
      u.uShockBoostGain.value = env.shock.boostGain || 0;
    }
    if (env.clump != null) u.uClump.value = env.clump;

    // Length is the throttle's primary consequence: this is the jet growing out of the bell.
    u.uJetLength.value = env.jetLength != null ? env.jetLength : this.jetLength * drive;

    // Combustion roughness. Two incommensurate frequencies so it never reads as a periodic pulse.
    u.uFlicker.value = 1
      + 0.055 * Math.sin(this._time * 37.1)
      + 0.035 * Math.sin(this._time * 61.7 + 1.3);

    if (env.throatRadius != null) u.uThroatRadius.value = env.throatRadius;
    if (env.spread != null) u.uSpread.value = env.spread;
    if (env.radiance != null) u.uRadiance.value = env.radiance;
    if (env.opacity != null) u.uOpacity.value = env.opacity;
    this.mesh.visible = true;
  }

  setCamera(camera) {
    if (!camera) return;
    this.material.uniforms.uCamPos.value.copy(camera.position);
  }

  inspect() {
    const nozzle = this.material.uniforms.uNozzlePos.value;
    return {
      construction: 'swept-ribbon-sheets',
      element: 'plume',
      ribbons: this.ribbons,
      stations: this.stations,
      // Nozzle-local and short by construction. A plume that carries flight history is the mistake
      // this split exists to prevent, so there is deliberately no history here to report.
      jetLength: this.material.uniforms.uJetLength.value,
      nozzleX: nozzle.x,
      nozzleY: nozzle.y,
      nozzleZ: nozzle.z,
      animated: 'travelling-wave',
      lagged: this.material.uniforms.uUseLag.value > 0.5,
      grazing: true,
      visible: !!this.mesh.visible,
    };
  }

  contextLossResources() {
    return [this.mesh, this.mesh.instanceMatrix, this.geometry, this.material].filter(Boolean);
  }

  dispose() {
    if (this.mesh.isInstancedMesh) this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}

export const __testables = { buildRibbonGeometry, UP, NOISE_GLSL };
