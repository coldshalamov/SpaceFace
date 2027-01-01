// The cutter and camera sample the same falling steel.
export function fallingSpan(b, time, i) {
  const q = b.failing ? Math.max(0, Math.min(1, (time - b.failing) / b.delay)) : 0;
  const roll = q * q * .19 * (b.row === 3 ? -1 : 1);
  const x = i * 21 * b.size;
  const y = b.y - 21 * q * q + roll * x + Math.abs(i) * 2 * q;
  return { x, y, angle: roll + i * .2 * q, q };
}

// The same wall sockets in both directions. Angles face into the shaft.
export function hallCells() {
  const cells = [], UPTO = 8, DOWN = 9;
  for (let j = -DOWN; j < UPTO; j++) {
    for (let i = 0; i < 19; i++) { const x = -114 + i * 12.6; if (Math.abs(x) > 27) cells.push([x, j * 7 + 2, -1249, 0]); }
    for (let i = 0; i < 15; i++) cells.push([-122, j * 7 + 2, -1242 + i * 12.6, Math.PI / 2]);
    // South, round the mouth of the Weighhouse.
    for (let i = 0; i < 20; i++) { const x = -120 + i * 12.6; if (Math.abs(x) > 22 || j > 2 || j < -2) cells.push([x, j * 7 + 2, -1061, Math.PI]); }
    for (let i = 0; i < 8; i++) cells.push([126, j * 7 + 2, -1242 + i * 12.6, -Math.PI / 2]);
  }
  return cells;
}

// The travelling rack is across the lane on the way out.
export function hallBays(out) {
  return Array.from({ length: 54 }, (_, i) => {
    const row = i % 9, line = Math.floor(i / 9);
    return out ? { x: 17.5 - line * 7, z: -1097 - row * 8, quarter: 1, row, end: row === 8 }
      : { x: 48.65 + row * 8, z: -1160 + line * 7, quarter: 0, row, end: row === 8 };
  });
}

export function drawerSockets() {
  const sockets = [];
  for (let j = -8; j <= 7; j++) for (let i = -4; i <= 7; i++) {
    sockets.push({ x: 122.4 + .5 * Math.abs(Math.sin(i * 7.3 + j * 3.1)), y: j * 6.1, z: -1125 + i * 8.25 });
  }
  return sockets;
}
