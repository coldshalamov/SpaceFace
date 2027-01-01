// The Helios freight line: the working yard that runs below the flight plane from the open lane, under
// a new pilot's first seat, up to the station. The gate trusses and the moving iron use two draws
// and share one sun projection. The high viaduct adds one batch when looking up the lane.
// Render only: no collision, no pick targets, no world records.
import * as THREE from 'three';

import { globalToFrame } from '../core/coordinates.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { createRowPublisher } from './dynamicBufferRanges.js';
import { markWideReceiver } from './opaqueStateSort.js';
import { freezeStaticTransformRoot } from './staticChildMatrices.js';

import { railSun, yardSolarPars } from './harbourSun.js';
import { PLATE, CONTAINER, WINDOWS, RACK, LATTICE, POOL, HAZARD, WINDING, cutRailHeads } from './harbourTerminals.js';

// Paint. Kept low in value: hulls and tows above must stay the brightest solids on screen.
const GRAPHITE = 0x2b2f36, DECK = 0x3a3d42, STEEL = 0x55606b, OCHRE = 0x8a6432, OXIDE = 0x7c3524, BONE = 0x8d8472;
const CARGO = Object.freeze([0x5c3226, 0x6a5030, 0x2b4a4a, 0x6b6558, 0x2e3c50, 0x4a2e20, 0x5c3226, 0x3c454d]);
const SODIUM = 0xffa63a, WARM = 0xffc27a, CYAN = 0x72f4dc, RED = 0xff4632;

/** Yard frame: `s` runs along the line toward the station, `t` across it, both from the anchor. */
const YARD = Object.freeze({
  x: 120, z: -140, // from the station: just below the opening seat on screen, so the ship starts over open sky
  slope: 0.29,     // the line climbs the screen toward the station
  deck: -245,
  reach: 620,      // half length, ending in a dock hall at either end
});
const BLOCK = 26;
const WHEEL = Object.freeze({ s: 108, radius: 50, teeth: 40, tickS: 1.6 });
const PINION = Object.freeze({ radius: 17, teeth: 14 });
/** The two running lines, by `t`. Trains keep to their own line and never turn round. */
const LINES = Object.freeze([
  Object.freeze({ t: -17, speed: 11, cars: 8, phases: Object.freeze([0.1, 0.43, 0.77]) }),
  Object.freeze({ t: 1, speed: -8, cars: 6, phases: Object.freeze([0.02, 0.34, 0.69]) }),
]);
/** Barges work between the yard's berths and the station above them. */
const BARGES = Object.freeze([
  Object.freeze({ s0: 560, s1: -560, t: 74, y: -128, speed: 9, phase: 0.62, cargo: OCHRE }),
  Object.freeze({ s0: 560, s1: -560, t: 88, y: -140, speed: 9, phase: 0.24, cargo: OXIDE }),
  Object.freeze({ s0: -560, s1: 560, t: -78, y: -112, speed: 12, phase: 0.27, cargo: 0x2d5c5b }),
  Object.freeze({ s0: -560, s1: 560, t: -92, y: -134, speed: 12, phase: 0.9, cargo: BONE }),
]);
const CRANES = Object.freeze([
  Object.freeze({ s: -65, period: 46, phase: 0 }),
  Object.freeze({ s: -299, period: 58, phase: .21 }),
  Object.freeze({ s: 273, period: 52, phase: .56 }),
]);
const TRANSFER = [-63.6, -34];
const GUIDE = 8;

const HARBOURS = Object.freeze({ sector_helios_prime: 'station_helios' });
const TAU = Math.PI * 2;

function harbourCentre(sectorId) {
  const station = SECTOR_ANCHORS[sectorId]?.stations?.find((s) => s.id === HARBOURS[sectorId]);
  return station ? sectorLocalToGlobalForSector(station.pos, sectorId) : null;
}

// The mast layout is regular along the yard's own rail, including beneath
// travelling cars. Undo the yard turn once per vertex, before the sector
// transform, so a floating-origin change cannot move the pools.
const mastStep = 2 * BLOCK;
const mastRow = -28.5;
const frameYaw = Math.PI + YARD.slope;
const VERTEX_HEAD = /* glsl */`
attribute vec2 yard;
uniform vec2 sfYardApproach;
uniform vec2 sfYardPilot;
varying vec2 vYard;
varying vec2 vRail;
varying vec4 vYardPlate;
varying vec2 vYardSide;
varying float vYardDepth;
`;
const VERTEX_BODY = /* glsl */`#include <begin_vertex>
  vYard = yard;
  // A unit box has separate corners for every face. Orient the paint here
  // so a whole deck interpolates one continuous long run and one cross run.
  vec3 span = vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
  vec3 corner = position * span;
  vYardPlate = abs( normal.y ) > .5
    ? (span.x >= span.z ? vec4(corner.xz, span.xz) : vec4(corner.zx, span.zx))
    : (abs( normal.x ) > .5 ? vec4(corner.zy, span.zy) : vec4(corner.xy, span.xy));
  vYardSide = vec2( normal.y, corner.y + .5 * span.y );
  vec4 yardPoint = instanceMatrix * vec4(position, 1.0);
  vec2 toYard = yardPoint.xz - vec2(${YARD.x.toFixed(1)}, ${YARD.z.toFixed(1)});
  vec2 turn = vec2(${Math.cos(frameYaw).toFixed(7)}, ${Math.sin(frameYaw).toFixed(7)});
  vRail = vec2(dot(toYard, turn * vec2(1.0,-1.0)), dot(toYard,turn.yx));
  if (yard.x == ${WINDING}.0) {
    float approach = vRail.x<0. ? sfYardApproach.x : sfYardApproach.y;
    // The whole coil brightens with the load. The high teeth take up last.
    float high = clamp((yardPoint.y+${(-YARD.deck).toFixed(1)})*.013,.0,1.);
    vYard.y *= .52 + 1.33 * smoothstep(.09 + .3*high,.96,approach);
  } else if (yard.x == ${GUIDE}.0) {
    // Track the arriving ship across the causeway, independently of
    // chase-camera lag. The next two bays light before the pilot crosses.
    float bay = vRail.x - sfYardPilot.x;
    float awake = (1.-smoothstep(22.,104.,abs(bay))) * sfYardPilot.y;
    vYard.y *= 1. + 3.6*awake;
    vYard.x = 8. + .42*awake;
  }
  vYardDepth = -(modelMatrix * yardPoint).y;`;
