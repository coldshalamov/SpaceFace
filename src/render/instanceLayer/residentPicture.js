// The current world pass already has the right target, lights and depth buffer.
// Draw only a missing owner here, with the same guards as a normal colour draw.
// Never publish a second scene root or change the next frame's instance slots.
export function submitResidentPicture(owner, picture, draw) {
  const { scene, renderer, cam } = owner;
  const before = renderer.info.render.calls;
  picture.updateWorldMatrix(true, true);
  function submit(node) {
    if (!node.visible && node !== picture) return;
    if (node.isMesh && !node.userData.sharedContactShadow && !node.material?.transparent) {
      // A borrowed leaf may have layer zero disabled in favour of its pool.
      // The pool was checked for a *submitted* slot before reaching here.
      const visible = node.visible, mask = node.layers.mask;
      try {
        node.visible = true;
        node.layers.enable(0);
        draw(node, scene, cam.obj, null);
      } finally {
        node.visible = visible;
        node.layers.mask = mask;
      }
    }
    for (let i = 0; i < node.children.length; ++i) submit(node.children[i]);
  }
  submit(picture);
  return renderer.info.render.calls > before;
}
