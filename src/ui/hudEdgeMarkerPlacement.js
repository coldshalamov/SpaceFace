// Off-screen objective/goal marker placement: pure landing math for the HUD edge cues.
// No DOM reads in this module: hud.js measures panels and labels and passes the boxes in,
// so the bearing, label box and panel-avoidance layout stay testable without a document.

/**
 * Project an off-screen goal onto the HUD edge using the same fixed world orientation as the
 * radar. Do not use worldToScreen() for a point behind the chase camera: perspective projection
 * mirrors that point across the screen, which makes the arrow send the player away from the goal.
 *
 * The camera never yaws and the radar deliberately maps +X left / +Z up, so this is the stable
 * player-relative bearing contract for the edge cue.
 */
export function resolveObjectiveEdgePlacement(width, height, player, target, margin = 34, out = null) {
  const playerPos = player && player.pos;
  const targetPos = target && target.pos ? target.pos : target;
  if (!playerPos || !targetPos) return null;
  const worldDx = Number(targetPos.x) - Number(playerPos.x);
  const worldDz = Number(targetPos.z) - Number(playerPos.z);
  const length = Math.hypot(worldDx, worldDz);
  if (!Number.isFinite(worldDx) || !Number.isFinite(worldDz) || length < 0.001) return null;

  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  // Same transform as the flight minimap: +X appears left and +Z appears up in the fixed chase view.
  const dx = -worldDx / length;
  const dy = -worldDz / length;
  const mx = Math.max(24, w / 2 - margin);
  const my = Math.max(24, h / 2 - margin);
  const tx = Math.abs(dx) > 0.001 ? mx / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? my / Math.abs(dy) : Infinity;
  const edgeT = Math.min(tx, ty);
  const x = w / 2 + dx * edgeT;
  const y = h / 2 + dy * edgeT;
  const edge = x > w * 0.72
    ? 'right'
    : (x < w * 0.28 ? 'left' : (dy < 0 ? 'top' : 'bottom'));
  const result = out && typeof out === 'object' ? out : {};
  result.x = x;
  result.y = y;
  result.edge = edge;
  result.angleRad = Math.atan2(dy, dx);
  return result;
}

export const GOAL_EDGE_LABEL_MAX_WIDTH = 440;
export const TARGET_EDGE_LABEL_MAX_WIDTH = 360; // .sf-objarrow--edge .sf-objarrow__label in hud.css

// The HUD's own box for the selected target's edge label, so the goal label can step clear of it.
export const TARGET_EDGE_OWNER = 'target-edge';

// The chevron anchor can clear a panel while its caption still crosses it. Reserve the whole
// selected bearing against cached instrument, minimap and touch boxes, keeping the camera angle.
export function avoidSelectedTargetObstacles(marker, text, obstacles, height, radar = null, instruments = null,
  maxWidth = TARGET_EDGE_LABEL_MAX_WIDTH, labelBox = null, helm = null) {
  const measuredWidth = labelBox && Number.isFinite(labelBox.width) && labelBox.width > 0 ? labelBox.width : null;
  const measuredHeight = labelBox && Number.isFinite(labelBox.height) && labelBox.height > 0 ? labelBox.height : null;
  const labelWidth = Math.min(maxWidth, measuredWidth || Math.max(80, String(text || '').length * 8));
  const edge = marker.edge, minY = 40, maxY = Math.max(minY, height - 50);
  const x = marker.x;
  let y = marker.y;
  let left = x - 8, right = x + 24;
  if (edge === 'left') right = Math.max(right, x + 20 + labelWidth);
  else if (edge === 'right') left = Math.min(left, x - 20 - labelWidth);
  else { left = Math.min(left, x + 8 - labelWidth / 2); right = Math.max(right, x + 8 + labelWidth / 2); }
  // Side captions are centred on the 16 px anchor. A wrapped name can
  // extend past the glyph on both sides at the larger text sizes.
  const half = (edge === 'left' || edge === 'right') ? measuredHeight * .5 : 0;
  const above = edge === 'bottom' ? (measuredHeight ? Math.max(5, measuredHeight + 4) : 36) : Math.max(10, half - 8);
  const below = edge === 'top' ? (measuredHeight ? Math.max(21, measuredHeight + 20) : 52) : Math.max(26, half + 8);
  const cards = Array.isArray(obstacles) ? obstacles : [];
  for (let pass = 0; pass <= cards.length + 2; pass++) {
    let blocked = null;
    for (let i = -1; i <= cards.length + 1; i++) {
      const rect = i === -1 ? helm : i === 0 ? radar : i === 1 ? instruments : cards[i - 2];
      if (!rect || (i >= 2 && rect.owner !== 'touch-control' && rect.owner !== 'swarm-callout'
        && rect.owner !== 'decision' && rect.owner !== 'utility' && rect.owner !== TARGET_EDGE_OWNER)) continue;
      if (left < rect.right && right > rect.left && y - above < rect.bottom && y + below > rect.top) {
        blocked = rect; break;
      }
    }
    if (!blocked) break;
    const next = y >= height / 2 ? blocked.top - below - 4 : blocked.bottom + above + 4;
    const clamped = Math.max(minY, Math.min(maxY, next));
    if (Math.abs(clamped - y) < .01) break;
    y = clamped;
  }
  marker.y = y;
  // Warnings are placed later in this frame. Share the whole footprint without a layout read.
  const bounds = marker.bounds;
  if (bounds) {
    bounds.x = bounds.left = left;
    bounds.y = bounds.top = y - above;
    bounds.width = right - left;
    bounds.height = above + below;
    bounds.right = right;
    bounds.bottom = y + below;
  }
  return marker;
}

