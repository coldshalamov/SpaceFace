// Last continuous command consumed by the native body. No impulses, contact response,
// spring forces or velocity differences, but for the pilot's own boost kick, which is an engine
// firing hard for a moment. Retained outside entity.data and the save.
export function noteNozzleCommand(rec, tick, control) {
  const { entity, effectiveMass: mass, effectiveInertiaY: inertia } = rec;
  const { x: fx, z: fz } = rec.controlForce;
  const torque = rec.controlTorque.y;
  const a = entity._nozzleControl ??= { assist: {}, manual: {} };
  a.tick = tick;
  a.life = entity.occupantGeneration;
  a.driveId = entity._flightFrame?.driveId;
  const pilot = control?.source === 'player-flight-v3';
  const frame = pilot ? entity._flightFrame : null;
  const heading = Number.isFinite(frame?.thrustHeading) ? frame.thrustHeading : entity.rot || 0;
  const c = Math.cos(heading), s = Math.sin(heading);
  const kx = frame?.kickX || 0, kz = frame?.kickZ || 0, ax = fx / mass + kx, az = fz / mass + kz;
  const f = control ? ax * c + az * s : 0;
  a.main = Math.max(0, f);
  a.reverse = Math.max(0, -f);
  a.lateral = control ? az * c - ax * s : 0;
  a.yaw = control ? torque / inertia : 0;
  // A kick is the pilot's own push, so its flank burns at full and not at the quiet share of a banked turn.
  a.manual.lateral = (frame?.manualLocal?.lateral || 0) + kz * c - kx * s;
  a.assist.lateral = frame?.assistLocal?.lateral || 0;
  a.pilotBrake = frame?.assistReason === 'pilot-brake' || frame?.driveState === 'flip-burn';
  a.disabled = !control || (control.mode === 'tumbling' && !torque)
    || (control.authority?.forward === 0
      && !control.authority.reverse && !control.authority.strafe && !control.authority.yaw);
  a.arrest = control?.mode === 'tumbling' && !!torque;
  return a;
}

// VITALS is an exact Float64 integer. Bits 0..19 remain the presence mask.
// Bits 20..51 carry a uint32 and bit 52 distinguishes an observed zero from no sample.
// Signed lateral, yaw 1/8 rad/s², main, drive, source, brake. Spend the most
// precision on trim. A high-authority turn can exceed 600 WU/s².
// Reverse already has its own unquantized column. No change in bytes per body.
export const NOZZLE_UNIT = 2 ** 20;
const VALID = 2 ** 32;
const drives = [null, 'drive_reaction_s', 'drive_reaction_m', 'drive_reaction_l',
  'drive_gravimetric_s', 'drive_gravimetric_m', 'drive_inertialess_s',
  'drive_pulse_plate_m', 'drive_torch_l', 'drive_torch_xl', 'drive_field_sail_m'];
const codes = new Map(drives.map((id, i) => [id, i]));

export function packNozzleCommand(a, driveId) {
  if (!a) return 0;
  if (a.disabled || a.limitReason === 'drive-unavailable') return VALID + (15 << 25);
  const abs = Math.abs(a.lateral);
  const magnitude = abs <= 64 ? Math.round(abs * 4)
    : abs <= 192 ? 256 + Math.round(abs - 64)
    : 384 + Math.min(127, Math.round((abs - 192) / 5));
  const lat = a.lateral < 0 ? -magnitude : magnitude;
  const yaw = Math.max(-255, Math.min(255, Math.round(a.yaw * 8)));
  const main = a.main <= 64 ? Math.max(0, Math.round(a.main * .5))
    : 32 + Math.min(31, Math.round((a.main - 64) / 8));
  const source = a.arrest ? 3 : a.manual?.lateral * lat > 0 ? 2 : a.assist?.lateral * lat > 0 ? 1 : 0;
  return VALID + (((lat & 1023) | ((yaw & 511) << 10) | (main << 19)
    | ((codes.get(driveId) || 0) << 25) | (source << 29) | (a.pilotBrake ? 0x80000000 : 0)) >>> 0);
}

export function readNozzleCommand(word, reverse, prior) {
  if (!(word >= VALID)) return null;
  const a = prior ?? { assist: {}, manual: {} };
  const source = (word >>> 29) & 3;
  const drive = (word >>> 25) & 15;
  a.driveId = drives[drive];
  a.disabled = drive === 15;
  a.arrest = source === 3;
  const lat = (word << 22) >> 22, abs = Math.abs(lat);
  const magnitude = abs <= 256 ? abs * .25 : abs <= 384 ? 64 + abs - 256 : 192 + (abs - 384) * 5;
  a.lateral = lat < 0 ? -magnitude : magnitude;
  a.yaw = ((word << 13) >> 23) * 0.125;
  const main = (word >>> 19) & 63;
  a.main = main <= 32 ? main * 2 : 64 + (main - 32) * 8;
  a.reverse = a.disabled ? 0 : reverse;
  a.assist.lateral = source === 1 ? a.lateral : 0;
  a.manual.lateral = source === 2 ? a.lateral : 0;
  a.pilotBrake = !!(word & 0x80000000);
  return a;
}