const FRAGMENT_HEAD = yardSolarPars + /* glsl */`
uniform vec4 sfYardLift[3];
uniform vec3 sfTrainLamps[2];
varying vec2 vYard;
varying vec2 vRail;
varying vec4 vYardPlate;
varying vec2 vYardSide;
varying float vYardDepth;
// Integrate one equal-width stripe pair over the pixel. A distant rack
// settles to the mean paint coverage even when its phase is moving.
float yardStripe( float phase ) {
  float width = clamp( fwidth( phase ), .0001, 1. );
  vec2 p = fract( phase ) + vec2(-.5, .5) * width;
  vec2 area = .5 * floor( p ) + max( fract( p ) - .5, 0. );
  return (area.y - area.x) / width;
}
float yardHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.7, 289.1 ) ) ) * 4373.5 ); }
// A line of half width w every period, faded out before it can shimmer.
float yardLine( float x, float period, float w ) {
  float d = abs( fract( x / period + 0.5 ) - 0.5 ) * period, f = fwidth( x );
  return ( 1.0 - smoothstep( w, w + f, d ) ) * ( 1.0 - smoothstep( 0.18, 0.5, f / period ) );
}
`;
const FRAGMENT_PAINT = /* glsl */`#include <color_fragment>
  bool yardTop = abs( vYardSide.x ) > 0.5;
  vec2 yardP = vYardPlate.xy, yardS = vYardPlate.zw;
  vec2 yardEdge = yardS * 0.5 - abs( yardP );
  float yardRim = min( yardEdge.x, yardEdge.y );
  float yardKind = floor( vYard.x + 0.5 );
  float yardGlow = vYard.y;
  vec3 yardLight = vec3( 0.0 );
  if ( yardKind == 0.0 || yardKind == 5.0 ) {
    float seam = max( yardLine( yardP.x, 9.0, 0.1 ), yardLine( yardP.y + 2.0, 7.0, 0.1 ) );
    float panel = yardHash( floor( ( yardP + vec2( 4.5, 5.5 ) ) / vec2( 9.0, 7.0 ) ) + floor( yardS ) );
    diffuseColor.rgb *= ( 0.67 + 0.48 * panel ) * ( 1.0 - 0.68 * seam );
    if ( yardKind == 5.0 && yardTop ) {
      float r = length( yardP / yardS );
      yardLight = vec3( 1.0, 0.52, 0.16 ) * exp( -18.0 * r * r ) * ( 1.0 - 0.6 * seam );
    }
  } else if ( yardKind == 1.0 ) {
    float rib = 0.5 + 0.5 * cos( yardP.x * 5.2 );
    rib = mix( rib, 0.6, smoothstep( 0.35, 1.0, fwidth( yardP.x ) * 1.6 ) );
    // Strap each pair of doors. Keep a darker reveal around their rim
    // even where the corrugations are too small to resolve.
    float tie = yardLine( yardEdge.x - 1.3, 11.5, 0.32 );
    float band = yardLine( yardP.x + .27*yardS.x, 28., .64 );
    vec3 shipping = mix(vec3(.16,.102,.028),vec3(.24,.213,.156),step(.05,diffuseColor.r));
    float stencil = band * (1.-smoothstep(.12,.55, tie));
    diffuseColor.rgb = mix(diffuseColor.rgb,shipping,stencil*.72);
    diffuseColor.rgb *= yardRim < .42 ? 1.25 : (.46+.68*rib) * (1.-.66*tie);
    // Inset door latch and four small unpainted sockets picked out by the sun.
    float latch = 1.-smoothstep(.35,1.1,max(yardEdge.x,yardEdge.y));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.156,.151,.14),latch);
  } else if ( yardKind == 2.0 ) {
    vec2 cell = vec2( 2.2, 2.6 );
    vec2 id = floor( yardP / cell ), at = abs( fract( yardP / cell ) - 0.5 );
    // Panes smaller than a few pixels melt into an even glow instead of sparkling.
    float melt = smoothstep( 0.12, 0.34, max( fwidth( yardP.x ), fwidth( yardP.y ) ) / cell.x );
    float pane = mix( step( at.x, 0.33 ) * step( at.y, 0.27 ), 0.36, melt ) * step( 0.5, yardRim );
    float on = mix( step( 0.52, yardHash( id + floor( yardS * 3.0 ) ) ), 0.3, melt );
    diffuseColor.rgb *= 1.0 - 0.55 * pane;
    vec3 windowColor = mix(vec3(1.,.55,.21),vec3(.52,.81,1.),step(.86,yardHash(floor(id/vec2(4.,2.)))));
    yardLight = windowColor * pane * on * 1.35;
  } else if ( yardKind == 3.0 ) {
    diffuseColor.rgb *= 0.28 + 0.95 * yardStripe( yardP.x / 1.9 );
  } else if ( yardKind == 4.0 ) {
    float bay = max( min( yardS.y, 9.0 ), 3.0 );
    vec2 q = vec2( abs( fract( yardP.x / bay ) - 0.5 ) * 2.0, yardP.y / yardS.y + 0.5 );
    float brace = 1.0 - smoothstep( 0.12, 0.2, abs( q.x - q.y ) );
    diffuseColor.rgb *= max( brace, 1.0 - step( 0.7, yardRim ) ) * 0.94 + 0.06;
  } else if ( yardKind == 6.0 ) {
    float bar = yardStripe( ( yardP.x + yardP.y ) / 3.2 );
    diffuseColor.rgb *= mix( 0.16, 1.2, bar );
  } else if (yardKind == ${GUIDE}.0) {
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.67,.925,1.),(vYard.x-8.)/.42);
  }
  // Worn edges catch the star; the foot of anything standing sits in its own shade.
  diffuseColor.rgb *= 1.0 + 0.75 * ( 1.0 - smoothstep( 0.1, 0.34, yardRim ) ) * step( 1.2, min( yardS.x, yardS.y ) );
  if ( ! yardTop ) diffuseColor.rgb *= 0.55 + 0.45 * smoothstep( 0.0, 4.0, vYardSide.y );
  totalEmissiveRadiance += yardLight + diffuseColor.rgb * yardGlow;`;
