// P08 — share invariant inputs within one ship propulsion solve; eliminate repeat
// ephemeral vectors inside the substep. Rounding order and returned-vector
// mutability are unchanged (bit-identical motion + resource deltas).
//
// Derivations (BEFORE code, instrumented getters on a stamped reaction profile
// through stepPropulsion, one solve each; AFTER = this change):
//   C1 assisted+vectoring:  mainAccel 4->1, combatSpeed 5->1, maxYawRate 2->1,
//                           deadInput 6->1, deadSpeed 3->1 (reverse/strafe/boostSpeed 1->1)
//   C2 assisted+boost+vec:  mainAccel 7->1, reverseAccel 2->1, strafeAccel 2->1,
//                           combatSpeed 5->1, boostSpeedMult 4->1, deadInput 6->1,
//                           deadSpeed 3->1, maxYawRate 2->1
//   C3 assisted brake:      mainAccel 8->1, reverse/strafe 2->1, combatSpeed 2->1,
//                           deadInput 4->1 (deadSpeed/maxYawRate 1->1)
//   C4 manualReverse:       mainAccel 4->1, combatSpeed 3->1, deadInput 4->1
//   C5 newtonian boost:     mainAccel 7->1, reverse/strafe 2->1, combatSpeed 2->1,
//                           deadInput 2->1 (deadSpeed 0->0, boostSpeedMult 1->1)
//   C6 drift throttle:      mainAccel 4->1, combatSpeed 2->1, deadInput 3->1
// The count assertions below pin the AFTER values, so C1-C6 fail on BEFORE code.
// Numeric rows below are BEFORE-code literals (probe through the live kernel /
// flightV3 _stepCraft route, integrating vel += force/mass*dt then pos += vel*dt
// and clamping to result.maxSpeed exactly as travel-latch's flyBurn does);
// they pass before and after. Columns:
//   [velX, velZ, posX, posZ, forceX, forceZ, deltaEnergy, deltaHeat, deltaFuel,
//    runtimeFuelSpent, runtimeEnergySpent, runtimeHeat, maxSpeed, impulseXZ|null, travelCap]
//
// Ephemeral internal vectors (non-escaping) per solve, BEFORE -> AFTER (static
// count of object literals created and discarded inside the solve):
//   reaction: turnBound record 1->0 (governor/vectoring telemetry records escape
//             into retained telemetry and stay fresh — see mutability test)
//   torch:    local literal + clamp result + world + env + add2 = 5->0
//   pulse:    manualInput spread (autoFlip only) + local literal + clamp result
//             + world + env + add2 = 5(+1)->0 (impulse/event escape, stay fresh)
//   sail:     dot arg + sailWorld + limits + trimLocal + trim world + env + 2xadd2
//             = 8->0 (fieldDirection escapes into telemetry, stays fresh)
//   gravimetric: desired literal + clampMagnitude result + scale2 raw + env + add2
//             = 5->0 (targetVelocity/velocityError escape into telemetry, stay fresh)
//   rendezvous: sub2 error + limits literal (gravimetric branch) + local + world
//             + add2 = 5->0; idle zero vector 1->0
// Scratch objects are rewritten field-complete on every use and consumed
// synchronously in the same solve; makeResult copies scalars out of accel.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createPropulsionRuntime, stepPropulsion } from '../src/core/flight/propulsionKernel.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { createBus } from '../src/core/eventBus.js';
import { SIM_DT } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { flightV3 } from '../src/systems/flightV3.js';

const DT = 1 / 60;
const R = PROPULSION_PROFILES.drive_reaction_m;

function drive(profile, bodyInit, inputs, env = {}) {
  const body = {
    pos: { ...bodyInit.pos }, vel: { ...bodyInit.vel }, rot: bodyInit.rot,
    angVel: bodyInit.angVel || 0, mass: bodyInit.mass, inertia: bodyInit.inertia, radius: 5,
  };
  let runtime = createPropulsionRuntime(profile);
  const rows = [];
  for (const input of inputs) {
    const r = stepPropulsion({ dt: DT, body, input, profile, runtime, environment: env });
    runtime = r.runtime;
    body.vel.x += (r.force.x / body.mass) * DT;
    body.vel.z += (r.force.z / body.mass) * DT;
    const sp = Math.hypot(body.vel.x, body.vel.z);
    if (Number.isFinite(r.maxSpeed) && sp > r.maxSpeed) {
      body.vel.x *= r.maxSpeed / sp; body.vel.z *= r.maxSpeed / sp;
    }
    body.pos.x += body.vel.x * DT; body.pos.z += body.vel.z * DT;
    rows.push([
      body.vel.x, body.vel.z, body.pos.x, body.pos.z, r.force.x, r.force.z,
      r.resourceDelta.energy, r.resourceDelta.heat, r.resourceDelta.fuel,
      r.runtime.fuelSpent, r.runtime.energySpent, r.runtime.heat, r.maxSpeed,
      r.impulse ? [r.impulse.x, r.impulse.z] : null, r.telemetry.travelCap,
    ]);
  }
  return rows;
}

