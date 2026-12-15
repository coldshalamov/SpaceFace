# Rendering

## Flight arrivals and fitted parts

After the first playable frame, [the renderer](../../src/render/renderer.js) checks
resolved spawn receipts against the live roster. A nearby arrival takes one place
in the existing mesh queue. Unknown identities and conflicting mounted occupants
still trigger a full reconcile. Distant bodies can enter range without another
spawn event. A moving body without a mesh gets a new check when it crosses a
64-unit cell, even with the camera parked. Periodic discovery still covers
neighbours without presentation rows. Releasing a streaming hold wakes discovery.

[The parts library](../../src/render/partsLibrary.js) tests each stationary hull
against the changed view before revisiting its pooled parts. Those parts keep
their matrices while the hull stays in view. Crossing the visibility boundary,
changing detail, fitting new parts, taking damage and repairing the ship all
refresh its submission. A held camera can still see a change of fittings.

## Package geometry after upload

Flight and previews can draw the same package on different WebGL renderers. After
upload, [residencyManager.js](../../src/render/residencyManager.js) can release CPU
arrays that the immutable package can supply again. Position, index and other
CPU-required attributes stay available. [packageCpuDetach.js](../../src/render/packageCpuDetach.js)
tracks which renderers have usable buffers for the released data.

A single-surface [crowd carrier](../../src/render/instanceLayer/instanceLayer.js)
registers its geometry as a view of the source. They share the package mark and
vertex buffers. The carrier owns its instance data and its own vertex array bindings.
An ordinary clone that copies the mark has no claim on the source's buffers.

Three can upload an empty array during projection, before the draw guard runs.
[The vendored uploader](../../vendor/three.module.js) reports the allocating renderer.
The guard skips that renderer's draw and queues a refill from the source package,
even when only a carrier is visible. A renderer with a valid upload keeps drawing
while the donor loads or if its layout fails validation.

After validation, `invalidateGeometryUpload` drops the empty allocation and clears
the source and view bindings on the affected renderer. The next upload uses the
restored arrays. Recovery never dispatches `dispose` on live geometry because
listeners use that event to retire dependent resources.
