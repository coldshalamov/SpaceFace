import { Color } from 'three';
import { SWARM_RANK_TRAITS, SWARM_RANK_SHIELD_ID, SWARM_RANK_PLATING_ID,
  SWARM_RANK_RAPID_ID, SWARM_RANK_KNOCK_ID, SWARM_CHAIN_REACTOR_ID } from '../../data/swarmRanks.js';
import { saddle, duct, guard, yoke, lance, prism } from './pilotPylon.generated.js';

// The pins are physical evidence of a build. A Bank Shot bought in a
// shipyard carries the same returning vane as a Bounce card in the ring.
const FORK = 1, PIERCE = 2, BANK = 4, SHIELD = 8, DRIVE = 16, FIRE = 32, ARC = 64;
const channel = {
  mod_twin_mount: FORK, mod_twin_mount_mk1: FORK, mod_forked_core: FORK, mod_herald_fan: FORK,
  mod_bank_shot: BANK, mod_smart_bank: BANK, mod_bank_relay: BANK | ARC,
  mod_piercing_core: PIERCE, mod_relay_arc: ARC, mod_ion_payload: ARC, mod_incendiary_payload: FIRE,
  mod_afterburner_m: DRIVE, mod_shield_liner_s: SHIELD, mod_shield_booster_s: SHIELD,
  mod_shield_capacitor_m: SHIELD, mod_shield_aegis_l: SHIELD, mod_shield_hardener_m: SHIELD,
  [SWARM_RANK_SHIELD_ID]: SHIELD, [SWARM_RANK_PLATING_ID]: SHIELD, [SWARM_RANK_RAPID_ID]: DRIVE,
  [SWARM_RANK_KNOCK_ID]: PIERCE, [SWARM_CHAIN_REACTOR_ID]: ARC,
};

export function pilotPylonFit(fittings, nodes) {
  let fit = 0;
  for (let i = 0; i < (fittings?.length || 0); ++i) {
    const f = fittings[i];
    fit |= channel[f?.baseId ?? f?.defId ?? f] || 0;
  }
  for (let i = 0; i < (nodes?.length || 0); ++i) {
    const id = nodes[i];
    fit |= channel[SWARM_RANK_TRAITS[id] || id] || 0;
  }
  return fit;
}

// Surveyed from the flight packages, in thousandths of a hull radius.
// Position the heel on steel, leaving loading spines, probes, tugs' ropes,
// thrower jaws and the sight line down each actual barrel clear.
//                  station, height, half beam, scale, dihedral
const shoulders = {
  ship_kestrel:   [-172,  63, 377, 1.07, .24],
  ship_wasp:      [-194,  51, 340,  .99, .31],
  ship_mule:      [-176,  84, 316, 1.14, .12],
  ship_saucer:    [-265,  56, 693,  .79, .23],
  ship_drifter:   [-124,  80, 274,  .93, .26],
  ship_hornet:    [ -89,  43, 212,  .93, .34],
  ship_ironback:  [ -51, 118, 228,  .87, .17],
  ship_hawser:    [  44,  79, 176,  .77, .19],
  ship_bastion:   [-273,  16, 246,  .88, .26],
  ship_atlas:     [ 166, 117, 229,  .82, .17],
  ship_ranger:    [-287,  41, 298,  .91, .31],
  ship_warden:    [-327,  58, 206,  .76, .20],
  ship_colossus:  [ -84,  80, 201,  .73, .16],
  ship_leviathan: [-296,  24, 343,  .76, .22],
  ship_pelican:   [-291,  43, 262,  .91, .23],
};

const COAL = 0x111e29, DARK = 0x314251, EDGE = 0x718794, PORCELAIN = 0xcebca1;
const copper = 0x9a522c, lemon = 0xffbd32, ice = 0x39d5ff, arc = 0xad6cff, core = 0xffebba;
// A shipyard sprays the closed jackets to match the customer's hull.
// The exposed bus, warm return and machined edges are common spares.
const jacket = {
  ship_wasp: 0x304760, ship_kestrel: 0x1f5962, ship_mule: 0xb66a26, ship_drifter: 0x884231,
  ship_hornet: 0xb37b23, ship_bastion: 0x64514a, ship_hawser: 0x996629, ship_ironback: 0x635445,
  ship_pelican: 0xb25437, ship_ranger: 0x315137, ship_warden: 0x343f5a, ship_atlas: 0x994226,
  ship_colossus: 0x383e4a, ship_leviathan: 0x422c58, ship_saucer: 0x267995,
};
const sideFalloff = [.34, .34, 1, 1], railFalloff = [.5, .5, 1, 1], lip = [.54, .54, 1.12, 1.12];

