// Local-space Range artwork. The course owns the projection, rotation and hit radii.
const ROCK_FACES = [
  ['#45515c', -.96,-.19, -.76,-.65, -.3,-.77, -.08,-.95, .54,-.76, .89,-.34, .76,-.1, .9,.28, .58,.7, .13,.76, -.2,.94, -.68,.63, -.82,.16],
  ['#aababd', -.96,-.19, -.76,-.65, -.3,-.77, -.47,-.22, -.82,.16],
  ['#748490', -.3,-.77, -.08,-.95, .54,-.76, .22,-.42, -.47,-.22],
  ['#546978', .54,-.76, .89,-.34, .76,-.1, .35,.14, .22,-.42],
  ['#192833', -.2,.94, .13,.76, .58,.7, .9,.28, .35,.14, -.1,.43],
  ['#2e3e4d', -.82,.16, -.47,-.22, -.1,.43, -.2,.94, -.68,.63],
  ['#8495a0', -.47,-.22, .22,-.42, -.18,-.07],
  ['#30414a', .22,-.42, .35,.14, .15,.2],
];

export function paintRock(ctx2d, radius, forced, ink) {
  for (let i = 0; i < ROCK_FACES.length; i++) {
    const face = ROCK_FACES[i];
    if (forced && i > 0) break;
    ctx2d.beginPath();
    ctx2d.moveTo(face[1] * radius, face[2] * radius);
    for (let j = 3; j < face.length; j += 2) ctx2d.lineTo(face[j] * radius, face[j + 1] * radius);
    ctx2d.closePath();
    ctx2d.fillStyle = forced ? 'Canvas' : face[0];
    ctx2d.fill();
    if (!i) {
      ctx2d.strokeStyle = forced ? 'CanvasText' : ink.paper;
      ctx2d.lineWidth = 2;
      ctx2d.stroke();
    }
  }
}

export function paintPilot(ctx2d, forced, ink) {
  // Split tail and a narrow light nose keep heading clear through a turn.
  ctx2d.beginPath();
  ctx2d.moveTo(14, 0);
  ctx2d.lineTo(1, 4);
  ctx2d.lineTo(-9, 8);
  ctx2d.lineTo(-6, 2);
  ctx2d.lineTo(-11, 2);
  ctx2d.lineTo(-11, -2);
  ctx2d.lineTo(-6, -2);
  ctx2d.lineTo(-9, -8);
  ctx2d.lineTo(1, -4);
  ctx2d.closePath();
  ctx2d.fillStyle = forced ? 'CanvasText' : ink.you;
  ctx2d.fill();
  ctx2d.lineWidth = 1.4;
  ctx2d.strokeStyle = forced ? 'CanvasText' : ink.paper;
  ctx2d.stroke();
  ctx2d.fillStyle = forced ? 'Canvas' : '#092631';
  ctx2d.fillRect(-4, -1.5, 7, 3);
}

export function paintDrone(ctx2d, id, radius, forced, ink) {
  const tug = id === 'load_tug';
  ctx2d.fillStyle = forced ? 'Canvas' : '#11202c';
  ctx2d.strokeStyle = forced ? 'CanvasText' : ink.paper;
  ctx2d.lineWidth = 1.5;
  if (tug) {
    // The two drive cases and the pushing shoe echo the Bestiary profile.
    ctx2d.fillRect(-radius, -6, radius * 1.65, 12);
    ctx2d.beginPath();
    for (const side of [-1, 1]) {
      ctx2d.moveTo(-radius, side);
      ctx2d.lineTo(-radius, side * 6);
      ctx2d.lineTo(1, side * 6);
      ctx2d.lineTo(radius * .64, side * 3);
      ctx2d.lineTo(radius, side * 3);
    }
    ctx2d.stroke();
    ctx2d.fillStyle = forced ? 'CanvasText' : ink.goal;
    ctx2d.fillRect(radius - 2, -6, 3, 12);
    ctx2d.fillRect(-radius + 2, -4, radius, 2);
    ctx2d.fillRect(-radius + 2, 2, radius, 2);
  } else {
    ctx2d.beginPath();
    ctx2d.moveTo(0, -radius);
    ctx2d.lineTo(radius, 0);
    ctx2d.lineTo(0, radius);
    ctx2d.lineTo(-radius, 0);
    ctx2d.closePath();
    ctx2d.fill();
    ctx2d.stroke();
    ctx2d.fillStyle = forced ? 'CanvasText' : ink.paper;
    ctx2d.fillRect(-2, -2, 4, 4);
  }
}