// The gantries cast cool worklight across individual rails, with a break
// for the counting wheel. No additional Three lights or shadow draw.
const FRAGMENT_HAZE = /* glsl */`
  float yardHeight = ${(-YARD.deck).toFixed(1)} - vYardDepth;
  float shade = yardOcclusion(vRail, yardHeight);
  outgoingLight = totalEmissiveRadiance + (outgoingLight - totalEmissiveRadiance)
    * mix(vec3(1.), vec3(.185,.27,.39), shade);
  // Light from the inductor jaws falls across the carriages, including
  // the nose of a train about to emerge from under the bearing.
  vec2 atGate = vec2(abs(vRail.x) - ${(YARD.reach-12).toFixed(1)}, vRail.y+8.);
  vec2 lampOffset = vec2(atGate.x*.066, (abs(atGate.y)-13.)*.08);
  float portal = max(0.,1.-dot(lampOffset,lampOffset)) * (1.-smoothstep(11.,29.,abs(yardHeight-12.)));
  outgoingLight += diffuseColor.rgb * (vRail.x<0. ? vec3(2.4,5.3,8.8) : vec3(7.,4.2,1.2))
    * (portal*portal);
  float along = mod(vRail.x + ${(BLOCK * 0.5).toFixed(1)}, ${mastStep.toFixed(1)}) - ${BLOCK.toFixed(1)};
  float lamp = vRail.x - along;
  float clear = step(${(WHEEL.radius + 6).toFixed(1)}, abs(lamp - ${WHEEL.s.toFixed(1)}))
              * step(abs(lamp), ${YARD.reach.toFixed(1)});
  vec2 q = vec2(along * 0.058, (vRail.y - ${(mastRow + 10).toFixed(1)}) * 0.038);
  float spill = clear * max(0.0, 1.0 - dot(q,q));
  float steel = 0.34 + 0.66 * max(0.0, vYardSide.x);
  outgoingLight += diffuseColor.rgb * vec3(1.10, 2.75, 4.55) * (spill * spill * steel);
  // The freight engines rake the rail ahead. Clip each pool at the
  // bulkhead and to its own line. The crane lights ride the trolley.
  if (yardHeight < 14. && abs(vRail.y + 8.) < 17. && abs(vRail.x) < 774.) {
    bool inbound = vRail.y < -8.;
    vec3 x = (inbound ? sfTrainLamps[0] - vRail.x : vRail.x - sfTrainLamps[1]);
    vec3 reach = max(vec3(0.),1.-abs(x)*.051);
    float shoulder = abs(vRail.y - (inbound ? -17. : 1.));
    float headlamp = max(reach.x,max(reach.y,reach.z)) * (1.-smoothstep(1.,7.,shoulder));
    outgoingLight += vec3(6.6,4.56,1.83)*headlamp*headlamp*(diffuseColor.rgb+.014);
  }
  if (yardHeight < 36. && vRail.y < -16.) {
    vec4 lift = vRail.x < -182. ? sfYardLift[1] : (vRail.x < 104. ? sfYardLift[0] : sfYardLift[2]);
    vec2 below = vRail - lift.xy;
    vec2 d = max(abs(below)-vec2(6.,1.),vec2(0.)) * vec2(.067,.085);
    float work = max(0.,1.-dot(d,d));
    // The box blocks the light only while carried. The ends of the
    // spreader and the deck around its shadow stay in the spill.
    float shadow = 1.-smoothstep(.35,3.,max(abs(below.x)-9.,abs(below.y)-2.));
    shadow *= lift.w * (1.-smoothstep(lift.z-3.,lift.z-.7,yardHeight));
    outgoingLight += vec3(1.65,3.15,4.5) * (work*work*steel) * (diffuseColor.rgb+.016);
    outgoingLight *= 1.-.74*shadow;
  }
  float yardHaze = 1.0 - exp( -max( 0.0, vYardDepth - 24.0 ) * 0.0100 );
  outgoingLight = mix( outgoingLight, vec3( 0.004, 0.012, 0.022 ), yardHaze * ( vYard.y > 0.5 ? 0.30 : 0.73 ) );
  #include <opaque_fragment>`;

function createYardMaterial(sun, approach, pilot, lifts, engines) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.18, fog: false });
  material.name = 'SF_HarbourYard';
  material.customProgramCacheKey = () => 'sf-harbour-yard-v4';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sfYardSun = { value: sun };
    shader.uniforms.sfYardApproach = { value: approach };
    shader.uniforms.sfYardPilot = { value: pilot };
    shader.uniforms.sfYardLift = { value: lifts };
    shader.uniforms.sfTrainLamps = { value: engines };
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
      .replace('#include <color_fragment>', FRAGMENT_PAINT)
      .replace('#include <opaque_fragment>', FRAGMENT_HAZE);
  };
  return material;
}

/** Collects boxes; `x, y, z` is a box's centre and `w, h, d` its size, in the frame it is posed in. */
function cutter() {
  const pieces = [];
  return {
    pieces,
    beam(x, y, z, X, Y, Z, girth, color, kind = PLATE, glow = 0) {
      const direction = new THREE.Vector3(X-x, Y-y, Z-z), length = direction.length();
      const axis = new THREE.Vector3(1,0,0);
      const rot = new THREE.Quaternion().setFromUnitVectors(axis, direction.normalize());
      const local = new THREE.Matrix4().makeRotationFromQuaternion(rot);
      local.scale(axis.set(length, girth, girth));
      pieces.push({ local: local.setPosition((x+X)*.5,(y+Y)*.5,(z+Z)*.5), color, kind, glow });
    },
    box(x, y, z, w, h, d, color, kind = PLATE, glow = 0, yaw = 0, pitch = 0) {
      const local = new THREE.Matrix4().makeRotationY(yaw);
      if (pitch) local.multiply(new THREE.Matrix4().makeRotationX(pitch));
      local.scale(new THREE.Vector3(w, h, d));
      pieces.push({ local: local.setPosition(x, y, z), color, kind, glow });
    },
    /** Everything cut inside `build` moves as one body. */
    body(build) {
      const first = pieces.length;
      build();
      return { first, end: pieces.length };
    },
  };
}

function gear(cut, radius, teeth, width, height, paint) {
  const chord = TAU * radius / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i / teeth * TAU, c = Math.cos(a), s = Math.sin(a);
    cut.box(c * radius, 0, s * radius, width, height, chord * 1.06, paint, PLATE, 0, -a);
    cut.box(c * (radius + width * 0.5 + 1.6), 0, s * (radius + width * 0.5 + 1.6), 4, height * 0.8, chord * 0.48,
      BONE, PLATE, 0, -a);
  }
}

const onWheel = (s, margin = 0) => Math.abs(s - WHEEL.s) < WHEEL.radius + 12 + margin;

/** The remains of the old transfer wheel hang off the station side of the
 * tracks. Its tilted rim drops away from the working railway into the dark.
 * Leave the missing quarter open and expose a few sheared-off stringers. */
