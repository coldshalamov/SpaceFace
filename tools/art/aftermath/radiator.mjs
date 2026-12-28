import { HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL, VOID, CAUTION, CHALK, NO13 } from './paint.mjs';

// The panel comes away with both coolant headers. A strike peeled the
// last bank off its mounts, leaving the feed tubes hanging in the gap.
export function radiator({beam, plate}) {
  const skin = {cut:.3, edge:STEEL};
  for (const side of [-1,1]) {
    const z = side * 1.96;
    beam(STEEL, [-12,0,z], [side > 0 ? 11.08 : 11.8,0,z], .4,.45,
      {cut:.56, edge:OXIDE, cap:VOID});
    for (const x of [-10.62,-6.46,-2.3,1.86,6.02,10.18]) {
      plate(HULL, [x,0,z], .52,.68,.54, skin);
    }
  }
  // Broad vanes leave light between the banks and read from either side.
  for (let bank=0; bank<5; bank++) {
    const x = -8.54 + 4.16 * bank;
    const broken = bank===4;
    plate(ENAMEL, [x-2.08,0,0], .32,.54,3.92, skin);
    for (let i=0; i<6; i++) {
      const u=x-1.62+.65*i;
      if (broken && i===3) continue;
      const end = broken ? [1.92,1.13,.22,0,-.61,-.27][i] : 1.92;
      const twist = broken ? .07*i : 0;
      beam(broken ? OXIDE : VENT, [u,0,-1.89], [u+twist*.34,twist,end],
        .57,.23, {edge:STEEL,cut:.25,cap:broken ? CHALK : HULL});
    }
    if (!broken) {
      plate(STEEL, [x,0,0], 3.91,.34,.23);
      plate(bank===1 ? LIFT : HULL, [x,0,-1.52], 3.9,.31,.35);
    }
  }
  // Clamp housing and shear flange at the surviving end.
  plate(HULL, [-11.2,0,0], 1.34,.9,4.36, skin);
  plate(LIFT, [-10.87,0,0], .54,1.14,4.1, skin);
  for (const side of [-1,1]) {
    plate(CAUTION, [-11.52,side*.46,0], .53,.05,3.64);
    plate(NO13, [-6.46,side*.29,0], .84,.09,1.48);
    beam(OXIDE,[10.18,0,side*1.98],[10.63,side*.39,side*.53],.3,.22,
      {endWidth:.12,cap:STEEL});
    beam(STEEL,[8.22,0,1.97],[8.85,side*.32,1.02],.13,.13);
  }
}