// Fixed HUD panels that sit on a screen edge reserve their live boxes for the off-screen markers.
// The goal marker is a long horizontal strip (or a vertical block beside left/right edges), so it
// is laid out against the edge minus those boxes: clamp to the nearest free span of its bearing's
// edge, or walk round the corner to the adjacent edge when none is long enough. The arrow keeps its
// true bearing angle and the label is never shrunk or hidden.
const EDGE_MARKER_PANEL_GAP = 12;
const EDGE_MARKER_LABEL_ONE_LINE_HEIGHT = 26;
const EDGE_MARKER_LABEL_TWO_LINE_HEIGHT = 42;

function edgeMarkerLabelBox(edge, x, y, width, height) {
  const glyph = { left: x - 5, right: x + 21, top: y - 5, bottom: y + 21 };
  let label;
  if (edge === 'left') {
    label = { left: x + 20, right: x + 20 + width, top: y + 8 - height / 2, bottom: y + 8 + height / 2 };
  } else if (edge === 'right') {
    label = { left: x - 4 - width, right: x - 4, top: y + 8 - height / 2, bottom: y + 8 + height / 2 };
  } else if (edge === 'top') {
    label = { left: x + 8 - width / 2, right: x + 8 + width / 2, top: y + 20, bottom: y + 20 + height };
  } else {
    label = { left: x + 8 - width / 2, right: x + 8 + width / 2, top: y - 4 - height, bottom: y - 4 };
  }
  return {
    left: Math.min(glyph.left, label.left),
    right: Math.max(glyph.right, label.right),
    top: Math.min(glyph.top, label.top),
    bottom: Math.max(glyph.bottom, label.bottom),
  };
}

function edgeMarkerPhysicalEdge(marker, width, height, margin) {
  const raw = [
    ['top', Math.abs(marker.y - margin)],
    ['bottom', Math.abs(marker.y - (height - margin))],
    ['left', Math.abs(marker.x - margin)],
    ['right', Math.abs(marker.x - (width - margin))],
  ];
  const min = Math.min(raw[0][1], raw[1][1], raw[2][1], raw[3][1]);
  if (min > 1) return marker.edge || 'top';
  const near = raw.filter(([, distance]) => distance <= min + 0.5);
  return (near.find(([edge]) => edge === marker.edge) || near[0])[0];
}

function edgeMarkerEdgeOrder(edge, along, width, height) {
  if (edge === 'top') return along < width / 2 ? ['top', 'left', 'bottom', 'right'] : ['top', 'right', 'bottom', 'left'];
  if (edge === 'bottom') return along < width / 2 ? ['bottom', 'left', 'top', 'right'] : ['bottom', 'right', 'top', 'left'];
  if (edge === 'left') return along < height / 2 ? ['left', 'top', 'right', 'bottom'] : ['left', 'bottom', 'right', 'top'];
  return along < height / 2 ? ['right', 'top', 'left', 'bottom'] : ['right', 'bottom', 'left', 'top'];
}

// Nearest point to `desired` in [min, max] outside the open blocked intervals.
function edgeMarkerFreePoint(desired, min, max, blocked) {
  if (max < min) return null;
  const intervals = blocked.filter(([a, b]) => b > a + 1e-6).sort((p, q) => p[0] - q[0]);
  let cursor = min;
  let tailBlocked = false;
  let best = null;
  let bestDist = Infinity;
  const consider = (a, b) => {
    if (b < a - 1e-9) return;
    const t = Math.min(b, Math.max(a, desired));
    const distance = Math.abs(t - desired);
    if (distance < bestDist) { bestDist = distance; best = t; }
  };
  for (const [a, b] of intervals) {
    if (b <= cursor) continue;
    if (a >= max) break;
    if (a > cursor) {
      consider(cursor, Math.min(a, max));
    } else if (a === cursor) {
      consider(cursor, cursor);
    }
    cursor = Math.max(cursor, b);
    if (cursor > max) { tailBlocked = true; break; }
  }
  if (!tailBlocked && cursor <= max) consider(cursor, max);
  return best;
}