function cutBrokenWheel({ beam, box }) {
  const rim = (i, r) => {
    const a = i * Math.PI / 10;
    const fall = 192 - r * Math.cos(a);
    return [70 + r * Math.sin(a), -64 - fall * .81, -42 - fall * .59];
  };
  // The working wheel is brass. Here only the worn running face of the old
  // race and the hazard shoes still catch light down in the haze. Keep
  // their reflected fill well below the lamp threshold in FRAGMENT_HAZE.
  for (let i = -8; i < 7; ++i) {
    const outer = rim(i, 192), inner = rim(i, 154);
    const end = rim(i + 1, 192), lip = rim(i + 1, 154);
    beam(...outer, ...end, 14, STEEL, PLATE, .095);
    beam(...inner, ...lip, 8, OCHRE, LATTICE, .13);
    beam(...inner, ...outer, 7, STEEL, PLATE, .07);
    beam(...(i < 0 ? outer : inner), ...(i < 0 ? lip : end), 4.5, OXIDE, PLATE, .15);
    // A thin milled rail on top of the box girder. Leave the last
    // broken bay on the port side stripped back to its steel bed.
    if (i !== 6) {
      const cap = t => [
        outer[0] + t * (end[0] - outer[0]),
        outer[1] + t * (end[1] - outer[1]) + 5,
        outer[2] + t * (end[2] - outer[2]) - 6.9,
      ];
      beam(...cap(.035), ...cap(.965), 4.2, 0x9ba5ac, PLATE, .21);
    }
    if (i % 3 === 0) {
      const [x,y,z] = outer;
      box(x, y, z, 24, 20, 23, BONE, HAZARD, .16);
      box(x, y+10, z, 18, 4, 10, GRAPHITE);
      box(x, y+12, z, 12, 2, 4, SODIUM, PLATE, 1.4);
    }
  }
  for (const side of [-1, 1]) {
    const s = 70 + side * 54;
    beam(s, -10, -27, ...rim(side, 192), 12, GRAPHITE, LATTICE);
    beam(s, -10, 11, ...rim(side, 192), 7, STEEL);
    const tip = side < 0 ? -8 : 7;
    if (side > 0) beam(...rim(tip,154), ...rim(tip,192), 8, STEEL, PLATE, .12);
    // On one side the race peeled up intact. On the other the weight
    // dragged the middle web down, leaving a short, splayed fork.
    const [x,y,z] = rim(tip,192);
    const torn = side < 0 ? [x+29,y-9,z-4] : [x-16,y-16,z-6];
    beam(x,y,z, ...torn, 8, STEEL, PLATE, .15);
    if (side < 0) beam(...torn, x+47,y-4,z-12, 4, 0x9ba5ac, PLATE, .18);
    beam(...rim(tip,174), x-side*11,y-31,z+4, 4, OXIDE, PLATE, .15);
    beam(...rim(tip,154), x-side*(side < 0 ? 6 : 31),y+8,z+9, 5, OCHRE, PLATE, .13);
  }
}

// Suspended transfer viaduct in station coordinates. The two staggered
// girders sweep across the opening heading, with a clear sky slot between
// them. Its lowest berth sits above even the upper flight limit.
function cutHighLine({ beam, box }) {
  const node = (i, side, rise = 0) => [
    120 + 520 * i - 72 * i * Math.abs(i) + side * 24,
    413 - 2.9 * i * i + rise,
    -100 + 288 * i,
  ];
  for (let i = -8; i <= 8; ++i) {
    const [x, y, z] = node(i, 0);
    box(x, y, z, 68, 16, 17, STEEL, LATTICE);
    if (i % 4 === 0) {
      const end = Math.abs(i) === 8;
      box(x, y + 20, z, 84, end ? 80 : 52, end ? 104 : 46, GRAPHITE, WINDOWS);
      box(x, y - (end ? 21 : 7), z, 88, 7, end ? 110 : 50, OCHRE, HAZARD);
      box(x, y - (end ? 26 : 12), z, 7, 3, end ? 68 : 28, end ? SODIUM : CYAN, PLATE, 1.6);
    }
    if (i === 8) break;
    for (const side of [-1, 1]) {
      const a = node(i, side), b = node(i + 1, side);
      // Seat the web on the straight chord, not the curved centreline.
      const along = (u, rise) => [
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u + rise,
        a[2] + (b[2] - a[2]) * u,
      ];
      const peak = along(.5, 43);
      beam(...a, ...b, 15, BONE);
      beam(...node(i, side, 43), ...node(i + 1, side, 43), 10, STEEL);
      beam(...a, ...peak, 7, OCHRE);
      beam(...peak, ...b, 7, OCHRE);
      beam(...along(.1, -8), ...along(.8, -8), 2.6, WARM, PLATE, .95);
    }
  }
}

function cutStanding(cut) {
  const { box } = cut;
  const length = YARD.reach * 2;
  // The spine: two lattice girders under the lines, which carry everything else.
  for (const t of [-27, 11]) box(0, -9, t, length, 13, 4, STEEL, LATTICE);
  for (const line of LINES) {
    box(0, 1.1, line.t, length, 1.4, 2.6, STEEL, RACK);
    for (const side of [-4.4, 4.4]) box(0, 1.2, line.t + side, length, 1.2, 0.9, 0x9a958a);
  }
  cutRailHeads(cut, YARD.reach);
  for (let i = -Math.floor(YARD.reach / BLOCK); i < Math.floor(YARD.reach / BLOCK); i++) {
    const rng = mulberry32(hash32('helios-freight-line', i));
    const s = (i + 0.5) * BLOCK;
    if (!onWheel(s, 6)) {
      box(s, -1.4, -8, BLOCK - 1.4, 2, 34, GRAPHITE);
      if (i % 2 === 0) lampMast(cut, s, mastRow);
      for (const k of [-9.75, -3.25, 3.25, 9.75]) box(s + k, 0.4, 13.6, 1.65, 0.8, 1.3, SODIUM, GUIDE, 1.2);
    }
    if (!onWheel(s, 2)) farSide(cut, s, i, rng);
    if (!onWheel(s, 2)) nearSide(cut, s, i, rng);
  }
  // An open bearing lets light between the moving spokes. The rails are
  // carried above it on their own pair of arched girders.
  const w = WHEEL.s;
  for (const t of [-24, -10, -6, 8]) {
    box(w,-.8,t,120,2.2,2,STEEL);
    box(w,-1,t,84,1,2.4,0x314658);
  }
  box(w,-3,22,28,6,13,GRAPHITE,LATTICE);
  box(w,-11,-8,18,12,18,STEEL);
  box(w,-4,-8,14,4,14,GRAPHITE);
  for(let i=0;i<8;i++) {
    const a = i*TAU/8;
    box(w+Math.cos(a)*13,-6,-8+Math.sin(a)*13,7,3,10,STEEL,RACK,0,-a);
    box(w+Math.cos(a)*13,-4.4,-8+Math.sin(a)*13,4,.6,1.8,CYAN,PLATE,.92,-a);
  }
  box(w, 6, 22, 20, 12, 10, GRAPHITE, WINDOWS);
  box(w, 13, 22, 24, 2, 13, OCHRE);
  box(w, 22, 22, 1.4, 16, 1.4, STEEL);
  box(w, 31, 22, 2.4, 2.4, 2.4, CYAN, PLATE, 3);
  for (const line of LINES) for (const side of [-1, 1]) {
    box(w + side * (WHEEL.radius + 3), -1.2, line.t, 24, 1.6, 12, STEEL);
  }
}

