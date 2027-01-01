// Tare prison rooms in metres. y runs out, up the screen; every floor is 84 below the flight plane.
const rect = (id, x0, x1, y0, y1) => ({
  id,
  floor: -84,
  outline: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
});

// 32 point ellipse, 380 x 320 about (0, 325), flattened at the siding (y165) and the haulway (y485).
const well = [];
for (let i = 0; i < 32; i++) {
  const a = (i + 0.5) * Math.PI / 16;
  let x = Math.round(190 * Math.cos(a) * 100) / 100;
  let y = Math.round((325 + 160 * Math.sin(a)) * 100) / 100;
  if (i === 0) x = 190;
  if (i === 16) x = -190;
  if (i === 7) [x, y] = [23, 485];
  if (i === 8) [x, y] = [-23, 485];
  if (i === 23) [x, y] = [-15, 165];
  if (i === 24) [x, y] = [15, 165];
  well.push([x, y]);
}

export const rooms = [
  rect('nine', -75, 75, 15, 125),
  rect('siding', -15, 15, 125, 165),
  { id: 'well', floor: -84, outline: well },
  // The train swings 30 m right in the bend and returns to the Scale lane.
  { id: 'haulway', floor: -84, outline: [
    [-23, 485], [23, 485], [23, 660], [53, 745], [23, 830], [23, 1005], [-23, 1005], [-23, 830], [7, 745], [-23, 660],
  ] },
  rect('scale', -45, 45, 1005, 1065),
  rect('cabinet', -120, 120, 1065, 1245),
  rect('lid', -80, 80, 1245, 1335),
  { id: 'collar', floor: -84, outline: [[-80, 1335], [80, 1335], [300, 1700], [-300, 1700]] },
];

export const doors = [
  { id: 1, x: 0, y: 1065, width: 18 },
  { id: 2, x: 0, y: 1005, width: 46 },
  { id: 3, x: 0, y: 485, width: 46 },
];
