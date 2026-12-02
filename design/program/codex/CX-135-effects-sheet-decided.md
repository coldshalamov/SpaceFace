# CX-135: The effects sheet, decided. Size, life, count and colour for every common effect (implements CX-051/018/013)

**Director's note · 2026-12-02:** the Swarm rows of this sheet are folded into CX-018, whose second-pass review lists what already ships (three sizes of blow, the flash, the dust, the hull flash, the kill words). Build no row here that CX-018 lists as existing.

Chunk: H/B · Wave 4 · Owners: `src/render/vfx/**` and CX-051's six primitives. **Sizes** are in world units at the
game camera. **Lives** are in ms of the one world clock (CX-004). **Colours** come from the gun, power or faction
tables (CX-115, CX-052, CX-134).

| Effect | Primitive | Size | Life | Count | Colour | Light |
|---|---|---|---|---|---|---|
| Muzzle flash, light gun | cone | 6 long, 3 wide | 50 | 1 | gun tint | a point light of 40 WU for 50 ms (pooled) |
| Muzzle flash, heavy gun | cone | 14 × 8 | 90 | 1 | warm white | 80 WU for 90 ms |
| Hose stream | trail per tracer | 18 | 120 | every 3rd round | pale amber | none |
| Light hit | cone sparks | 4 | 120 | 4-6 | hot white → amber | none |
| Medium hit | sparks + plate dent decal | 6 | 200 (decal 4,000) | 8 | as above | none |
| Heavy hit | sparks + deck surface wave + the impact punch on the target (CX-018) | 10; the wave grows to 30 | 300; the wave 400 | 12 | as above | 60 WU for 120 ms |
| Kill, light hull | hull chunks + flash on the body | chunks 2-4; flash ≤ the hull radius | chunks 2,500 (cooling white-gold → ember); flash 60 | 6-10 chunks | white-gold | 90 WU for 150 ms |
| Kill, heavy hull | the phased breakup + soot + chunks | per hull | 600 + debris 6,000 | 14-20 | white-gold | 140 WU for 250 ms |
| Tumble smear (CX-013) | two trailing copies | the hull | 80 each | 2 | 30% and 15% opacity | none |
| Thruster plume | cone | 0.6-1.4 × the hull length (boost 1.4), ≤ 1.5× the hull | continuous | 1 per nozzle | engine tint | the deck pool when below 30 WU altitude |
| Line (latched) | arc | width 1.5-3 by tension | continuous | 1 | cyan core, white highlight | lights the target faintly |
| Line release twang | a trail along the tangent | 30 | 150 | 1 | cyan | none |
| Room machine kill | the machine's own effect (a press dust sheet, a furnace flare) | per machine | 300 | 1 | the machine's light | the machine's own light |
| Gravity well | lensing pocket + infalling debris | the event radius ×1.2 | continuous | 20 debris | none (lensing) | the disc light (CX-014) |
| Status: fire | flames on the hull surface | per hull | continuous | — | fire orange | 50 WU flicker |
| Status: cryo | frost sheet on the hull | per hull | continuous | — | ice blue | none |
| Status: shock | arc between hull points | per hull | 200 bursts | — | electric white-blue | 40 WU for 80 ms |

## Hard limits (per frame, at 50 bodies)
- **Particles:** ≤ 1,500 live.
- **Effect draws:** ≤ 40.
- **Effect lights:** ≤ 8, through the light pool (CX-052's single system).
- **Full-screen effects:** none, ever.
- **No ring** shapes. Waves sit on surfaces, as decals.

## Targets
CX-051's audit, plus a test that the table's values are what the code uses (one data file read by the effects; no
literals in effect code).