function lampMast(cut, s, t) {
  cut.box(s, 9, t, 1, 20, 1, STEEL);
  cut.box(s, 19, t + 3, 1, 1, 7, STEEL);
  cut.box(s, 19.8, t + 6, 3.4, 1, 1.8, 0xc6f2ff, PLATE, 3.2);
}

/** Above the lines on screen: the stacking ground the cranes work. */
function farSide(cut, s, i, rng) {
  const { box } = cut;
  box(s, -1.6, -49, BLOCK - 1, 2.4, 42, DECK, i % 2 ? POOL : PLATE);
  if (CRANES.some(crane => crane.s === s)) {
    // These two loading stools belong to the moving box. Stacking
    // random freight below it drove the hooks through the top two cars.
    for (const t of TRANSFER) {
      box(s, 1.3, t, 22, 3.4, 7, GRAPHITE, RACK);
      for (const end of [-1, 1]) {
        box(s + end * 10.7, 3, t, 1, 1.25, 7.6, OCHRE, HAZARD);
        box(s + end * 10.7, 3.72, t, .8, .3, 3.7, CYAN, PLATE, 2.1);
      }
    }
    box(s, .1, -49, 23, 1, 4.8, OCHRE, HAZARD);
    return;
  }
  if (((i % 7) + 7) % 7 === 3) { // a way through, so the ground is not one wall of boxes
    box(s, 0.2, -49, 3, 1, 42, OCHRE, HAZARD);
    return;
  }
  for (let row = 0; row < 5; row++) {
    if (rng() < 0.32) continue;
    const high = 1 + Math.floor(rng() * rng() * 4.2);
    for (let k = 0; k < high; k++) {
      const long = rng() < 0.7;
      const paint = CARGO[Math.floor(rng() * CARGO.length)];
      const y = 2.4 + k * 5.2, t = -34 - row * 7.4;
      if (long) box(s + (rng() - 0.5) * 0.8, y, t, 21, 5, 6, paint, CONTAINER);
      else for (const half of [-5.6, 5.6]) box(s + half, y, t, 10.2, 5, 6, half < 0 ? paint : CARGO[Math.floor(rng() * CARGO.length)], CONTAINER);
    }
  }
}

/** Below the lines on screen: sheds, tank farms and berths, with open drop between them. */
function nearSide(cut, s, i, rng) {
  const { box } = cut;
  const use = Math.floor(rng() * 5);
  if (use === 4) { // open frame: you see down through it
    box(s, -4, 34, BLOCK, 5, 3, STEEL, LATTICE);
    return;
  }
  box(s, -1.6, 34, BLOCK - 1, 2.4, 38, DECK, i % 2 ? PLATE : POOL);
  if (use === 0) { // works shed, lit from inside
    box(s, 6, 34, BLOCK - 4, 13, 26, GRAPHITE, WINDOWS);
    box(s, 13.4, 34, BLOCK - 2, 2, 28, OCHRE);
    for (const side of [-1, 1]) box(s + side * 6, 15.5, 34, 5, 3, 20, STEEL);
    box(s, 16, 34, 1.6, 2, 24, WARM, PLATE, 0.7);
  } else if (use === 1) { // paired pressure vessels fed by a common overhead manifold
    for (const t of [25, 43]) {
      const shell = i % 3 ? BONE : OXIDE;
      box(s, 4.2, t, 18, 9, 12, STEEL);
      box(s, 5.1, t, 15, 11.2, 15, shell);
      box(s, 11, t, 11, 1.8, 13, shell);
      box(s, 12.2, t, 7, 1.2, 7, GRAPHITE, PLATE, 0, Math.PI / 4);
      box(s, 13.2, t, 4.6, 1, 4.6, STEEL);
      box(s + 5.8, 11.4, t, 2, 1.8, 9, OCHRE, HAZARD);
    }
    box(s, 14.1, 34, 1.6, 1.5, 20, OCHRE);
  } else if (use === 2) { // berth: a finger pier out to the barges
    box(s, -2, 62, 9, 3, 26, DECK);
    box(s, 0, 74, 10, 1.4, 3, OCHRE, HAZARD);
    for (const side of [-1, 1]) box(s + side * 4, 0.6, 62, 1, 1.4, 24, SODIUM, PLATE, 0.8);
    for (let k = 0; k < 3; k++) box(s - 6 + k * 6, 2.2, 28 + rng() * 14, 5, 5, 9, CARGO[Math.floor(rng() * CARGO.length)], CONTAINER);
  } else { // scrap bay
    for (let k = 0; k < 9; k++) {
      box(s + (rng() - 0.5) * 17, 1.4, 34 + (rng() - 0.5) * 28, 3 + rng() * 7, 2 + rng() * 3, 2 + rng() * 5,
        k % 3 ? 0x4a3428 : STEEL, PLATE, 0, rng() * 3);
    }
  }
  if (i % 3 === 0) box(s, 2, 52, 1.6, 3, 1.6, RED, PLATE, 1.6);
}

