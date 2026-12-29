// src/data/holdfast.js — HOLDFAST / AN-1, the ice-anchor holding the rift
// (W-SHIFT row 506, 03 §4.3). Haumea Rift's fissure is the machine and the
// landmark — "the shift left mid-bite and the fissure kept the tools." An
// ice-anchor robot still stands the lip with four empty clamps and one verb:
// holding. Tow a drifting ice spire into a clamp and the seat drops the crack's
// run; seat all four before the crack tops out and the rift holds — and the
// robot pays one weighed Measure Engine fragment, because AN-1 is Line kin and
// a held rift IS a weighing (06: HOLDFAST is one of the three members that
// unlock a Line Class trial). The crack never stops trying — a topped-out run
// shakes a seated spire loose and the holding resumes, because that is the job.
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

export const HOLDFAST = Object.freeze({
  sectorId: 'sector_haumea_rift',
  // The anchor post on the fissure lip, near the Seam-Light's still-burning
  // worklight (station_haumea_rift 420,-780; the lip's poi reads 0,180).
  // Authored in the sector's own coordinates, placed in the world here.
  post: Object.freeze(sectorLocalToGlobalForSector({ x: -140, z: 300 }, 'sector_haumea_rift')),
  // Work west, clear of the Glass Harp's three resonators and the Cracker.
  clampCount: 4,
  clampBearing: Math.PI,
  clampSpacing: 140,
  // A spire parked inside a socket seats; a spire still screaming through is
  // mid-throw, not an anchor. A seated spire is anchored to the RIFT at its
  // recorded seat — drag it past the slip band and the clamp lets go.
  seatRadius: 46,
  seatSpeed: 25,
  slipBand: 1.6,            // × seatRadius — the wobble a clamp tolerates
  // Braking teeth will bite an inbound cut. A boost throw can outrun them.
  catchReach: 112,
  catchSpeed: 180,
  // The crack: a meter that climbs on sim time. Each seated spire knocks it
  // back; topping it out runs the crack and shakes the lowest seat loose.
  crackRate: 1.6,          // per sim second — the lip gives ~60 s of slack
  crackMax: 100,
  crackSeatDrop: 30,
  crackRunFloor: 55,
  // Loose ice on alternating banks. The next tow is a half-turn off the
  // previous release. Two outriders can replace a miss or a shattered spire.
  spireCount: 6,
  // [step on the clamp row, offset across its bank]
  spireBank: Object.freeze([[0, -198], [1, 224], [2, -238], [3, 196], [4, -266], [2, 375]].map(Object.freeze)),
  // story flags: the crack meter, the held receipt, the pay, the durability.
  crackFlag: 'holdfast_crack',
  heldFlag: 'holdfast_held',
  paidFlag: 'holdfast_paid',
  waitingFlag: 'holdfast_fragment_waiting',
  goneFlag: 'holdfast_gone',
  sender: 'HOLDFAST / AN-1',
  callsign: 'AN-1',
  announce: 'AN-1 west of the fissure. Four clamps are empty. Tow ice at an amber jaw. Cut on white and I’ll brake it.',
  seatLine: 'SPIRE SEATED. THE CRACK GIVES BACK.',
  heldLine: 'RIFT HELD. Rope the gold fragment off the last clamp for a Line Class.',
  // Canon payoff line: "Holding. Holding. Holding."
  holdingLine: 'HOLDING. HOLDING. HOLDING.',
  crackRanLine: 'THE CRACK RAN. A SEAT GAVE. HOLDING ANYWAY.',
  crackRanEmptyLine: 'THE CRACK RAN ON AN EMPTY LIP. HOLDING ANYWAY.',
  seatSlippedLine: 'A SEAT SLIPPED. THE CLAMP LET GO.',
  goneLine: 'AN-1 DOWN. THE RIFT TAKES THE POST BACK.',
});
