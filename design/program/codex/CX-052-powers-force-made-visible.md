# CX-052: The five powers at the A-list bar. Force made visible, on surfaces and bodies

Chunk: B/H · Wave 3 · Owners: PR #1138's presentation (merged 2026-12-01 as `52b34cc22f`: `src/render/vfx/**`,
`src/render/forceLanguage/**`, the effects lab `status-lab.html`), PRO-POWERS-LOOK-1's receipt (Neon), and
POWERS-PHYSICS-1's receipt (DeepSeek)

## The truth
#1138 gave each power force, light and matter, but left gaps:
- "Pull's lens distortion is hard to distinguish";
- "Plow's thin edge, orange rim and grinding sparks are subtle";
- a light-pool gap (three shared lights cannot guarantee one lamp per simultaneous power);
- shaders that compiled on first use in the lab.

POWERS-PHYSICS-1 ships a cooldown fix and puts Pull, Shove and Pin tuning behind `powersPhysicsV2` (default off).

## Look targets (exact colours from the external job, keep them)
- Pull `#d9c8ff`: an inward refraction lens at the well that visibly bends the scene; violet source; inward debris
  streaks.
- Shove `#ffd9a0`: three disconnected pressure-front segments travelling outward; warm bow light on the surfaces they
  sweep.
- Pin `#9ff7ff`: a travelling bolt, a stake landing with a flare, and a taut cable; the held ship's engine visibly
  struggling.
- Bomb: a red lamp `#ff5a3c` blinking on its host, then a localized fireball, one room-light pulse, a deck scorch,
  and momentum-carrying debris.
- Plow: arcs `#8fd8ff` from both bow prongs to every captured rock, a warm rim `#ffb35c` on captured rocks, grinding
  sparks, and energized trails on launched rocks for 3 s.

## Build
1. Fix the gaps above, each with a filmstrip at the real game camera.
2. **Decide `powersPhysicsV2`.** Run the CX-007 bots both ways on rounds 1-10. If V2 raises the Conjurer's ten-second
   test score and room-kill share without trivialising rounds (round lengths stay within 60-150 s), make it the
   default. Re-record the golden and say why.
3. **Cost:** at most 1 light and 6 draw calls per power, and 0 first-use compiles (prewarm through the title, CX-002).

## Targets
| Target | Measure |
|---|---|
| Each power's 6-frame filmstrip passes the checklist: shape, light on a body, matter moving, colours, no ring, no full-screen flash, readable at the camera | the frames |
| ≤ 6 draws and 1 light per power, with 50 affected bodies | the renderer counters |
| 0 program compiles at the first cast of each power in a real Swarm run | the counters |

## Don'ts
- No rings (Pull's well is a lens, not a circle). Effects off leaves bodies moving identically.

## Lead note (2026-12-01 evening): reconcile two light-pool fixes, and keep ONE
- After master merged #1138 at `52b34cc22f`, Pro kept working on `pro/powers-force`. Its log ends with a bounded
  light pool ("a 35-light pool", "implemented 16-slot cap"), so it guarantees a lamp to every simultaneous power.
  Fetch the branch and list the commits after `fb942e60da`.
- Master already fixed the same gap a different way: PRO-POWERS-LOOK-1's critical tier with same-frame preemption
  (`7eb6ccbf12`; its receipt in `.devshots/director/marathon/`).
- **Rule (one system per idea, CX-081):** measure both in a real Swarm r5 capture with 3 powers firing at once.
  - Count the powers whose light lands on a body, and the frame time.
  - Keep the better one and delete the other.
  - If Pro's later commits also carry other fixes (lab warm-up omissions, the Pull lens width), cherry-pick those
    separately, each one measured.
- PR #1138 itself shows merged, so the later commits need their own small PR or a local merge.