function cutMoving(cut) {
  const { box, body } = cut;
  const ring = body(() => {
    gear(cut, WHEEL.radius, WHEEL.teeth, 9, 5, OCHRE);
    for (let k=0; k<8; k++) {
      const a=k*TAU/8;
      box(Math.cos(a)*29,-6,Math.sin(a)*29,37,5,7,STEEL,LATTICE,0,-a);
      box(Math.cos(a)*29,-3,Math.sin(a)*29,32,1.2,2.5,OXIDE,RACK,0,-a);
      box(Math.cos(a)*46,-4,Math.sin(a)*46,9,8,8,GRAPHITE,PLATE,0,-a);
    }
    // One lamp per tooth: the count, going round.
    for (let i = 0; i < WHEEL.teeth; i++) {
      const a = i / WHEEL.teeth * TAU;
      box(Math.cos(a) * WHEEL.radius, 3, Math.sin(a) * WHEEL.radius, 2.2, 1, 1.2, i % 5 ? SODIUM : CYAN, PLATE, i % 5 ? 0.35 : 1.6, -a);
    }
  });
  const pinion = body(() => {
    gear(cut, PINION.radius * 0.72, PINION.teeth, 8, 7, OXIDE);
    box(0, 2, 0, 12, 9, 12, STEEL);
    box(0, 2, 0, 12, 9, 12, STEEL, PLATE, 0, Math.PI / 4);
    box(0, 7, 0, 4, 2, 4, SODIUM, PLATE, 2.4);
  });
  const trains = [];
  LINES.forEach((line, lane) => line.phases.forEach((phase, n) => {
    const rng = mulberry32(hash32('helios-train', lane * 8 + n));
    const ahead = Math.sign(line.speed);
    trains.push({ line, lane, n, phase, ...body(() => {
      box(0, 5, 0, 15, 7, 7.6, OCHRE);
      box(ahead * 3, 9.6, 0, 6, 3, 6.4, GRAPHITE, WINDOWS);
      box(ahead * 7.8, 5, 0, 0.8, 2, 5.4, 0xfff0cc, PLATE, 5);
      for (let k = 1; k <= line.cars; k++) {
        const s = -ahead * k * 16.5;
        box(s, 2.6, 0, 15, 1.6, 6.6, GRAPHITE);
        if (rng() < 0.86) box(s, 6.2, 0, 13.6, 5.6, 6.2, CARGO[Math.floor(rng() * CARGO.length)], CONTAINER);
      }
      box(-ahead * (line.cars * 16.5 + 8), 4, 0, 0.8, 1.6, 4, RED, PLATE, 3);
    }) });
  }));
  // Rail cranes straddle the stacks and the first line, and carry a box between the two.
  const cranes = CRANES.map((crane) => ({ ...crane,
    frame: body(() => {
      for (const t of [-72, -8.5]) {
        for (const s of [-8, 8]) box(s, 16, t, 2.4, 34, 2.4, OCHRE);
        box(0, 1.6, t, 24, 3, 4, OXIDE);
        box(0, 24, t, 16, 3, 2, OCHRE);
      }
      for (const s of [-8, 8]) box(s, 34, -40, 3, 4.6, 72, OCHRE, LATTICE);
      box(0, 34, -75, 18, 4, 3, OCHRE, HAZARD);
      for (const t of [-72, -8]) box(0, 37.4, t, 2.2, 1.6, 2.2, RED, PLATE, 2.6);
    }),
    trolley: body(() => {
      box(0, 37.6, 0, 20, 3, 8, OXIDE);
      box(0, 39.6, 0, 6, 2, 5, GRAPHITE);
      box(0, 38, 5.4, 7, 4.5, 4, GRAPHITE, WINDOWS);
      box(0, 40.5, 5.4, 8, .8, 4.8, BONE);
      for (const side of [-1, 1]) {
        box(0, 35.6, 4.5*side, 7, 1, 1.4, 0xc6f2ff, PLATE, 3);
        box(7*side, 39.9, 0, 4, 1.5, 6, STEEL, RACK);
      }
    }),
    ropes: body(() => {
      for (const x of [-7, 7]) for (const t of [-2, 2]) box(x, 0, t, .39, 1, .39, STEEL);
    }),
    spreader: body(() => {
      box(0, 0, 0, 20, 1.4, 6, OCHRE, HAZARD);
      for (const end of [-8,8]) box(end, .9, 0, 1.4, 1.1, 5.4, GRAPHITE, RACK);
    }),
    load: body(() => box(0, 0, 0, 20, 5.2, 6, crane.phase ? OXIDE : 0x2d5c5b, CONTAINER)),
  }));
  const barges = BARGES.map((barge) => ({ ...barge, ...body(() => {
    box(0, 0, 0, 44, 4, 15, GRAPHITE);
    box(24, 0.4, 0, 9, 3.4, 10, GRAPHITE);
    for (const side of [-1, 1]) {
      box(0, 2.6, side * 7, 46, 1.2, 1.2, OCHRE);
      box(-21, 1, side * 6, 9, 5, 4.6, STEEL);
      box(-26, 1, side * 6, 1.6, 3.2, 3.2, 0x7ad9ff, PLATE, 3.4);
    }
    for (let k = 0; k < 4; k++) for (const side of [-1, 1]) {
      if (k === 1 && side > 0) continue;
      box(-8 + k * 8, 4.8, side * 3.1, 7.4, 5, 5.6, k % 2 ? barge.cargo : CARGO[(k + 3) % CARGO.length], CONTAINER);
    }
    box(-17, 6, 0, 5, 7, 8, BONE, WINDOWS);
    box(-17, 10.4, 0, 1.4, 1.4, 1.4, RED, PLATE, 2.6);
    box(28.6, 1.4, 0, 0.8, 1.4, 5, 0xfff0cc, PLATE, 4);
  }) }));
  return { ring, pinion, trains, cranes, barges };
}

function instanced(geometry, material, pieces, name) {
  const own = geometry.clone();
  own.setAttribute('yard', new THREE.InstancedBufferAttribute(
    Float32Array.from(pieces.flatMap((p) => [p.kind, p.glow])), 2));
  const mesh = new THREE.InstancedMesh(own, material, pieces.length);
  mesh.name = name;
  const tint = new THREE.Color();
  pieces.forEach((piece, i) => mesh.setColorAt(i, tint.setHex(piece.color)));
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  // Keep a conservative bound for other cameras even when the pilot sees a short prefix.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(YARD.x, YARD.deck, YARD.z), YARD.reach + 210);
  return mesh;
}

// Pack the spine first and both terminal buildings last. Most of the opening
// sees just the middle. Shortening a single draw never moves any GPU data.
function packRailBlocks(pieces) {
  const cells = new Map();
  const pieceBox = new THREE.Box3();
  for (const piece of pieces) {
    const e = piece.local.elements;
    const cell = Math.trunc(e[12] / (4 * BLOCK));
    let block = cells.get(cell);
    if (!block) cells.set(cell, block = { pieces: [], box: new THREE.Box3() });
    block.pieces.push(piece);
    // Exact extents of a rotated, scaled unit box in the yard frame.
    const dx = (Math.abs(e[0]) + Math.abs(e[4]) + Math.abs(e[8])) * .5;
    const dy = (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])) * .5;
    const dz = (Math.abs(e[2]) + Math.abs(e[6]) + Math.abs(e[10])) * .5;
    pieceBox.min.set(e[12] - dx, e[13] - dy, e[14] - dz);
    pieceBox.max.set(e[12] + dx, e[13] + dy, e[14] + dz);
    block.box.union(pieceBox);
  }
  const blocks = [];
  pieces.length = 0;
  for (const cell of [...cells.keys()].sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const block = cells.get(cell);
    // Gantries before their foundations for early depth rejection.
    block.pieces.sort((a, b) => b.local.elements[13] - a.local.elements[13]);
    pieces.push(...block.pieces);
    blocks.push({ end: pieces.length, box: block.box.expandByScalar(1) });
  }
  return blocks;
}

