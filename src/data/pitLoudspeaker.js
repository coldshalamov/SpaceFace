// src/data/pitLoudspeaker.js - Between-rounds loudspeaker lines, one voice per Pit room.
// Copied byte for byte from docs/worldbuilding/vibe/LINE-BANKS.md section 3.
import { hash32 } from '../core/rng.js';

export const PIT_LOUDSPEAKER = Object.freeze({
  helios_core: Object.freeze({
    prefix: 'PA · ',
    cue: Object.freeze({ id: 'ambient_station_shift_bell', gain: 0.4 }),
    lines: Object.freeze([
      "Press shop four is stamping. Press shop four apologises.",
      "Lost: one glove. Hand still in it.",
      "Hall temperature is fourteen degrees. It was budgeted.",
      "The commissary paste is sour today. Also yesterday.",
      "Crane two is carrying freight. Freight is not insured.",
      "Furnace door is open. Furnace door is always open.",
      "Bay thirteen is closed. Bay thirteen was bay seven.",
      "Deposits are forfeit at the door. The door smiles.",
      "Shift change in one bell. Nobody leaves.",
      "Hall lights run at sixty percent. Squinting is free.",
      "A Wasp was found in the canteen. It was eaten.",
      "Hydraulic fluid on deck three. Hydraulic fluid on every deck.",
      "Overtime is voluntary. Volunteers have been chosen.",
      "The tally board is accurate. The tally board says so.",
      "Whoever borrowed press six's ram, press six is waiting.",
      "Kiln's office is closed. Kiln's office is never open.",
      "Spark showers on the gantry. The gantry is fireproof. Mostly.",
      "Recycled air has been recycled again. Twice.",
      "Payday is delayed. Payday is a rumour.",
      "The slag barge leaves at the bell. Slag stays.",
      "Floor sweepers report a pilot's tooth. Unclaimed.",
      "The crowd gallery is full. It's a ledge.",
      "Press shop lamps are red for a reason. Reason withheld.",
      "A clipboard has gone missing. A clerk has gone missing.",
      "The weigh scale is calibrated. Kiln's thumb is not.",
      "Bets close at the bell. Bets never close.",
      "Welding goggles are on the hook. One hook.",
      "The ladle is full. The ladle is always full.",
      "Medical bay is open to members. Membership is closed.",
      "Better than the alternative. Barely. Check back next quarter.",
      "Coolant pumps two and three are singing. Pump one quit.",
      "Stencil crews report the smiley is back. Nobody saw who.",
      "The insurance office is a box. The box is empty.",
      "The floor is not a road. Pilots disagree.",
      "Shift bell tested. Shift bell works. Shift bell is loud.",
      "Lost property: one hull plate, warm. Furnace has it.",
    ]),
  }),
  lagrange_crucible: Object.freeze({
    prefix: 'Control · ',
    cue: Object.freeze({ id: 'ambient_station_market_chime', gain: 0.35 }),
    lines: Object.freeze([
      "Station-keeping nominal. Nothing has kept station in years.",
      "The core is pulling at standard. Standard has changed.",
      "Orbit decay is within tolerance. Tolerance was widened.",
      "The sling band is open. Departures are one way.",
      "Debris count unchanged. Debris is now everything.",
      "The throat is accepting traffic. The throat accepts all traffic.",
      "Beacon three reports drift. Beacon three is the drift.",
      "Tug service suspended. The tug fell in.",
      "Mass counts are logged. The log is falling too.",
      "Lagrange point holding. The point is a suggestion.",
      "Docking clamps released. Nothing to dock with.",
      "Final approach is every approach here.",
    ]),
  }),
  cryo_drift: Object.freeze({
    prefix: 'Loop · ',
    cue: null,
    lines: Object.freeze([
      "Fleet holding pattern. Day four thousand and nine.",
      "Crew rotation postponed. Crew rotation frozen.",
      "Heating restored by morning. Morning was postponed.",
      "Hull temperature nominal for storage.",
      "All hands to stations. No hands answered.",
      "Supply barge expected. Supply barge is beside you.",
      "Thaw cycle pending authorisation. Authorisation pending thaw.",
      "Medical reports zero patients. Medical reports zero staff.",
      "Mail call. Eleven thousand letters. No addresses.",
      "Engines idle to conserve fuel. Fuel conserved. Engines conserved.",
      "Distress call acknowledged. Help is on the way. Was.",
      "Quiet hours are in effect. Quiet hours are permanent.",
    ]),
  }),
});

export function pitPaLineAt(arenaId, used) {
  const room = PIT_LOUDSPEAKER[arenaId];
  if (!room) return null;
  const n = Math.max(0, Math.floor(Number(used) || 0));
  return {
    text: room.prefix + room.lines[(hash32('pit-pa', arenaId) + n) % room.lines.length],
    cue: room.cue,
  };
}
