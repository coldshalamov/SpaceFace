// Span loads ride in the same 4.7 m bays, beneath the defence mount.
// The cargo is part of the moving core. Leave its spine lights and frame
// locks exposed, including the open starboard slot on the Reach cutter.
const sides = [-1, 1];
const core = name => 'MOTION_HULL_CORE_' + name;

// Port reefer boxes. A long raised condenser with a shut-off on the
// outboard side. Alternating ladder ends match the two loading directions.
function reefer(get, level) {
  const casework = get(core('Mechanical')), slats = get(core('MechanicalDark'));
  const line = get(core('Hull')), blue = get(core('Livery'));
  for (const x of [-4.7, 0, 4.7]) for (const s of sides) {
    const z = 2.15 * s, end = x + 1.51 * s;
    // Keep the slope at distance. The four small corner cuts disappear first.
    const bevel = level < 2;
    casework.section(1, [x,0,z], [
      [1.42,1.09,1.87,bevel ? .31 : 0], [1.78,.81,1.62,bevel ? .23 : 0],
    ]);
    if (level === 2) continue;
    slats.box([x,1.78,z],[2.44,.055,1.17]);
    line.beam([x-1.69,1.49,3.27*s],[x+1.69,1.49,3.27*s],.105,1,5);
    blue.box([end,1.71,z],[.32,.29,1.18]);
    if (level === 0) {
      for (const i of [-1,0,1]) casework.box([x+i*.55,1.825,z],[.16,.074,1.22]);
      line.box([end,1.85,z+.37*s],[.26,.09,.28]);
      casework.box([end,.37,3.7*s],[.42,2.21,.22]);
      line.box([end,.86,3.82*s],[.32,.51,.10]);
    }
  }
}

// DMC. Two hoppers stay open in the middle. The full bins carry sliding
// steel shutters, with ochre compression hoops terminating at their knees.
function quarry(get, level) {
  const steel = get(core('Mechanical')), paint = get(core('Hull'));
  const rust = [.69,.28,.095], ochre = [1,.55,.14];
  for (const s of sides) {
    if (level < 2) {
      for (const edge of sides) {
        paint.beam([edge*1.8,1.43,3.41*s],[edge*1.47,-.73,3.72*s],.17,ochre,5);
      }
    }
    for (const x of [-4.7,4.7]) {
      const z = 2.15*s;
      if (level === 2) {
        // At lane distance the two turns of a hoop occupy the same pixel.
        // Keep the paired ochre bars and the gap over the open centre bays.
        paint.box([x,1.21,z],[3.94,.74,2.84],rust);
        for (const i of sides) paint.box([x+i*1.15,1.62,z],[.4,.35,2.83],ochre);
        continue;
      }
      paint.section(0,[x,1.21,z],[
        [-1.97,.37,1.42,.21,rust], [1.97,.37,1.42,.21,rust],
      ]);
      for (const i of sides) {
        const at = x+i*1.15;
        paint.beam([at,1.65,.85*s],[at,1.65,3.25*s],.215,ochre,5);
        paint.beam([at,1.65,3.24*s],[at,1.09,3.78*s],.215,ochre,5);
        steel.box([at,.10,3.78*s],[.41,2.08,.33],.81);
      }
      steel.box([x,1.58,z],[1.67,.08,2.11],.45);
      if (level === 0) for (let j=-2;j<=2;j++) {
        steel.box([x+j*.3,1.63,z],[.09,.05,2.04],1);
      }
    }
  }
}

// MTS. The two paired vaults keep their gold liens and tilted seals.
// Twin mirrored lock drums sit on the manifest between them.
function bonded(get,level) {
  const steel = get(core('Mechanical')), paint = get(core('Hull'));
  for (const s of sides) {
    const z = 2.12*s;
    const sidesAround = [12,8,6][level];
    steel.radial(1,[0,0,z],[[1.42,1.49],[1.71,1.32]],sidesAround,.38);
    paint.radial(1,[0,0,z],[[1.68,1.13],[1.87,1.03]],sidesAround,[1,.61,.09]);
    if (level === 2) continue;
    steel.radial(1,[0,0,z],[[1.84,.84],[1.92,.77]],8,.24);
    paint.radial(1,[0,0,z],[[1.89,.32],[2.06,.28]],6,.84);
    for (let j=0;j<3;j++) {
      const a = j*2*Math.PI/3+.45;
      paint.beam([0,1.95,z],[.89*Math.cos(a),1.95,z+s*.89*Math.sin(a)],.112,[1,.62,.16],5);
    }
    for (const x of [-4.7,4.7]) {
      steel.section(2,[x,0,3.54*s],[[-.35,1.09,.73,.31],[.35,1.09,.73,.31]],.53);
      if (level === 0) paint.radial(2,[x,0,3.89*s],[[-.07,.39],[.07,.39]],8,[.95,.57,.08]);
    }
  }
}

// Reach. Prison-red bins lashed into the carrier with offset forked
// brackets. One stripped bay stays empty right through to the stars.
function breach(get,level) {
  const iron = get(core('Mechanical')), paint = get(core('Hull'));
  for (const s of sides) for (const x of [-4.7,0,4.7]) {
    if (s === 1 && x === 0) continue;
    const red = [.42,.09,.105], oxide = [.26,.085,.12];
    const heel = [x-1.72,1.55,.87*s], toe = [x+1.35,1.56,3.44*s];
    const winch = [x+.46,1.61,2.65*s];
    paint.beam(heel,toe,.152,red,level === 2 ? 4 : 5);
    if (level === 2) continue;
    iron.beam(winch,[x-.93,1.54,3.6*s],.14,.79,5);
    iron.beam([x-.94,1.51,3.57*s],[x-1.48,-1.12,3.76*s],.18,.72,5);
    paint.beam(toe,[x+1.93,-.62,3.82*s],.19,oxide,5);
    iron.radial(1,[x+.46,0,2.65*s],[[1.44,.49],[1.79,.44]],7,.66);
    if (level === 0) {
      paint.radial(1,[x+.46,0,2.65*s],[[1.76,.24],[1.88,.19]],6,[.91,.59,.46]);
      iron.beam([x-1.55,1.53,.97*s],[x+.19,1.53,1.05*s],.095,.86,4);
      paint.beam([x-1.52,1.57,1.03*s],[x-1.12,1.59,1.36*s],.225,oxide,5);
    }
  }
}

export const spanCargo = [
  ['SF_WHOLESHIP_HELIOS_SPAN', reefer],
  ['SF_WHOLESHIP_HELIOS_SPAN_DMC', quarry],
  ['SF_WHOLESHIP_HELIOS_SPAN_MTS', bonded],
  ['SF_WHOLESHIP_HELIOS_SPAN_REACH', breach],
];