// Swept limits including train tails inside the halls, the whole wheel,
// crane travel and the highest barge beacon. Movement is clock-driven.
const trafficBounds = new THREE.Box3(new THREE.Vector3(-810, -18, -108), new THREE.Vector3(810, 120, 108));

// A kilometre-long bounding box can touch both sides of a down-facing
// frustum even though every ray heads away from the high line. Test the
// highest corner ray in camera space, including bank, before submitting it.
function seesSky(camera) {
  if (!camera?.isCamera) return false;
  const eye = camera.matrixWorld.elements;
  if (!camera.isPerspectiveCamera) return eye[9] < 0;
  const p = camera.projectionMatrix.elements;
  return (Math.abs(eye[1]) + eye[1] * p[8]) / p[0]
    + (Math.abs(eye[5]) + eye[5] * p[9]) / p[5] > eye[9];
}

function visibleRailCount(handle, camera) {
  const { blocks, matrix, group, frame, frustum } = handle;
  if (!camera?.isCamera) return blocks[blocks.length - 1].end;
  camera.updateWorldMatrix(true, false);
  matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrix).multiply(frame);
  frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
  for (let i = blocks.length - 1; i >= 0; --i) {
    if (frustum.intersectsBox(blocks[i].box)) return blocks[i].end;
  }
  return 0;
}

/** Build the yard for a sector, or null where there is none. */
export function buildHarbourUnderlay(sectorId, options = {}) {
  const centre = harbourCentre(sectorId);
  if (!centre) return null;
  const frame = new THREE.Matrix4().makeRotationY(frameYaw).setPosition(YARD.x, YARD.deck, YARD.z);
  const box = new THREE.BoxGeometry();
  box.deleteAttribute('uv');
  const standing = cutter(), moving = cutter();
  cutStanding(standing);
  const sun = railSun(standing.pieces);
  // These structures sit outside the railway's local shadow atlas.
  cutBrokenWheel(standing);
  const upper = cutter();
  cutHighLine(upper);
  const approach = new THREE.Vector2();
  const pilot = new THREE.Vector2();
  const lifts = CRANES.map(() => new THREE.Vector4());
  const engines = LINES.map(() => new THREE.Vector3());
  // The entire freight railway is below the flight plane. Let ships, rocks
  // and the port reject its hidden pixels before running the yard shader.
  const material = markWideReceiver(createYardMaterial(sun, approach, pilot, lifts, engines), { underlay: true });
  const bodies = cutMoving(moving);
  const blocks = packRailBlocks(standing.pieces);
  const still = instanced(box, material, standing.pieces, 'Helios_Freight_Line');
  const live = instanced(box, material, moving.pieces, 'Helios_Freight_Traffic');
  const viaduct = instanced(box, material, upper.pieces, 'Helios_High_Line');
  upper.pieces.forEach((piece, i) => viaduct.setMatrixAt(i, piece.local));
  viaduct.computeBoundingBox();
  viaduct.computeBoundingSphere();
  // visibleRailCount extracts its frustum in the railway's local frame.
  const highBounds = viaduct.boundingBox.clone().applyMatrix4(frame.clone().invert());
  viaduct.visible = false;
  box.dispose();
  const matrix = new THREE.Matrix4();
  standing.pieces.forEach((piece, i) => still.setMatrixAt(i, matrix.multiplyMatrices(frame, piece.local)));
  live.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const group = new THREE.Group();
  group.name = `HarbourUnderlay_${sectorId}`;
  group.userData = { harbourUnderlay: true, sectorId };
  group.visible = options.state?.run?.kind !== 'survival';
  group.add(still, live, viaduct);
  const handle = {
    sectorId, centre, group, still, live, viaduct, highBounds, bodies, disposed: false, elapsed: NaN,
    state: options.state, pilot, lifts, engines, blocks, frustum: new THREE.Frustum(),
    trafficRows: createRowPublisher(live.instanceMatrix),
    pieces: moving.pieces, sun, approach, frame, matrix, pose: new THREE.Matrix4(), origin: { x: NaN, z: NaN }, local: { x: 0, z: 0 },
  };
  placeInFrame(handle, options.frameOrigin);
  freezeStaticTransformRoot(group);
  poseTraffic(handle, 0);
  return handle;
}

function poseBody(handle, body, s, y, t, yaw = 0, scale = 1, vertical = scale) {
  const { pose, matrix, frame, live, pieces } = handle;
  const sliding = yaw === body.yaw && scale === body.scale && vertical === body.vertical;
  if (sliding && s === body.lastS && t === body.lastT && y === body.lastY) return;
  body.lastS = s;
  body.lastT = t;
  body.lastY = y;
  pose.makeRotationY(yaw);
  if (scale !== 1 || vertical !== 1) pose.scale(_scale.set(scale, vertical, scale));
  pose.setPosition(s, y, t).premultiply(frame);
  if (!sliding) {
    body.yaw = yaw;
    body.scale = scale;
    body.vertical = vertical;
    for (let i = body.first; i < body.end; i++) live.setMatrixAt(i, matrix.multiplyMatrices(pose, pieces[i].local));
    return;
  }
  // Rails and gantries translate without turning. The yard pivots around
  // Y only. Reproject the original offsets to avoid accumulating drift.
  const a = pose.elements, out = live.instanceMatrix.array;
  for (let i = body.first; i < body.end; i++) {
    const b = pieces[i].local.elements, k = i * 16 + 12;
    out[k] = a[0] * b[12] + a[8] * b[14] + a[12];
    out[k + 1] = a[5] * b[13] + a[13];
    out[k + 2] = a[2] * b[12] + a[10] * b[14] + a[14];
  }
}
const _scale = new THREE.Vector3();
const wrap = (x) => x - Math.floor(x);
function stroke(t, start, end) {
  const a = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return a*a*(3 - 2*a);
}

