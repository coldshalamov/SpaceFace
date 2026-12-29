// Only the controls consumed by the seven local rigs. Spawns carry identity,
// the world frame supplies time. No sim objects or per-tick clock on the wire.
const channels = {
  morrowPose: 'awake phase charge sweep gaze gesture gestureAt launchAt launchYaw',
  vesperPose: 'phase previousPhase phaseAt met gaze progress bloomAt noteAt notePower bellAlive',
  bracketPose: 'phase keeperPhase awake gaze goalAt bumpAt gesture gestureAt targetX tell remaining results',
  solsticePose: 'phase aligned beamAngle beamActive beamIntensity bloomProgress prismResonance bloomed folded wispActive',
  ravelPose: 'phase angle charge waveRadius waveFade freed broken quiet exposed loose stress points',
  ruudPose: 'hatch chain clipped plateOpen sheared moored seated linkX linkZ linkLen',
  rubricPose: 'mode wheel progress smear clamp spray paint aim aimRadius aimRot look memorial',
};
const keys = Object.keys(channels);
for (const key of keys) channels[key] = channels[key].split(' ');

function point(value, old) {
  if (!value) return null;
  if (old && old.x === value.x && old.z === value.z && old.live === value.live) return old;
  return { x: value.x, z: value.z, live: value.live };
}

function channel(key, value, old) {
  if (key === 'aim') return point(value, old);
  if (!Array.isArray(value)) return value;
  const length = Math.min(value.length, key === 'results' ? 16 : 3);
  let copy = old?.length === length ? old : new Array(length);
  for (let i = 0; i < length; i++) {
    const next = key === 'points' ? point(value[i], old?.[i]) : value[i];
    if (copy[i] === next) continue;
    if (copy === old) copy = old.slice();
    copy[i] = next;
  }
  return copy;
}

export function characterControls(entity, previous) {
  const life = entity.occupantGeneration, data = entity.data;
  if (!Number.isSafeInteger(life) || life < 1) return null;
  for (const key of keys) {
    const pose = data[key];
    if (!pose) continue;
    const fields = channels[key];
    const old = previous?.life === life && previous.key === key ? previous.values : null;
    let values = old || new Array(fields.length);
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      const next = channel(field, pose[field], old?.[i]);
      if (values[i] === next) continue;
      if (values === old) values = old.slice();
      values[i] = next;
    }
    return values === old ? previous : { life, key, values };
  }
  return null;
}

export function applyCharacterControls(row, frame, life) {
  if (!frame || frame.life !== life || !Number.isSafeInteger(life) || life < 1
    || !Object.hasOwn(channels, frame.key) || !row.data?.[frame.key]) return;
  const fields = channels[frame.key];
  if (!Array.isArray(frame.values) || frame.values.length !== fields.length) return;
  // Replace the spawn-time sample, including its stale simTime. All seven
  // rigs use the supplied presentation clock when simTime is absent.
  const pose = {};
  for (let i = 0; i < fields.length; i++) {
    const value = frame.values[i];
    if (value !== undefined) pose[fields[i]] = channel(fields[i], value, null);
  }
  row.data[frame.key] = pose;
  row.characterClock = true;
}