export function placeGoalEdgeMarker(marker, text, width, height, panels, labelBox = null, overlays = []) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const margin = 34;
  const maxWidth = Math.min(GOAL_EDGE_LABEL_MAX_WIDTH, w - 80);
  const measured = labelBox
    && Number.isFinite(labelBox.width) && labelBox.width > 0
    && Number.isFinite(labelBox.height) && labelBox.height > 0
    ? labelBox : null;
  const wantedWidth = Math.max(80, String(text || '').length * 8);
  const labelWidth = measured ? Math.min(maxWidth, measured.width) : Math.min(maxWidth, wantedWidth);
  const labelHeight = measured
    ? measured.height
    : (wantedWidth > maxWidth ? EDGE_MARKER_LABEL_TWO_LINE_HEIGHT : EDGE_MARKER_LABEL_ONE_LINE_HEIGHT);
  const inset = Math.max(0, (w - h * 16 / 9) / 2);
  const preferred = edgeMarkerPhysicalEdge(marker, w, h, margin);
  const preferredLabelEdge = marker.edge || preferred;
  const desiredAlong = preferred === 'top' || preferred === 'bottom' ? marker.x : marker.y;
  const order = edgeMarkerEdgeOrder(preferred, desiredAlong, w, h);
  let previousEdge = preferred;
  for (let i = 0; i < order.length; i++) {
    const edge = order[i];
    const labelEdge = i === 0 ? preferredLabelEdge : edge;
    let along;
    if (i === 0) along = desiredAlong;
    else if ((edge === 'left' || edge === 'right') && (previousEdge === 'top' || previousEdge === 'bottom')) {
      along = previousEdge === 'top' ? margin : h - margin;
    } else if ((edge === 'top' || edge === 'bottom') && (previousEdge === 'left' || previousEdge === 'right')) {
      along = previousEdge === 'left' ? margin : w - margin;
    } else {
      along = desiredAlong;
    }
    const horizontalMotion = edge === 'top' || edge === 'bottom';
    const fixedX = edge === 'left' ? margin : (edge === 'right' ? w - margin : 0);
    const fixedY = edge === 'top' ? margin : (edge === 'bottom' ? h - margin : 0);
    const base = horizontalMotion
      ? edgeMarkerLabelBox(labelEdge, 0, fixedY, labelWidth, labelHeight)
      : edgeMarkerLabelBox(labelEdge, fixedX, 0, labelWidth, labelHeight);
    const minT = horizontalMotion ? inset + 8 - base.left : 8 - base.top;
    const maxT = horizontalMotion ? w - inset - 8 - base.right : h - 8 - base.bottom;
    const blocked = [];
    // An alert can span several lines at the top, and the selected target's label can hold this
    // same edge. Reserve both like panels, using boxes the HUD already has.
    for (let j = 0; j < panels.length + overlays.length; j++) {
      const fixed = j < panels.length;
      const panel = fixed ? panels[j] : overlays[j - panels.length];
      if (!fixed && panel?.owner !== 'alert' && panel?.owner !== TARGET_EDGE_OWNER) continue;
      if (horizontalMotion) {
        if (panel.bottom > base.top - EDGE_MARKER_PANEL_GAP
          && panel.top < base.bottom + EDGE_MARKER_PANEL_GAP) {
          blocked.push([
            panel.left - base.right - EDGE_MARKER_PANEL_GAP,
            panel.right - base.left + EDGE_MARKER_PANEL_GAP,
          ]);
        }
      } else if (panel.right > base.left - EDGE_MARKER_PANEL_GAP
        && panel.left < base.right + EDGE_MARKER_PANEL_GAP) {
        blocked.push([
          panel.top - base.bottom - EDGE_MARKER_PANEL_GAP,
          panel.bottom - base.top + EDGE_MARKER_PANEL_GAP,
        ]);
      }
    }
    const t = edgeMarkerFreePoint(along, minT, maxT, blocked);
    if (t == null) { previousEdge = edge; continue; }
    marker.edge = labelEdge;
    if (edge === 'top') { marker.x = t; marker.y = margin; }
    else if (edge === 'bottom') { marker.x = t; marker.y = h - margin; }
    else if (edge === 'left') { marker.x = margin; marker.y = t; }
    else { marker.x = w - margin; marker.y = t; }
    return true;
  }
  return false;
}
