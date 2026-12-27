// A 24-unit enamel transfer. A day's tally through the four custody bars on
// the tug. The tenants bent the middle bars out and made a roof of the slash.
// Keep the unpainted channels wide enough to survive the first two mips.
export function custodyMark(rect, home, bars, stroke, ground) {
  const upright = (x, y, h) => rect(x, y, 3, h, bars);
  const top = home ? 8 : 3;
  const inset = home ? 1 : 2;
  upright(inset, top, 13);
  upright(21 - inset, top, 13);
  rect(inset, top + 12, 24 - inset * 2, 2, bars);
  if (!home) {
    upright(8, top, 13);
    upright(14, top, 13);
    rect(2, top, 20, 2, bars);
    // Struck through by hand. The dry end misses the rim.
    for (let x = 0; x < 24; x++) {
      const y = 16 - Math.floor((x * 2 + 1) / 3);
      rect(x, y + 1, 1, 4, ground);
      rect(x, y, 1, x > 21 ? 2 : 4, stroke);
    }
    rect(2, 20, 7, 2, bars);
    for (const x of [11, 14, 16, 20]) rect(x, 20, 1, 2, bars);
    return;
  }
  // The original lintel is still trapped under both eaves.
  rect(1, top, 22, 2, bars);
  for (let y = 0; y < 10; y++) {
    const bend = Math.min(3, y, 9 - y);
    upright(8 - bend, y + 10, 1);
    upright(13 + bend, y + 10, 1);
  }
  for (let x = 0; x < 24; x++) {
    const y = 1 + Math.floor(Math.abs(x - 11.5) * .61);
    rect(x, y, 1, 3, stroke);
  }
  rect(17, 1, 3, 5, stroke);
  rect(10, 19, 4, 3, ground);
}
