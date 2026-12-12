// Both doors compile the same stat sheet they fly. The renderer receives a borrowed pose only,
// never the player's mutable fittings array or the authority to install a part.
const compact = n => String(Math.round(n * 10) / 10);
export function rigReadout(before, after = before) {
  if (!after || !before) return '';
  const stat = (sheet, key) => sheet.stats.find(s => s.id === key)?.raw ?? 0;
  const line = (name, a, b) => name + ' ' + compact(a) + (compact(a) === compact(b) ? '' : ' → ' + compact(b));
  return [
    line('Mass', before.detail.mass, after.detail.mass) + ' t',
    line('Handling', stat(before, 'handling'), stat(after, 'handling')),
    line('DPS', stat(before, 'firepower'), stat(after, 'firepower')),
  ].join('   ·   ');
}

export function createRigPreview({ fitted, preview, paint }) {
  let active = null;
  function clear() {
    active = null;
    paint(fitted, rigReadout(fitted.sheet), false);
  }
  return {
    focus(part) {
      if (active === part) return;
      const pose = preview(part);
      if (!pose) return clear();
      active = part;
      paint(pose, rigReadout(fitted.sheet, pose.sheet), true);
    },
    clear,
  };
}
