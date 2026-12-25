/**
 * Install once per document. Pass a function for interpolated sheets so a
 * module import or a repeated mount never constructs unused CSS. The DOM
 * holds the installed text. Return its element only on the first mount.
 */
export function ensureStyle(doc, id, css) {
  if (!doc?.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  if (doc.getElementById(id)) return null;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = typeof css === 'function' ? css() : css;
  doc.head.appendChild(style);
  return style;
}
