# CX-042: Stations are lit places you arrive at. Helios first, from the approach to the berth to the screens

Chunk: D/H · Wave 4 · Owners: the station scenes (`src/render/**` station sets, the docking cradle
`src/render/dockingCradle.js`), the station UI (bench `station-dock`, `station-hub`), and ADV-BERTH-1's receipt

## The truth (2026-12-01)
Docking works (ADV-BERTH-1). The station screen has a strong generated-art backdrop (Helios Station, the job, market,
shipyard and people cards). The 3D approach had floating props (fixed) and a flat dark slab at the berth (CX-053). The
reference: Freelancer's sunlit station before an emerald nebula.

## Build
1. **The approach:**
   - Helios is lit like a place: its own sun key on one face, work-lights in the berth, traffic ships with running
     lights moving in lanes (calm, R11);
   - the berth reads as a mouth you fly into, with a single clean guide (ADV-BERTH-1's settle mark);
   - your ship's own light lands on the berth deck as you arrive (CX-015).
2. **The dock moment:** the clamps close (an animation on the cradle), the lights shift to the berth's interior, then
   a fast crossfade to the station screen. ≤ 1.5 s, never a cut to black.
3. **The station screen** keeps its layout (polished per CX-055). Its backdrop matches the 3D station you just flew
   into (same silhouette and palette): regenerate or choose art consistent with the model.
4. **Every first-hour station** (Helios plus the towns, CX-031) meets 1-3.

## Targets
| Target | Measure |
|---|---|
| Approach filmstrip (12 frames over 20 s): a lit place, no floating props, one guide | the frames |
| Dock → screen in ≤ 1.5 s, with no black frame | the probe |
| 0 placeholders in the approach (CX-053's census) | the census |

## Don'ts
- No ring around the berth. No bloom blobs for lights.
