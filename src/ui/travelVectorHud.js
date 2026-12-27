import { readPresentedWorldPosition } from '../render/objectHoverFeedback.js';

// Continuous travel instruments; reads state and projected positions only.
// Mode detection mirrors flightV3.resolveAssistMode precedence — an explicit entity/input packet
// override wins, then the settings choice — so the tick-line appears exactly when the assist
// governor is NOT holding the velocity for the pilot (drift ≈ 20 % assist, newtonian = 0).
export function travelVectorReadout(state, player, out = {}) {
  // Mirror flightV3.resolveAssistMode exactly: the per-tick input packet overrides the
  // entity stamp, and both must carry a valid mode before the settings default applies.
  const explicit = state?.input?.flightMode || player?.flightAssistMode;
  const settingsMode = state?.settings?.controls?.flightMode;
  const explicit2 = explicit === 'assisted' || explicit === 'drift' || explicit === 'newtonian'
    ? explicit
    : (settingsMode === 'drift' || settingsMode === 'newtonian' ? settingsMode : 'assisted');
  const drift = explicit2 === 'drift' || explicit2 === 'newtonian';
  const speed = Math.hypot(player?.vel?.x || 0, player?.vel?.y || 0, player?.vel?.z || 0);
  const wrestle = state?.player?.cruise?.wrestle;
  out.interdiction = state?.jump?.state === 'JUMPING' ? state.jump._interdiction : null;
  out.drift = drift && speed > 2; out.mode = explicit2; out.speed = speed; out.wrestle = wrestle || null;
  return out;
}

export function mountTravelVectorHud(root, state, helpers) {
  const doc = root.ownerDocument;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;color:var(--dp-phosphor,#bdf6ff)';
  const line = doc.createElementNS(svg.namespaceURI, 'path');
  line.setAttribute('fill', 'none'); line.setAttribute('stroke', 'currentColor'); line.setAttribute('stroke-width', '1');
  const arc = doc.createElementNS(svg.namespaceURI, 'path');
  arc.setAttribute('fill', 'none'); arc.setAttribute('stroke', 'currentColor'); arc.setAttribute('stroke-width', '1');
  svg.append(line, arc); root.appendChild(svg);
  const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
  const pa = {}, pb = {};
  const reading = {};
  // Last written values, so a settled instrument (hidden for most of a flight) costs nothing.
  let lineDisplay = '';
  let arcDisplay = '';
  let linePath = '';
  let arcPathD = '';
  let arcDash = '';
  return {
    update(player) {
      const read = travelVectorReadout(state, player, reading);
      // Compare before writing: this instrument is mounted for the whole session and is hidden for
      // most of it, and it used to restyle both paths on every frame whether or not they were even
      // visible (HUD-RATE-1: a settled frame writes nothing).
      const lineShown = read.drift ? '' : 'none';
      const arcShown = read.wrestle || read.interdiction ? '' : 'none';
      if (lineDisplay !== lineShown) { lineDisplay = lineShown; line.style.display = lineShown; }
      if (arcDisplay !== arcShown) { arcDisplay = arcShown; arc.style.display = arcShown; }
      if ((!read.drift && !read.wrestle && !read.interdiction) || !player?.pos || !helpers?.worldToScreen) return;
      readPresentedWorldPosition(state, player, a);
      b.x = a.x + (player.vel.x || 0) * 0.5; b.z = a.z + (player.vel.z || 0) * 0.5;
      b.y = a.y + (player.vel.y || 0) * 0.5;
      const A = helpers.worldToScreen(a, pa), B = helpers.worldToScreen(b, pb);
      if (!A?.onScreen || !Number.isFinite(B?.x)) {
        if (lineDisplay !== 'none') { lineDisplay = 'none'; line.style.display = 'none'; }
        if (arcDisplay !== 'none') { arcDisplay = 'none'; arc.style.display = 'none'; }
        return;
      }
      let dx = B.x - A.x, dy = B.y - A.y;
      const length = Math.hypot(dx, dy), scale = length > 180 ? 180 / length : 1;
      dx *= scale; dy *= scale;
      const nx = length > 0 ? -dy / (length * scale) * 3 : 0;
      const ny = length > 0 ? dx / (length * scale) * 3 : 0;
      let d = `M${A.x},${A.y}l${dx},${dy}`;
      for (let t = 0.25; t <= 1; t += 0.25) d += `M${A.x + dx * t - nx},${A.y + dy * t - ny}l${2 * nx},${2 * ny}`;
      if (linePath !== d) { linePath = d; line.setAttribute('d', d); }
      if (read.wrestle || read.interdiction) {
        const w = read.wrestle, r = w ? 64 : 84;
        // Project the escape bearing into the same world-to-screen basis as the flight tick.
        const bearing = w ? w.escapeBearing : read.interdiction.bearing;
        b.y = a.y; // The escape bearing stays horizontal even during a climb.
        b.x = a.x + Math.cos(bearing) * 100; b.z = a.z + Math.sin(bearing) * 100;
        const C = helpers.worldToScreen(b, pb);
        const angle = Math.atan2(C.y - A.y, C.x - A.x), half = Math.PI / 9;
        const x1 = A.x + Math.cos(angle - half) * r, y1 = A.y + Math.sin(angle - half) * r;
        const x2 = A.x + Math.cos(angle + half) * r, y2 = A.y + Math.sin(angle + half) * r;
        const arcPath = `M${x1},${y1}A${r},${r} 0 0 1 ${x2},${y2}`;
        if (arcPathD !== arcPath) { arcPathD = arcPath; arc.setAttribute('d', arcPath); }
        if (arcDash !== '4 3') { arcDash = '4 3'; arc.setAttribute('stroke-dasharray', '4 3'); }
      }
    },
    destroy() { svg.remove(); },
  };
}
