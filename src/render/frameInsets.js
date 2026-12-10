// The part of the screen the HUD covers, in NDC fractions per side. The camera reads it to fit a
// locked shot into the open part of the frame; the HUD side writes it (setFrameInsets). The camera
// never touches the DOM. One record, mutated in place: no allocation per frame.

const SIDE_MAX = 0.30;
const LEFT_RIGHT_MAX = 0.45;

const record = { top: 0, bottom: 0.14, left: 0, right: 0 };

function side(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < 0 ? 0 : n > SIDE_MAX ? SIDE_MAX : n;
}

export function setFrameInsets(rec) {
  if (!rec) return record;
  let left = side(rec.left, record.left);
  let right = side(rec.right, record.right);
  const sum = left + right;
  if (sum > LEFT_RIGHT_MAX) {
    const k = LEFT_RIGHT_MAX / sum;
    left *= k;
    right *= k;
  }
  record.top = side(rec.top, record.top);
  record.bottom = side(rec.bottom, record.bottom);
  record.left = left;
  record.right = right;
  return record;
}

export function getFrameInsets() {
  return record;
}

/**
 * The uncovered part of the screen as an NDC rectangle ({left, right, bottom, top} in -1..1, y up),
 * written into `out` (allocated by the caller once, reused every frame). Screen-space drawers such as
 * the telekinesis box project these four corners onto the ground plane and draw only inside them, so
 * nothing runs under the HUD panels.
 */
export function frameInsetNdcRect(out, insets = record) {
  const o = out || {};
  o.left = -1 + insets.left * 2;
  o.right = 1 - insets.right * 2;
  o.bottom = -1 + insets.bottom * 2;
  o.top = 1 - insets.top * 2;
  return o;
}