// A half-cycle ends at the opposite stool. Release, back away empty,
// reseat the hooks, lift clear of the tallest stack and only then travel.
function poseGantry(handle, crane, lift, time) {
  const half = wrap(time / crane.period + crane.phase) * 2;
  const p = wrap(half), i = Math.floor(half);
  const start = TRANSFER[i], end = TRANSFER[1 - i];
  const empty = stroke(p, 0, .12) - stroke(p, .27, .36);
  const loaded = stroke(p, .46, .57) - stroke(p, .84, .97);
  const back = stroke(p, .12, .2) - stroke(p, .2, .27);
  const transit = stroke(p, .57, .84);
  const detour = transit * (1 - transit) * 4;
  const s = crane.s + 20*detour;
  const t = start + (end - start) * transit;
  const x = s - 9*back, z = t + (end-start)*.36*back;
  const y = 8.9 + 20 * (empty + loaded);
  const hanging = 36.1 - y;
  lift.set(x, z, y, loaded);
  poseBody(handle, crane.frame, x, 0, 0);
  poseBody(handle, crane.trolley, x, 0, z);
  poseBody(handle, crane.ropes, x, y + .5*hanging, z, 0, 1, hanging);
  poseBody(handle, crane.spreader, x, y, z);
  poseBody(handle, crane.load, s, 5.6 + 20 * loaded, t);
}

/** Escapement: the wheel holds, snaps one tooth past the mark, and settles back on it. */
export function harbourWheelTeeth(time) {
  const ticks = time / WHEEL.tickS, whole = Math.floor(ticks);
  const p = Math.min(1, (ticks - whole) * WHEEL.tickS / 0.34);
  return whole + (p >= 1 ? 1 : 1 - (1 - p) * (1 - p) * Math.cos(p * 6.4));
}

function poseTraffic(handle, time) {
  if (handle.elapsed === time) return;
  handle.elapsed = time;
  const { ring, pinion, trains, cranes, barges } = handle.bodies;
  const teeth = harbourWheelTeeth(time);
  const firstMoving = teeth === handle.gearPosition ? pinion.end : ring.first;
  if (teeth !== handle.gearPosition) {
    handle.gearPosition = teeth;
    poseBody(handle, ring, WHEEL.s, -2.5, -8, teeth * TAU / WHEEL.teeth);
    poseBody(handle, pinion, WHEEL.s - 25, -2, 54, -teeth * TAU / PINION.teeth);
  }
  const field=handle.approach.set(0,0);
  for (const train of trains) {
    const { line } = train, ahead = Math.sign(line.speed);
    // The run is longer than the line by one train, so a train is always fully inside a hall when it wraps.
    const tail = line.cars * 16.5 + 20, run = YARD.reach * 2 + tail + 30;
    const along = wrap(train.phase + time * Math.abs(line.speed) / run) * run;
    const nose = ahead * (along - YARD.reach - 20);
    const trainCentre = nose - ahead*tail*.5;
    // A long swell as the train passes through the winding, no free-running flash clock.
    const load = 1-Math.abs(Math.abs(trainCentre)-(YARD.reach-21))/(tail*.5+57);
    if (trainCentre < 0) field.x = Math.max(field.x, load);
    else field.y = Math.max(field.y, load);
    handle.engines[train.lane].setComponent(train.n, nose + ahead * 21);
    poseBody(handle, train, nose, .6, line.t);
  }
  for (let i=0; i<cranes.length; ++i) poseGantry(handle, cranes[i], handle.lifts[i], time);
  for (const barge of barges) {
    const span = barge.s1 - barge.s0, run = Math.abs(span);
    const p = wrap(barge.phase + time * barge.speed / run);
    const near = Math.min(1, Math.min(p, 1 - p) * run / 40); // slips in and out of the haze at either end
    poseBody(handle, barge, barge.s0 + span * p, barge.y - YARD.deck, barge.t, span > 0 ? 0 : Math.PI, Math.max(0.001, near));
  }
  // Leave the stationary gears on the card. A tick awaiting a skipped
  // upload stays in the shared range until the renderer consumes it.
  handle.trafficRows.mark(firstMoving, handle.pieces.length - firstMoving);
  handle.trafficRows.flush();
}

// Scene space is frame-local: the yard goes through the same transform as the station above it, so a
// frame rebase moves both in the same presented frame.
function placeInFrame(handle, frameOrigin) {
  const x = Number.isFinite(frameOrigin?.x) ? frameOrigin.x : 0;
  const z = Number.isFinite(frameOrigin?.z) ? frameOrigin.z : 0;
  const { origin, group } = handle;
  if (origin.x === x && origin.z === z) return;
  origin.x = x;
  origin.z = z;
  const local = globalToFrame(handle.centre, origin, handle.local);
  group.position.set(local.x, 0, local.z);
  group.updateMatrix();
}

/** Advance the traffic to `time` (the background's own clock) and follow the render frame. */
export function updateHarbourUnderlay(handle, time, frameOrigin, camera = null) {
  if (!handle || handle.disposed) return;
  placeInFrame(handle, frameOrigin);
  const count = visibleRailCount(handle, camera);
  // Cut away the roof from above. A pulled-back tactical view must never
  // put solid steel between the pilot and the flight volume.
  const bridge = handle.viaduct;
  bridge.visible = seesSky(camera) && camera.matrixWorld.elements[13] < bridge.boundingBox.min.y
    && handle.frustum.intersectsBox(handle.highBounds);
  handle.still.count = count;
  handle.still.visible = count > 0;
  // The train and crane uniforms also light static iron. Keep them ticking
  // while any of the line is on screen, then resume at absolute time.
  handle.live.visible = count > 0 || handle.frustum.intersectsBox(trafficBounds);
  if (!handle.live.visible) return;
  const state = handle.state;
  const ship = state?.entities?.get(state.playerId);
  if (ship?.pos && ship.alive !== false) {
    const dx = ship.pos.x - handle.centre.x - YARD.x;
    const dz = ship.pos.z - handle.centre.z - YARD.z;
    const across = dx * Math.sin(frameYaw) + dz * Math.cos(frameYaw);
    handle.pilot.set(dx * Math.cos(frameYaw) - dz * Math.sin(frameYaw),
      1 - stroke(Math.abs(across), 42, 166));
  } else handle.pilot.set(0, 0);
  poseTraffic(handle, Number.isFinite(time) ? time : 0);
}

/** Mount the sector's yard, keeping the live one when the sector has not changed. */
export function syncHarbourUnderlay(scene, sectorId, { previous = null, ...options } = {}) {
  if (previous && !previous.disposed && previous.sectorId === sectorId && previous.group.parent === scene) {
    placeInFrame(previous, options.frameOrigin);
    return previous;
  }
  disposeHarbourUnderlay(previous);
  const handle = scene ? buildHarbourUnderlay(sectorId, options) : null;
  if (handle) scene.add(handle.group);
  return handle;
}

export function disposeHarbourUnderlay(handle) {
  if (!handle || handle.disposed) return;
  handle.disposed = true;
  handle.state = null;
  handle.group.removeFromParent();
  for (const mesh of [handle.still, handle.live, handle.viaduct]) {
    mesh.geometry.dispose();
    mesh.dispose();
  }
  handle.sun.dispose();
  handle.still.material.dispose();
}
