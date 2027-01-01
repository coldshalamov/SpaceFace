// Open-ended shroud. Trace a closed profile in the axial plane, with an
// optional sector cut for split cowlings. Never cap across the fan.
export function duct(metal, center, profile, count = 16, start = 0, arc = 2 * Math.PI, axis = 0) {
  const station = (i) => {
    const a = start + arc * i / count;
    return profile.map(([x, r]) => {
      const p = center.slice();
      p[axis] += x;
      p[(axis + 1) % 3] += r * Math.cos(a);
      p[(axis + 2) % 3] += r * Math.sin(a);
      return p;
    });
  };
  // The shell audit welds exact positions. Reuse the first cross section
  // so sin(2π) cannot leave a microscopic slit at the closing seam.
  const first = station(0);
  let last = first;
  if (arc < 2 * Math.PI) metal.face(last);
  for (let i = 1; i <= count; i++) {
    const next = i === count && arc === 2 * Math.PI ? first : station(i);
    for (let j = 0; j < last.length; j++) {
      const n = (j + 1) % last.length;
      metal.face([last[j], next[j], next[n], last[n]]);
    }
    last = next;
  }
  if (arc < 2 * Math.PI) metal.face(last.reverse());
}
