// The current world pass already has the right target, lights and depth buffer.
// Draw only a missing owner here, with the same guards as a normal colour draw.
// Never publish a second scene root or change the next frame's instance slots.
export function submitResidentPicture(owner, picture, draw, boundary = null) {
  const { scene, renderer, cam } = owner;
  const before = renderer.info.render.calls;
  // A committed boundary has detached the outgoing silhouette. Compose its
  // local transform with the new pose without re-registering scene children.
  const parent = picture.parent;
  if (!parent && boundary) picture.parent = boundary;
  try { picture.updateWorldMatrix(true, true); }
  finally { picture.parent = parent; }
  function submit(node) {
    if (!node.visible && node !== picture) return;
    // Only an instance loan needs a direct draw when its carrier misses.
    // A static batch already contains its source geometry. The source nodes
    // stay attached for picking and bounds, and have no resident draw of their own.
    const proxy = node.geometry && node.material && node.userData.spacefaceInstanceProxy;
    // Glass needs the copied picture behind it, which only its own pass prepares.
    if ((node.isMesh || proxy) && !node.userData.sharedContactShadow && !node.material?.transparent
        && !(node.material?.transmission > 0)) {
      // A borrowed leaf may have layer zero disabled in favour of its pool.
      // The pool was checked for a *submitted* slot before reaching here.
      const visible = node.visible, mask = node.layers.mask, isMesh = node.isMesh;
      try {
        node.isMesh = true;
        node.visible = true;
        node.layers.enable(0);
        draw(node, scene, cam.obj, null);
      } finally {
        node.isMesh = isMesh;
        node.visible = visible;
        node.layers.mask = mask;
      }
    }
    for (let i = 0; i < node.children.length; ++i) submit(node.children[i]);
  }
  submit(picture);
  return renderer.info.render.calls > before;
}
