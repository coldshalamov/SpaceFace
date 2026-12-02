# CX-131: The title scene, decided. Camera, staging, light and the tug loop, in numbers (implements CX-054)

Chunk: H/I · Wave 3 · Owners: the title scene renderer, `src/ui/orrery/titleDoorsLayouts.js` (the doors stay as they
are), and CX-118's title row

## Staging (world units; the hull sits at the origin)
- **The deck:** a 600 × 400 WU hangar deck plate (the Foundry deck material), its edge 120 WU behind the hull, then the
  open hangar mouth.
- **The hull:** your last-flown hull (or the Kestrel), nose toward the camera's left at 30° yaw, landing gear down,
  engines idle (a dim plume flicker at 10% intensity).
- **The camera:** 35° pitch down from horizontal, 260 WU from the hull, 18 WU above deck height, framed so the hull
  fills the left-centre third. A slow drift of 4 WU over 20 s left to right, looping with an ease. No orbit, no cuts.
- **The work light:** one shadowed spot, `#ffd6a0`, from above and behind the camera's right. It lands on the hull's
  upper surfaces and pools on the deck (the braziers-on-wet-stone reference: the deck has roughness 0.45 so the pool
  reads).
- **Beyond the mouth:**
  - a wreck field of 30-40 instanced wreck pieces and rocks, drifting at 2-6 WU/s;
  - the deep blue-black sky (CX-118), with the emerald nebula band at 20% across the upper right.

## The tug loop (the verb in the first picture)
- Every 9-12 s (seeded, not random per frame): a distant tug at about 1,600 WU latches a wreck piece with a glowing
  cyan Line.
  - It swings it 120° over 3 s and releases.
  - The piece tumbles away (CX-013's look at distance).
  - The Line's glow lights the wreck faintly.
- No sound louder than ambience (CX-119: the title's pads), plus a faint distant twang on the release.

## The doors and text
The existing doors and layout are unchanged (CX-055's finish applies). The game's name sits top left as today. No new
text.

## Targets
CX-054's targets, plus a 12-frame filmstrip over 12 s in which one complete tug swing is visible.