function assertRowsEqual(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: row count`);
  for (let i = 0; i < expected.length; i++) {
    for (let j = 0; j < expected[i].length; j++) {
      const a = actual[i][j]; const e = expected[i][j];
      if (Array.isArray(e)) {
        assert.ok(Array.isArray(a), `${label} step ${i} col ${j}: impulse present`);
        assert.ok(a[0] === e[0] && a[1] === e[1], `${label} step ${i} impulse: ${a} vs ${e}`);
      } else if (e === null) {
        assert.equal(a, null, `${label} step ${i} col ${j}: null impulse`);
      } else {
        assert.ok(a === e, `${label} step ${i} col ${j}: ${a} !== ${e}`);
      }
    }
  }
}

const body0 = { pos: { x: 0, z: 0 }, vel: { x: 10, z: 0 }, rot: 0, mass: 28, inertia: 90 };

test('reaction parity: assisted analog+boost+drag+vectoring, manual/plain reverse', () => {
  assertRowsEqual(drive(R, body0,
    Array(6).fill({ throttle: 0.8, strafe: 0.4, turn: 0.3, boost: true, assistMode: 'assisted', velocityVectoring: true }),
    { particulateDensity: 2, dragCoefficient: 0.001 }), [
    [12.729738256197308, 0.7169779948729829, 0.21216230426995514, 0.011949633247883047, 4585.960270411476, 1204.5230313866114, -0.02493498920918645, 0.05984397410204749, 0, 0, 0.02493498920918645, 0.009843974102047487, 348.8266044899672, null, 0],
    [15.439637260043126, 1.5036627416598258, 0.4694895919373406, 0.03701067894221348, 4552.630326460974, 1321.6303746018962, -0.024932908296833797, 0.05983897991240112, 0, 0, 0.04986789750602025, 0.019682954014448598, 348.8266044899672, null, 0],
    [18.127990133426845, 2.358959794387677, 0.7716227608277879, 0.07632667551534142, 4516.432827284651, 1436.8990485827903, -0.02493052761459684, 0.05983326627503242, 0, 0, 0.07479842512061709, 0.02951622028948102, 348.8266044899672, null, 0],
    [20.793136880840308, 3.2817375779157554, 1.1181750421751264, 0.13102230181393734, 4477.446535654619, 1550.2666763271716, -0.024927851659532523, 0.05982684398287807, 0, 0, 0.09972627678014961, 0.03934306427235908, 348.8266044899672, null, 0],
    [23.433464678633655, 4.27082940420299, 1.5087327868190208, 0.20220279188398718, 4435.75070029282, 1661.6742681625537, -0.024924885364252657, 0.059819724874206386, 0, 0, 0.12465116214440228, 0.04916278914656545, 348.8266044899672, null, 0],
    [26.04740821452488, 5.325035459578681, 1.942856257061102, 0.2909533828769652, 4391.425140297254, 1771.0661730311608, -0.024921634072045906, 0.059811921772910184, 0, 0, 0.14957279621644817, 0.058974710919475634, 348.8266044899672, null, 0],
  ], 'A1');
  assertRowsEqual(drive(R, { pos: { x: 0, z: 0 }, vel: { x: 60, z: 10 }, rot: 0.2, mass: 28, inertia: 90 },
    Array(6).fill({ throttle: -1, strafe: 0.2, turn: 0, boost: false, assistMode: 'assisted', manualReverse: true })), [
    [58.68032029586835, 9.966647954676095, 0.9780053382644724, 0.16611079924460156, -2217.06190294118, -56.031436144159834, -0.011880909784792082, 0.015841213046389444, 0, 0, 0.011880909784792082, 0, 68.25, null, 0],
    [57.360701382607274, 9.932996018572577, 1.9340170279745936, 0.3316607328874779, -2216.959774278599, -56.53525265390952, -0.011880431341168863, 0.015840575121558485, 0, 0, 0.023761341125960945, 0, 68.25, null, 0],
    [56.04114317916229, 9.89904459154382, 2.868036080960632, 0.4966448094132082, -2216.857781787568, -57.038397408312825, -0.011879954153353245, 0.01583993887113766, 0, 0, 0.035641295279314186, 0, 68.25, null, 0],
    [54.721645604586975, 9.864794072911057, 3.780063507703748, 0.6610580439617258, -2216.755925286525, -57.54087130304365, -0.011879478218098484, 0.01583930429079798, 0, 0, 0.04752077349741267, 0, 68.25, null, 0],
    [53.40220857804284, 9.830244861463092, 4.670100317337796, 0.8248954583194441, -2216.6542045941496, -58.04267523258148, -0.011879003532165986, 0.015838671376221317, 0, 0, 0.05939977702957865, 0, 68.25, null, 0],
    [52.08283201879917, 9.795397355457013, 5.538147517651115, 0.9881520809103943, -2216.5526195293646, -58.54381009021328, -0.01187853009232527, 0.015838040123100364, 0, 0, 0.07127830712190392, 0, 68.25, null, 0],
  ], 'A2');
  assertRowsEqual(drive(R, body0,
    Array(4).fill({ throttle: -1, strafe: -0.5, turn: 0, boost: false, assistMode: 'newtonian' })), [
    [8.7, -0.5666666666666667, 0.145, -0.009444444444444445, -2184, -952, -0.012763228431709588, 0.01701763790894612, 0, 0, 0.012763228431709588, 0, Infinity, null, 0],
    [7.3999999999999995, -1.1333333333333333, 0.2683333333333333, -0.028333333333333335, -2184, -952, -0.012763228431709588, 0.01701763790894612, 0, 0, 0.025526456863419176, 0, Infinity, null, 0],
    [6.1, -1.7, 0.37, -0.05666666666666667, -2184, -952, -0.012763228431709588, 0.01701763790894612, 0, 0, 0.038289685295128766, 0, Infinity, null, 0],
    [4.8, -2.2666666666666666, 0.45, -0.09444444444444444, -2184, -952, -0.012763228431709588, 0.01701763790894612, 0, 0, 0.05105291372683835, 0, Infinity, null, 0],
  ], 'A2b');
});

test('reaction brake parity (brake limits), gravimetric parity, torch fuel parity', () => {
  assertRowsEqual(drive(R, { pos: { x: 0, z: 0 }, vel: { x: 80, z: -30 }, rot: 0.4, mass: 28, inertia: 90 },
    Array(6).fill({ throttle: 0, strafe: 0, turn: 0, boost: false, brake: true, assistMode: 'assisted' })), [
    [78.14814814814815, -29.305555555555557, 1.3024691358024691, -0.48842592592592593, -3111.1111111111113, 1166.6666666666667, -0.017800007802744856, 0.02373334373699314, 0, 0, 0.017800007802744856, 0, Infinity, null, 0],
    [76.3391632373114, -28.62718621399177, 2.5747885230909926, -0.9655456961591221, -3039.0946502057614, 1139.6604938271607, -0.017387970585088723, 0.0231839607801183, 0, 0, 0.03518797838783358, 0, Infinity, null, 0],
    [74.57205297718845, -27.964519866445663, 3.8176560727108, -1.4316210272665497, -2968.7452370065544, 1113.279463877458, -0.016985471265989448, 0.022647295021319264, 0, 0, 0.05217344965382303, 0, Infinity, null, 0],
    [72.84584804716094, -27.317193017685348, 5.031753540163482, -1.8869075775613056, -2900.024282446218, 1087.5091059173315, -0.016592289060758214, 0.022123052081010956, 0, 0, 0.06876573871458125, 0, Infinity, null, 0],
    [71.15960156458777, -26.684850586720408, 6.217746899573278, -2.331655087339979, -2832.8940907229253, 1062.3352840210973, -0.016208208295462885, 0.02161094439395051, 0, 0, 0.08497394701004413, 0, Infinity, null, 0],
    [69.5123885654075, -26.067145712027806, 7.376286708996736, -2.7661075158737756, -2767.3178386228583, 1037.744189483572, -0.015833018288623466, 0.021110691051497956, 0, 0, 0.10080696529866759, 0, Infinity, null, 0],
  ], 'A3');
  assertRowsEqual(drive(PROPULSION_PROFILES.drive_gravimetric_m,
    { pos: { x: 0, z: 0 }, vel: { x: 20, z: 5 }, rot: 0.3, mass: 80, inertia: 900 },
    Array(5).fill({ throttle: 0.7, strafe: -0.3, turn: 0.1, boost: true, assistMode: 'assisted' }),
    { particulateDensity: 1, dragCoefficient: 0.0005 }), [
    [21.51519124116687, 4.765092562025759, 0.3585865206861145, 0.07941820936709598, 7272.917957600975, -1127.5557022763562, -0.04596568753670159, 0.030665850725029108, -0.009166666666666667, 0.009166666666666667, 0.04596568753670159, 0, 223.6, null, 0],
    [23.030376072022708, 4.530185105290431, 0.7424261218864929, 0.15492129445526984, 7272.887188108014, -1127.5557923295783, -0.04596553557447472, 0.03066572408984004, -0.009166666666666667, 0.018333333333333333, 0.09193122311117631, 0, 223.6, null, 0],
    [24.54555401239393, 4.295277707333781, 1.151518688759725, 0.22650925624416618, 7272.854113781867, -1127.5555101919165, -0.045965371939039365, 0.030665587726977243, -0.009166666666666667, 0.0275, 0.13789659505021568, 0, 223.6, null, 0],
    [26.060724581736274, 4.060370448274291, 1.5858640984553296, 0.2941820970487377, 7272.818732843266, -1127.5548434855534, -0.045965196612122255, 0.030665441621212992, -0.009166666666666667, 0.03666666666666667, 0.18386179166233793, 0, 223.6, null, 0],
    [27.575887299270065, 3.825463410343532, 2.0454622201098305, 0.3579398205544633, 7272.781044162197, -1127.553782067644, -0.04596500958037, 0.030665285761419452, -0.009166666666666667, 0.04583333333333334, 0.22982680124270793, 0, 223.6, null, 0],
  ], 'B');
  assertRowsEqual(drive(PROPULSION_PROFILES.drive_torch_l, body0,
    Array(5).fill({ throttle: 1, strafe: 0.2, turn: -0.2, boost: true, assistMode: 'assisted' })), [
    [10.465, 0.04666666666666667, 0.17441666666666666, 0.0007777777777777778, 781.2, 78.4, -0.000333333333333333333, 0.016356754041611615, -0.008745378269019307, 0.008745378269019307, 0.0003333333333333333, 0, 400, null, 0],
    [10.93, 0.09331897435897436, 0.35658333333333336, 0.002333094017094017, 781.2, 78.37587692307693, -0.000333333333333333333, 0.01635670386480561, -0.008745352463804788, 0.017490730732824096, 0.0006666666666666666, 0, 400, null, 0],
    [11.395, 0.13995692749506905, 0.5465, 0.004665709475345168, 781.2, 78.35176126863907, -0.000333333333333333333, 0.01635665371871911, -0.008745326674388874, 0.026236057407212972, 0.001, 0, 400, null, 0],
    [11.86, 0.18658053049173723, 0.7441666666666666, 0.0077753849835407885, 781.2, 78.32765303440256, -0.0003333333333333333, 0.01635660360333339, -0.008745300900761933, 0.03498135830797491, 0.0013333333333333333, 0, 400, null, 0],
    [12.325, 0.23318978776440646, 0.9495833333333333, 0.011661881446280897, 781.2, 78.30355221808429, -0.0003333333333333333, 0.01635655351862976, -0.008745275142914352, 0.04372663345088926, 0.0016666666666666666, 0, 400, null, 0],
  ], 'C');
});

test('sail field+drag parity, rendezvous parity, orbit-drive (tow-coupled) parity', () => {
  assertRowsEqual(drive(PROPULSION_PROFILES.drive_field_sail_m, body0,
    Array(5).fill({ throttle: 1, strafe: 0.3, turn: 0, boost: true, assistMode: 'assisted' }),
    { particulateDensity: 1.5, dragCoefficient: 0.0008, fieldDirection: { x: 0.6, z: 0.8 }, fieldStrength: 1.2 }), [
    [10.077715238095237, 0.08416, 0.16796192063492063, 0.0014026666666666666, 130.5616, 141.3888, -0.0013333333333333333, 0.0004582150382900945, -0.0013333333333333333, 0.0013333333333333333, 0.0013333333333333333, 0, 255.75, null, 0],
    [10.158549359129182, 0.1724793941642222, 0.337271076620407, 0.004277323236070369, 135.8013233370266, 148.37658219589326, -0.0013333333333333333, 0.00047890659646934275, -0.0013333333333333333, 0.0026666666666666666, 0.0026666666666666666, 0, 255.75, null, 0],
    [10.242502303654005, 0.26495814245495625, 0.5079794483479738, 0.008693292276986307, 141.04094680170314, 155.36429712843318, -0.0013333333333333333, 0.0004996064976328311, -0.0013333333333333333, 0.004, 0.004, 0, 255.75, null, 0],
    [10.329574010357115, 0.36159620335334675, 0.680139015187259, 0.014719895666208753, 146.28046726122562, 162.35194230929602, -0.0013333333333333333, 0.0005203137041807532, -0.0013333333333333333, 0.005333333333333333, 0.005333333333333333, 0, 255.75, null, 0],
    [10.419764415984405, 0.4623935337657844, 0.8538017554536658, 0.02242645456230516, 151.51988145384797, 169.33951509289528, -0.0013333333333333333, 0.0005410273351392045, -0.0013333333333333333, 0.0066666666666666666, 0.0066666666666666666, 0, 255.75, null, 0],
  ], 'E');
  assertRowsEqual(drive(R, { pos: { x: 0, z: 0 }, vel: { x: 10, z: 5 }, rot: 0.1, mass: 28, inertia: 90 },
    Array(3).fill({ throttle: 0, strafe: 0, turn: 0, boost: false, assistMode: 'assisted', rendezvous: { velocity: { x: 50, z: -20 }, heading: 0.5 } }),
    { particulateDensity: 1, dragCoefficient: 0.0004 }), [
    [11.199973380143124, 4.249986690071562, 0.1866662230023854, 0.0708331115011927, 2015.9552786404497, -1260.022360679775, -0.012735734856217602, 0.016980979808290136, 0, 0, 0.012735734856217602, 0, Infinity, null, 0],
    [12.363942234219321, 3.522474967574289, 0.39273192690604075, 0.12954102762743086, 1955.4676748480108, -1222.219693795419, -0.012353616505706447, 0.016471488674275264, 0, 0, 0.02508935136192405, 0, Infinity, null, 0],
    [13.492986121964817, 2.8167899364788918, 0.6176150289387877, 0.17648752656874572, 1896.7937314124345, -1185.5508522402672, -0.011982956586292625, 0.015977275448390168, 0, 0, 0.03707230794821667, 0, Infinity, null, 0],
  ], 'F');
  assertRowsEqual(drive(R, { pos: { x: 100, z: 0 }, vel: { x: 0, z: 40 }, rot: 1.2, mass: 28, inertia: 90 },
    Array(4).fill({ throttle: 1, strafe: 0.1, turn: 0, boost: false, assistMode: 'assisted', orbitDrive: { tangent: 0.7, headingError: 0.2, radialSpeed: 10, direction: 1, yawCeiling: 1.5, radius: 200, orbitalYawRate: 0.2 } })), [
    [1.0904200789489005, 41.240954779723246, 100.01817366798248, 0.6873492463287207, 1831.905732634153, 2084.8040299350528, -0.014867675064559504, 0.019823566752746005, 0, 0, 0.014867675064559504, 0, Infinity, null, 0],
    [2.180840157897801, 42.48190955944649, 100.05452100394744, 1.3953810723194957, 1831.905732634153, 2084.8040299350528, -0.014867675064559504, 0.019823566752746005, 0, 0, 0.029735350129119008, 0, Infinity, null, 0],
    [3.271260236846701, 43.72286433916974, 100.10904200789489, 2.1240954779723245, 1831.905732634153, 2084.8040299350528, -0.014867675064559504, 0.019823566752746005, 0, 0, 0.04460302519367851, 0, Infinity, null, 0],
    [4.361680315795602, 44.963819118892985, 100.18173667982481, 2.8734924632872074, 1831.905732634153, 2084.8040299350528, -0.014867675064559504, 0.019823566752746005, 0, 0, 0.059470700258238016, 0, Infinity, null, 0],
  ], 'G');
});

test('pulse-plate parity: charge, fired impulse, autoFlip brake (manualInput scratch)', () => {
  const P = PROPULSION_PROFILES.drive_pulse_plate_m;
  assertRowsEqual(drive(P, body0, [
    ...Array(11).fill({ throttle: 0.5, strafe: 0.1, turn: 0, boost: true, assistMode: 'newtonian' }),
    { throttle: 0.5, strafe: 0.1, turn: 0, boost: true, boostReleased: true, assistMode: 'newtonian' },
  ]), [
    [10.258333333333333, 0.03, 0.17097222222222222, 0.0005, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.03333333333333333, 0.105, Infinity, null, 0],
    [10.516666666666666, 0.06, 0.34624999999999995, 0.0015, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.06666666666666667, 0.20999999999999996, Infinity, null, 0],
    [10.774999999999999, 0.09, 0.5258333333333333, 0.003, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.1, 0.31499999999999995, Infinity, null, 0],
    [11.033333333333331, 0.12, 0.7097222222222221, 0.005, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.13333333333333333, 0.41999999999999993, Infinity, null, 0],
    [11.291666666666664, 0.15, 0.8979166666666666, 0.0075, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.16666666666666666, 0.5249999999999999, Infinity, null, 0],
    [11.549999999999997, 0.18, 1.0904166666666666, 0.010499999999999999, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.19999999999999998, 0.6299999999999999, Infinity, null, 0],
    [11.80833333333333, 0.21, 1.287222222222222, 0.013999999999999999, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.2333333333333333, 0.7349999999999999, Infinity, null, 0],
    [12.066666666666663, 0.24, 1.488333333333333, 0.018, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.26666666666666666, 0.8399999999999999, Infinity, null, 0],
    [12.324999999999996, 0.27, 1.6937499999999996, 0.0225, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.3, 0.9449999999999998, Infinity, null, 0],
    [12.583333333333329, 0.30000000000000004, 1.9034722222222218, 0.0275, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.3333333333333333, 1.0499999999999998, Infinity, null, 0],
    [12.841666666666661, 0.33000000000000007, 2.1174999999999993, 0.033, 434, 50.4, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.36666666666666664, 1.1549999999999998, Infinity, null, 0],
    [13.099999999999994, 0.3600000000000001, 2.3358333333333325, 0.03900000000000001, 434, 50.4, -0.03333333333333333, 18.141666666666666, 0, 0, 0.39999999999999997, 19.26, Infinity, [981.5493807469956, 0], 0],
  ], 'D');
  assertRowsEqual(drive(P, { pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, rot: 0, mass: 100, inertia: 400 },
    Array(8).fill({ throttle: 0, strafe: 0, turn: 0, boost: false, brake: true, assistMode: 'assisted' })), [
    [59.61666666666667, 0, 0.9936111111111111, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.03333333333333333, 0.105, Infinity, null, 0],
    [59.233333333333334, 0, 1.9808333333333334, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.06666666666666667, 0.20999999999999996, Infinity, null, 0],
    [58.85, 0, 2.961666666666667, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.1, 0.31499999999999995, Infinity, null, 0],
    [58.46666666666667, 0, 3.9361111111111113, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.13333333333333333, 0.41999999999999993, Infinity, null, 0],
    [58.083333333333336, 0, 4.904166666666667, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.16666666666666666, 0.5249999999999999, Infinity, null, 0],
    [57.7, 0, 5.865833333333334, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.19999999999999998, 0.6299999999999999, Infinity, null, 0],
    [57.31666666666667, 0, 6.821111111111112, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.2333333333333333, 0.7349999999999999, Infinity, null, 0],
    [56.93333333333334, 0, 7.7700000000000005, 0, -2300, 0, -0.03333333333333333, 0.14166666666666666, 0, 0, 0.26666666666666666, 0.8399999999999999, Infinity, null, 0],
  ], 'D2');
});

// ---- invariant-derivation counts (fail on BEFORE, pass after) ----

function countedProfile() {
  const counts = {};
  const backing = { mainAccel: 100, reverseAccel: 78, strafeAccel: 68, combatSpeed: 195, boostSpeedMult: 2.0, boostAccelMult: 2.05, maxYawRate: 2.45 };
  const assistCounts = {};
  const assist = {
    settleTimeConstantS: 12, settleFloorAccel: 1.5, lateralKillFraction: 0.32, commandedAxisDamping: 0.07,
    stopHorizonS: 4.0, driftStopHorizonS: 8.5, governorResponseS: 0.30,
  };
  Object.defineProperty(assist, 'deadInput', { get() { assistCounts.deadInput = (assistCounts.deadInput || 0) + 1; return 0.025; } });
  Object.defineProperty(assist, 'deadSpeed', { get() { assistCounts.deadSpeed = (assistCounts.deadSpeed || 0) + 1; return 0.20; } });
  const profile = {
    schemaVersion: 1, id: 'drive_reaction_m', label: 'Counted', family: 'reaction', solverSpeedLimit: Infinity,
    travelCeiling: 438.75, maxSpeed: 320, precisionSpeed: 115, reverseMaxSpeed: 68.25,
    yawAccel: 8.8, yawBrake: 14, brakeAccel: 105, brakeStrafeAccel: 90,
    assist, resources: { energyPerAccel: 0.009, heatPerAccel: 0.012, boostHeatMult: 1.8, coolingPerS: 3.0 },
  };
  for (const k of Object.keys(backing)) {
    Object.defineProperty(profile, k, { get() { counts[k] = (counts[k] || 0) + 1; return backing[k]; } });
  }
  return { profile, counts, assistCounts, backing };
}

function countSolve(input) {
  const { profile, counts, assistCounts } = countedProfile();
  const runtime = createPropulsionRuntime(profile);
  for (const k of Object.keys(counts)) counts[k] = 0;
  assistCounts.deadInput = 0; assistCounts.deadSpeed = 0;
  const body = { pos: { x: 0, z: 0 }, vel: { x: 30, z: 10 }, rot: 0.2, angVel: 0, mass: 28, inertia: 90 };
  const r = stepPropulsion({ dt: DT, body, input, profile, runtime });
  const snap = {
    mainAccel: counts.mainAccel || 0, reverseAccel: counts.reverseAccel || 0,
    strafeAccel: counts.strafeAccel || 0, combatSpeed: counts.combatSpeed || 0,
    boostSpeedMult: counts.boostSpeedMult || 0, boostAccelMult: counts.boostAccelMult || 0,
    maxYawRate: counts.maxYawRate || 0,
    deadInput: assistCounts.deadInput || 0, deadSpeed: assistCounts.deadSpeed || 0,
  };
  return { snap, force: [r.force.x, r.force.z], maxSpeed: r.maxSpeed };
}

test('invariant derivations are read once per reaction solve (before: 2-8x)', () => {
  const c1 = countSolve({ throttle: 1, strafe: 0.3, turn: 0.2, boost: false, assistMode: 'assisted', velocityVectoring: true });
  assert.deepEqual(c1.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 1, boostAccelMult: 0, maxYawRate: 1, deadInput: 1, deadSpeed: 1 });
  assert.ok(c1.force[0] === 2200.7765351351136 && c1.force[1] === 2351.0186259836223 && c1.maxSpeed === 195, 'C1 values');

  const c2 = countSolve({ throttle: 1, strafe: 0.3, turn: 0.2, boost: true, assistMode: 'assisted', velocityVectoring: true });
  assert.deepEqual(c2.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 1, boostAccelMult: 1, maxYawRate: 1, deadInput: 1, deadSpeed: 1 });
  assert.ok(c2.force[0] === 5065.081250266308 && c2.force[1] === 2982.3674730218795 && c2.maxSpeed === 390, 'C2 values');

  const c3 = countSolve({ throttle: 0, strafe: 0, turn: 0, boost: false, brake: true, assistMode: 'assisted' });
  assert.deepEqual(c3.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 0, boostAccelMult: 0, maxYawRate: 1, deadInput: 1, deadSpeed: 1 });
  assert.ok(c3.force[0] === -1166.6666666666667 && c3.force[1] === -388.8888888888889 && c3.maxSpeed === Infinity, 'C3 values');

  const c4 = countSolve({ throttle: -1, strafe: 0.2, turn: 0, boost: false, assistMode: 'assisted', manualReverse: true });
  assert.deepEqual(c4.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 0, boostAccelMult: 0, maxYawRate: 1, deadInput: 1, deadSpeed: 1 });
  assert.ok(c4.force[0] === -2214.4095523396772 && c4.force[1] === -69.11589244573048 && c4.maxSpeed === 68.25, 'C4 values');

  const c5 = countSolve({ throttle: 1, strafe: 0, turn: 0, boost: true, assistMode: 'newtonian' });
  assert.deepEqual(c5.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 1, boostAccelMult: 1, maxYawRate: 0, deadInput: 1, deadSpeed: 0 });
  assert.ok(c5.force[0] === 5625.582156808727 && c5.force[1] === 1140.3619587636513, 'C5 values');

  const c6 = countSolve({ throttle: 1, strafe: 0.2, turn: 0, boost: false, assistMode: 'drift' });
  assert.deepEqual(c6.snap, { mainAccel: 1, reverseAccel: 1, strafeAccel: 1, combatSpeed: 1, boostSpeedMult: 0, boostAccelMult: 0, maxYawRate: 1, deadInput: 1, deadSpeed: 1 });
  assert.ok(c6.force[0] === 2669.131333980041 && c6.force[1] === 926.5324796771747, 'C6 values');
});

test('fit change between solves is re-read (no stale per-solve context)', () => {
  const { profile, backing } = countedProfile();
  const body = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, mass: 28, inertia: 90 };
  let r = stepPropulsion({ dt: DT, body, input: { throttle: 1, assistMode: 'newtonian' }, profile, runtime: createPropulsionRuntime(profile) });
  assert.ok(r.force.x === 2800 && r.force.z === 0, `main100 force ${r.force.x}`);
  backing.mainAccel = 50;
  r = stepPropulsion({ dt: DT, body, input: { throttle: 1, assistMode: 'newtonian' }, profile, runtime: createPropulsionRuntime(profile) });
  assert.ok(r.force.x === 1400 && r.force.z === 0, `main50 force ${r.force.x}`);
  backing.combatSpeed = 100;
  r = stepPropulsion({ dt: DT, body, input: { throttle: 1, assistMode: 'assisted' }, profile, runtime: createPropulsionRuntime(profile) });
  assert.ok(r.maxSpeed === 100 && r.force.x === 1400, `combat100 maxSpeed ${r.maxSpeed} force ${r.force.x}`);
});

test('returned escaping vectors stay fresh: mutating a result cannot poison the next solve', () => {
  const body = { pos: { x: 0, z: 0 }, vel: { x: 30, z: 10 }, rot: 0.2, angVel: 0, mass: 28, inertia: 90 };
  const input = { throttle: 1, strafe: 0.3, turn: 0.2, boost: true, assistMode: 'assisted', velocityVectoring: true };
  const runtime0 = createPropulsionRuntime(R);
  const r1 = stepPropulsion({ dt: DT, body, input, profile: R, runtime: runtime0 });
  assert.ok(r1.telemetry.governor.cap === 390, 'governor cap literal');
  assert.ok(r1.telemetry.vectoring.ax === -16.02607570087976 && r1.telemetry.vectoring.az === 46.09367542237759, 'vectoring literal');
  r1.force.x = 9999; r1.telemetry.acceleration.x = 9999;
  r1.telemetry.governor.cap = 9999; r1.telemetry.vectoring.ax = 9999; r1.runtime.heat = 9999;
  const r2 = stepPropulsion({ dt: DT, body, input, profile: R, runtime: runtime0 });
  assert.ok(r2.force.x === 5065.081250266308 && r2.force.z === 2982.3674730218795, 'force unaffected by mutation');
  assert.ok(r2.telemetry.acceleration.x === 180.89575893808245 && r2.telemetry.acceleration.z === 106.5131240364957, 'accel telemetry unaffected');
  assert.ok(r2.telemetry.governor.cap === 390, 'governor recomputed fresh');
  assert.ok(r2.telemetry.vectoring.ax === -16.02607570087976, 'vectoring recomputed fresh');
  assert.notEqual(r2.telemetry.governor, r1.telemetry.governor, 'governor record is not scratch-aliased');
  assert.notEqual(r2.telemetry.vectoring, r1.telemetry.vectoring, 'vectoring record is not scratch-aliased');
  assert.notEqual(r2.force, r1.force, 'force object is not scratch-aliased');

  const gBody = { pos: { x: 0, z: 0 }, vel: { x: 20, z: 5 }, rot: 0.3, angVel: 0, mass: 80, inertia: 900 };
  const gInput = { throttle: 0.7, strafe: -0.3, turn: 0, boost: false, assistMode: 'assisted' };
  const G = PROPULSION_PROFILES.drive_gravimetric_m;
  const g1 = stepPropulsion({ dt: DT, body: gBody, input: gInput, profile: G, runtime: createPropulsionRuntime(G) });
  assert.ok(g1.telemetry.targetVelocity.x === 113.60874065794889 && g1.telemetry.targetVelocity.z === -11.960520311211614, 'grav targetVelocity literal');
  g1.telemetry.targetVelocity.x = 9999; g1.telemetry.velocityError.x = 9999;
  const g2 = stepPropulsion({ dt: DT, body: gBody, input: gInput, profile: G, runtime: createPropulsionRuntime(G) });
  assert.ok(g2.telemetry.targetVelocity.x === 113.60874065794889 && g2.telemetry.velocityError.x === 93.60874065794889, 'grav telemetry fresh per solve');
  assert.notEqual(g2.telemetry.targetVelocity, g1.telemetry.targetVelocity, 'targetVelocity not scratch-aliased');

  const S = PROPULSION_PROFILES.drive_field_sail_m;
  const s1 = stepPropulsion({ dt: DT, body, input: { throttle: 1, assistMode: 'assisted' }, profile: S, runtime: createPropulsionRuntime(S), environment: { fieldDirection: { x: 0.6, z: 0.8 }, fieldStrength: 1 } });
  assert.ok(s1.telemetry.fieldDirection.x === 0.6 && s1.telemetry.fieldDirection.z === 0.8, 'sail fieldDirection literal');
  s1.telemetry.fieldDirection.x = 9999;
  const s2 = stepPropulsion({ dt: DT, body, input: { throttle: 1, assistMode: 'assisted' }, profile: S, runtime: createPropulsionRuntime(S), environment: { fieldDirection: { x: 0.6, z: 0.8 }, fieldStrength: 1 } });
  assert.ok(s2.telemetry.fieldDirection.x === 0.6, 'sail fieldDirection fresh per solve');
  assert.notEqual(s2.telemetry.fieldDirection, s1.telemetry.fieldDirection, 'fieldDirection not scratch-aliased');
});

// ---- flightV3 route: boost shaping coalesce + tow anchoredOrbit direct write ----

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 4294967296; };
}
function craft(id) {
  return {
    id, type: 'ship', alive: true, isPlayer: true, pos: { x: 3, z: 5 }, vel: { x: 40, z: 0 }, rot: 0, angVel: 0, mass: 28, radius: 12,
    physicsBody: {
      schemaVersion: 1, mass: 28, inertiaY: 90, radius: 12, dynamic: true, revision: 1,
      thrusters: [
        { id: 'drive-port', forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8, health: 1 },
        { id: 'drive-starboard', forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8, health: 1 },
        { id: 'rcs-port', forward: 0.35, reverse: 0.55, strafe: 1, yaw: 1, health: 1 },
        { id: 'rcs-starboard', forward: 0.35, reverse: 0.55, strafe: 1, yaw: 1, health: 1 },
      ],
    },
    flightModel: { inertia: 90 }, flags: {}, data: { combatProfileId: 'combat_profile_standard_ship', derived: { marker: 'kept' } },
    boost: { energy: 40, max: 40, drainRate: 40, regenRate: 18, dashImpulse: 0, dashCost: 28, dashCd: 3, dashCdT: 0 },
  };
}
function flightState(entity, tether, extraEntities = []) {
  const state = {
    seed: 4242, tick: 60, simTime: 1, rng: rngFrom(4242), mode: 'flight', playerId: entity.id, player: { tether },
    entities: new Map([[entity.id, entity], ...extraEntities.map(e => [e.id, e])]),
    entityList: [entity, ...extraEntities],
    input: { moveX: 0, moveZ: 1, turnIntent: 0, boost: false, brake: false, assistMode: 'newtonian' },
    settings: {
      gameplay: { physicsBackend: 'rapier-dynamic', velocityVectoring: false, orbitAssistStrength: 'off' },
      controls: { flightMode: 'newtonian' },
    },
    combat: { entities: {} },
  };
  ensureCombatState(state);
  return state;
}
function bootFlight(entity, state) {
  const flight = Object.create(flightV3);
  flight.init({ state, bus: createBus() });
  return flight;
}

test('flightV3 boost shaping (overshoot + burner + lumen) values unchanged, one spread', () => {
  const e = craft(31);
  e.boost._overshootUntil = 999; e.boost.topSpeedPct = 0.5;
  e.flags.lumenCharged = true; e.flags.lumenChargeUntil = 999;
  const st = flightState(e, { active: false, targetId: null, load: 0, attachmentId: null });
  ensureCombatant(st, e, createCombatCatalog());
  const flight = bootFlight(e, st);
  flight._prevBoost = true;
  flight._stepCraft(e, { throttle: 1, strafe: 0, turn: 0, boost: true, brake: false, assistMode: 'newtonian' }, SIM_DT, st, true);
  const cmd = consumePhysicsCommand(e);
  assert.ok(cmd.control.force.x === 8911.35 && cmd.control.force.z === 0, `FV1 force ${cmd.control.force.x},${cmd.control.force.z}`);
  assert.ok(cmd.control.maxSpeed === Infinity, `FV1 maxSpeed ${cmd.control.maxSpeed}`);

  const e2 = craft(33);
  e2.boost._overshootUntil = 999; e2.boost.topSpeedPct = 0.5;
  e2.flags.lumenCharged = true; e2.flags.lumenChargeUntil = 999;
  const st2 = flightState(e2, { active: false, targetId: null, load: 0, attachmentId: null });
  ensureCombatant(st2, e2, createCombatCatalog());
  const flight2 = bootFlight(e2, st2);
  flight2._prevBoost = true;
  flight2._stepCraft(e2, { throttle: 1, strafe: 0, turn: 0, boost: true, brake: false, assistMode: 'assisted' }, SIM_DT, st2, true);
  const cmd2 = consumePhysicsCommand(e2);
  assert.ok(cmd2.control.force.x === 8911.35 && cmd2.control.force.z === 0, `FV1b force ${cmd2.control.force.x}`);
  assert.ok(cmd2.control.maxSpeed === 731.25, `FV1b maxSpeed (195*2*1.5*1.25) ${cmd2.control.maxSpeed}`);
});

test('flightV3 tow to a heavy anchor: anchoredOrbit + unvectored direct writes keep values', () => {
  const e = craft(32); e.vel = { x: 0, z: 50 }; e.rot = 0;
  const anchor = { id: 99, type: 'ship', alive: true, pos: { x: 100, z: 5 }, vel: { x: 0, z: 0 }, rot: 0, mass: 300, physicsBody: { mass: 300, dynamic: true } };
  const st = flightState(e, { active: true, targetId: 99, load: 0.5, attachmentId: 'tow-x' }, [anchor]);
  ensureCombatant(st, e, createCombatCatalog());
  const flight = bootFlight(e, st);
  flight._stepCraft(e, { throttle: 1, strafe: 0.2, turn: 1, boost: false, brake: false, assistMode: 'assisted' }, SIM_DT, st, true);
  const cmd = consumePhysicsCommand(e);
  assert.ok(cmd.control.force.x === 3219.9999999999995 && cmd.control.force.z === 325.91999999999996,
    `FV2 force ${cmd.control.force.x},${cmd.control.force.z}`);
  assert.ok(cmd.control.torque.y === 1584.0000000000002, `FV2 torqueY ${cmd.control.torque.y}`);
  assert.ok(cmd.control.maxSpeed === 195, `FV2 maxSpeed ${cmd.control.maxSpeed}`);
});