// Append to the existing metal and luminous glass draws. All construction
// is at assembly or card change. No per-frame transform or extra light.
export function stampPilotPylons(body, lamps, id, fit) {
  const at = shoulders[id];
  if (!at || !fit) return;
  const [dock, y, beam, scale, slope] = at;
  const k = .001 * scale;
  const paint = jacket[id] || DARK;
  const finish = [new Color(), new Color(), new Color(COAL), new Color(0x9ca7a6)];
  for (const sign of [-1, 1]) {
    // Plates on the far side have the opposite winding. The outboard
    // return blade turns up at its tip to catch the rack light in chase.
    function casting({ vertices: v, indices }, coat, rim, lift = 0) {
      const base = body.positions.length / 3;
      finish[0].setHex(coat);
      finish[1].setHex(rim);
      for (let i = 0; i < v.length; i += 4) {
        const x = v[i], z = -v[i + 2], packed = v[i + 3];
        const c = finish[packed & 3], ao = (packed >> 2) / 255;
        body.positions.push(dock * .001 + k * x,
          y * .001 + k * (v[i + 1] + slope * z + lift * Math.max(0, -x - 186)),
          sign * (beam * .001 + k * z));
        body.colors.push(c.r * ao, c.g * ao, c.b * ao);
      }
      for (let i = 0; i < indices.length; i += 3) body.indices.push(base + indices[i],
        base + indices[i + (sign < 0 ? 1 : 2)], base + indices[i + (sign < 0 ? 2 : 1)]);
    }
    const pos = (x, h, z) => [dock * .001 + k * x, y * .001 + k * (h + slope * z), sign * (beam * .001 + k * z)];
    // A conductor has a dorsal strip and a visible aft return. End the
    // luminous glass inside an unlit ferrule, including on the underside.
    function bar(x0, x1, z0, z1, foot, height, coat, edge, light, power = 2.1) {
      const a = pos(x0, foot, z0), b = pos(x0, foot, z1);
      const c = pos(x1, foot, z1), d = pos(x1, foot, z0);
      const A = pos(x0, height, z0), B = pos(x0, height, z1);
      const C = pos(x1, height, z1), D = pos(x1, height, z0);
      // Reverse winding by exchanging the end pairs. Keep the dark root
      // on the inside on both wings, including the vertical return face.
      const face = (s, p, hex, gain, tint) =>
        s.face(sign > 0 ? p : [p[1], p[0], p[3], p[2]], hex, gain, tint);
      face(body, [A, B, C, D], coat, 1, lip);
      face(body, [a, b, B, A], edge, 1, sideFalloff);
      face(body, [b, c, C, B], edge, .86, sideFalloff);
      face(body, [c, d, D, C], edge, 1, sideFalloff);
      face(body, [d, a, A, D], edge, .7, sideFalloff);
      face(body, [d, c, b, a], DARK, .46);
      if (!light) return;
      const end = x1 - (x1 - x0) * .12;
      const inset = (z1 - z0) * .28;
      const l = z0 + inset, r = z1 - inset, h = height + 1;
      face(lamps, [pos(x0, h, l), pos(x0, h, r), pos(end, h, r), pos(end, h, l)], light, power, railFalloff);
      const aft = x0 - 1, low = foot + (height - foot) * .26;
      face(lamps, [pos(aft, low, l), pos(aft, low, r), pos(aft, h, r), pos(aft, h, l)], light, power);
    }
    const hue = fit & FIRE ? 0xff6a21 : fit & ARC ? arc : fit & SHIELD ? ice : lemon;
    casting(saddle, 0x55616c, DARK);
    bar(-100, 121, -42, 25, -59, 16, 0x526577, COAL);
    bar(-179, -33, 180, 234, -12, 13, COAL, DARK);
    if (fit & SHIELD) {
      casting(guard, paint, DARK);
      bar(-157, 39, -25, 8, 17, 58, COAL, EDGE, ice);
      bar(-217, -166, -35, 18, 54, 83, EDGE, DARK);
      bar(-200, -183, -34, 16, 74, 88, PORCELAIN, DARK);
    }
    if (fit & (DRIVE | ARC | FIRE)) {
      casting(duct, 0x844425, DARK);
      bar(-317, -126, 63, 113, 8, 30, COAL, 0x593b36, hue, 3.1);
      for (let i = 0; i < 3; ++i) bar(-280 + i * 42, -265 + i * 42, 39, 132, 28, 72 - i * 9, EDGE, DARK);
    }
    if (fit & FORK) {
      casting(yoke, 0x495967, 0x483c33);
      bar(-155, 215, 209, 235, 26, 63, COAL, DARK, lemon, 3);
      bar(-183, -25, 174, 198, 21, 72, copper, COAL, core);
      bar(54, 100, 175, 265, 8, 68, paint, COAL);
      bar(86, 100, 180, 263, 65, 70, PORCELAIN, EDGE);
      bar(-130, -105, 205, 271, 50, 70, copper, DARK);
    }
    if (fit & PIERCE) {
      casting(lance, 0x384859, DARK);
      bar(-68, 160, 90, 134, -5, 37, DARK, COAL, ice);
      bar(53, 394, 106, 133, 35, 53, COAL, EDGE, ice, 3.7);
      bar(126, 154, 78, 153, 10, 63, 0x947048, DARK);
    }
    if (fit & BANK) {
      casting(prism, 0x51377f, 0x665192, .53);
      const line = [[-342, 74, 319], [-333, 69, 337], [-201, .9, 292], [-201, -1, 263]];
      // The underside of the bent glass is visible from aft.
      const strip = line.map(p => pos(...p));
      lamps.face(strip, arc, 3.6);
      lamps.face(strip.reverse(), arc, 2.7);
      bar(-202, -144, 187, 235, -38, 13, 0x6871a2, COAL, arc);
    }
  }
}
