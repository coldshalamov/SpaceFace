// The punk smiley spray tag. One element, one stylesheet (styles/brand-mark.css), three variants:
// 'title', 'death', 'veil' (the veil's copy is static markup in index.html and carries the same classes).
export function createBrandMark(doc, variant, { spray = false } = {}) {
  const mark = doc.createElement('span');
  mark.className = `sf-mark sf-mark--${variant}${spray ? ' sf-mark--spray' : ''}`;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}
