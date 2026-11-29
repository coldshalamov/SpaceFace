const parkedCanvases = new WeakMap();

/** The caller owns the acknowledged WebGL loss and the cover over this canvas. */
export function releaseParkedCanvasBacking(canvas) {
  if (!canvas?.style || parkedCanvases.has(canvas)) return;
  const { style } = canvas;
  parkedCanvases.set(canvas, {
    visibility: style.getPropertyValue('visibility'),
    priority: style.getPropertyPriority('visibility'),
  });
  style.setProperty('visibility', 'hidden', 'important');
  canvas.width = 1;
  canvas.height = 1;
}

function applyPresentationStyle(canvas, originalStyle) {
  if (originalStyle.visibility) {
    canvas.style.setProperty('visibility', originalStyle.visibility, originalStyle.priority);
  } else {
    canvas.style.removeProperty('visibility');
  }
}

export function restoreParkedCanvasVisibility(canvas) {
  const originalStyle = parkedCanvases.get(canvas);
  if (!originalStyle) return;
  applyPresentationStyle(canvas, originalStyle);
  parkedCanvases.delete(canvas);
}

export function clonePictureCanvas(canvas) {
  const copy = canvas.cloneNode(false);
  const originalStyle = parkedCanvases.get(canvas);
  if (originalStyle) applyPresentationStyle(copy, originalStyle);
  return copy;
}
