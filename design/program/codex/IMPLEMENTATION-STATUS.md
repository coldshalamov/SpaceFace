# Current build plans - implementation status (2026-12-03)

> **VOID GATES · lead, 2026-12-04.** Every "Stage 0 ledger", "three runs", "subtraction runs", "matched pairs",
> "accepted only with frames/measured targets" and "FAIL until measured" requirement in this library is withdrawn.
> Those gates were the lead's mistake: they turned two days of Codex and both T4 VMs into capture loops while the
> game barely changed. AGENTS.md "Spend effort on changes, not proof" governs: a job changes the game, names the
> number it moves and its budget, and measures once before and once after. Only the speed plan is active until the
> perf-crowd number moves; the rest of this library is parked as reference.


> **2026-12-04 restart point:** both Codex threads ended on the usage limit at 01:11 ET.
> [`HANDOFF-2026-12-04.md`](HANDOFF-2026-12-04.md) records the exact stopping point, the two
> validated but uncommitted fixes, the 29 unreviewed VM PRs, the uncommitted graphics bank and
> the next-owner briefs. Read it before taking work.

> **NOT DONE. REQUIRES FURTHER REVIEW BY ANOTHER AGENT.** Three independent adversarial reviewers
> each returned **9 FAIL / 1 PASS** across the ten landed plans. The one pass is **CX-144**. Every
> other plan still misses the Director's bar on a measured target or on the evidence the plan
> itself requires. This page is the handoff, not a completion claim.

Scope: the twelve plans marked `Director's cut · 2026-12-02` in this library. `WISH-THE-REPLAY.md`
is the separate reserved brief and is not part of this set. Nothing below is a reason to reinterpret
a target; **FAIL** means the plan is not done.

## Review round 1 (three independent reviewers)

| Reviewer | CX-010 | CX-018 | CX-019 | CX-024 | CX-106 | CX-113 | CX-131 | CX-138 | CX-144 | CX-181 |
|---|---|---|---|---|---|---|---|---|---|---|
| A | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | **PASS** | FAIL |
| B | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | **PASS** | FAIL |
| C | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | FAIL | **PASS** | FAIL |

All three agree on the deciding facts: **Easy throws land ~5% (median 0%)**, **Again is 14.2 s**,
**room kills are 0%**, **Iron Maw has never been flown by a pilot**, the **camera before/after strip
does not exist**, the **Foundry value order is unproven**, and the **HUD inventory is partial**.
They also agree CX-144's choosing rules are implemented and seeded-tested with the card face
untouched.

## State at a glance

| Plan | Review verdict | Landed | What is proven | What is still open |
|---|---|---|---|---|
| CX-001 sixty on the laptop | **FAIL** | `41016d3cfc` | three 120 s captures, CPU split, six ablations, 148 draws, 11 lights | 22.2 fps p50 45.08 ms; worker p95 14.47; stage 2 instancing; the 60 fps target |
| CX-010 the Line | **FAIL** | `f5898b4543`, `1c84cbfbae` | four measures, Easy 140 ms/72 WU, ghost fix, photos | **Easy hit 1/20 (5%, median 0%)**, first throw 25.3 s in one run, 69% messy, widening gate violated |
| CX-018 impact | **FAIL** | `fcb4ecc547`, `0b2076ee88` | 8%/16% squash, throwable wrecks, Pile-up, scrap vacuum, one SHIELDS DOWN in code | six-round pace protocol, a frame with the shield break, per-frame descriptions |
| CX-019 camera | **FAIL** | `484bae6495`, `ff1038dd8a`, `28f96d9a83` | 130 legacy tests, CX-019 harness, aim lead, safe rect, speed/boost, Gyre, Adventure release zoom | before/after 12-frame strip, 20% total-offset cap/panel boxes, 7.5% hull harness, Settings Standard/Close, door framing, throw follow |
| CX-024 Run over | **FAIL** | `dbe02b97cb` | three figures + deltas, early/win shots, filled panel at 1280 | **Again median 14.2 s vs 3 s**, 1920 right half still sparse, no compile/request counters, no ten-Again soak, best-moment still |
| CX-106 first five minutes | **FAIL** | `181146ea5b` + earlier, `8becfdc4ce` | setup number, Dart, wall-gun price, press routing, rope answer, silence from Kiln at the round-one intro and clear | setup hull reframe, beat harness/`beats.json`, river-under-hammer, room-kill share 0%, filmstrips |
| CX-113 Iron Maw | **FAIL** | `74f7aa309a` | bite table, 5 s window, 120 s rule, slugs, food, stun, death, Kiln lines | **zero pilot runs, zero frames**, no win rate/time/swallows, guns-only cap |
| CX-131 title | **FAIL** | `e9a6fcd778` | still at opacity 1 for 12 s, flat draw count 63→63, probe green | hall-claim assertion after Swarm launch, re-shot `title`/`title-save`/`mainMenu`, button walk, veil before/after |
| CX-138 HUD | **FAIL** | `dbe02b97cb` | plate seat, hidden-HUD guard, Lamina mount, rail, panel width | full inventory test, `integrity` state shots, live ship-under strip, 1024 fit, coverage |
| CX-144 cards | **PASS** | `38963ebfe6` | synergy card, unused-verb wild slot, 78 tests, face untouched | none in this pass |
| CX-181 Foundry | **FAIL** | `ff1d5c207e`, `ac30ab0a9b`, `74f7aa309a`, `f1bded6a67` | press at (0,430), one killing law, 2.5× payout, 1040×800 bake, sodium/fire ramps, door cues | value order, current first-control frame after the light/body commits, press/crusher/door strips, tally legibility, room-kill share, draw budget |
| CX-182 floor | **FAIL** | `f1bded6a67` | 371 marks/one draw, round-3 shadows, real filmstrip, three runs | p95 0.32 ms (target 0.3), chip p95 1.37 ms (target 1.0), Step 0 deliberately skipped, 512 reuse only unit-tested |

## What changed after the review
- CX-018 now uses the plan's 8% solid / 16% crushing and 3%/5% overshoot; stale Focus comments fixed.
- CX-019 restores Adventure's earned-release zoom (0.06–0.14) and keeps Swarm zero-offset; 130
  camera tests and the release/feel tests are green.
- CX-181 press moved above the start, withdrawn hazards removed, 2.5× payout proven; 1040×800 bake
  measured at 124.7 ms; door sound added.
- CX-182 receipts are real: 371 marks, round-3 shadows, eight-moment filmstrip.
- CX-024 and CX-138 landed; CX-144 passed all three reviewers.
- `check:crucible:run` is 14/14; `check:sim` is unchanged; the course golden is re-recorded for the
  intended round-3 Dart debut.

## Follow-through on December 3

- **CX-001 and CX-002.** Foundry ran at native 1280 × 720 with a 1:1 scene raster on Intel D3D11. The opening shader cohort covered 385 subjects in 314 compile calls and all first-draw checks found ready programs. The ordinary renderer also shares paired Wasp nozzle geometry and refreshes shared native instance transforms once per owner. The latest complete cadence sample in this slice had a 66.7 ms p95 submission gap and about 0.91× requested world pace. These changes have no matched live speed verdict yet.
- **CX-001 follow-up.** The live draw guard checks one resident upload for a texture shared by consecutive roughness, metalness, and ambient-occlusion bindings. It still reads each live binding and rejects a replacement map without its own proof. The detached texture and draw-guard suite passes 68 tests. Native frame cadence is still open.
- **CX-001 Foundry sectors.** The static prop draw now selects a resident index span whenever visible sectors are adjacent in the existing buffer. Sparse selections can still repack the prefix. The fixture compares every visibility mask in order against the prior path. Its adjacent-sector sweep issued zero index-update requests where the prior path issued six, with one draw and the same index allocation. Native cadence is unmeasured.
- **CX-002 setup warm.** In the [cold Foundry capture](../../../.devshots/play-route/cx024-native-settled-opening-roots/report.json) the broad cook spent 33.96 seconds and its overlapping stock stage spent 29.77 seconds. Foundry setup now queues its selected starter first, then decodes one canonical geology package at a time. The event identifies the selected arena explicitly. Focused checks cover switching to another arena in Helios, leaving setup, and launch joining the same decode before upload. A matched launch measurement is still needed.
- **CX-002 shader setup.** The same cold capture issued 316 color compile calls for 378 subjects. `f135badfa3` extends the existing loading-only grouping to dormant mesh leaves without changing the individual subjects, reveal, or first-draw requirements. The focused 32-leaf fixture now uses five lighting setups instead of seven. In the [later native route](../../../.devshots/play-route/cx138-palette-native/smoke-trace.log), recorded before the grouping change, Foundry reached flight 65.16 seconds after setup and the Adventure veil lifted after 40.62 seconds. A matched launch comparison remains open.
- **CX-002 scratch residency.** The buffer and first-flight effect cooks no longer reveal and restore live scene roots to upload their buffers. Startup residency already collects dormant drawables and uses scratch meshes. The focused check observed the original index, vertex, and instance buffer uploads, including a dormant indexed mesh whose range had started past its last index. Retired and failed submissions restore temporary state and do not stamp readiness. Native launch impact remains unmeasured.
- **CX-004 flipbook residency.** The archived ring and wisp each kept 4 MiB of decoded image data attached at 150 seconds into flight. Verified startup uploads now let those dormant sheets release their decoded images before first use. The fixture covers other upload leases, stale or missing GPU records, and refilling from the original URL when the upload is lost. Live memory remains unmeasured after the change.
- **CX-003.** Incoming mass warnings choose the earliest valid body in the physics index walk. The code drops the temporary contact records and the later ranking, winner lookup, and cleanup walks. The [Round 12 input tape pair](../../../.devshots/sim-bench/cx003-incoming-cue-round12-pair.json) applied all 161 commands per arm and kept the same state hash and population. The [populated Adventure pair](../../../.devshots/sim-bench/cx003-incoming-cue-adventure-pair.json) also kept both hashes. Round 12 step p95 was 12.40 to 12.86 ms and p99 was 21.10 to 17.83 ms. Adventure step p95 was 24.02 to 22.36 ms. These single headless pairs establish matching outcomes and mixed step timing. The live cadence target remains open.
- **CX-003 body sleep queries.** Before the native solve, a second pass reuses an awake answer for the same body if the first pass already read it. A sleeping body, an invalidated body, and the post-solve pass still get fresh checks. In the eight-tick fixture the four continuously awake bodies each need 16 sleep queries instead of 24. The [Round 12 tape](../../../.devshots/sim-bench/cx003-pre-solve-awake-round12-372b72acf1.json) and [ordinary Adventure](../../../.devshots/sim-bench/cx003-pre-solve-awake-adventure-372b72acf1.json) kept their state and population hashes. Displayed frame-time impact remains unmeasured.
- **CX-003 static dressing.** The rendered dressing keeps its existing pose updates. Its physics layer now changes only for collidable state. In the authored Helios ghost-spin fixture, eight cosmetic updates dropped unchanged fixed-body reconciliations from 192 to zero. Solid movement and transitions still refresh the layer. The [populated Adventure pair](../../../.devshots/sim-bench/cx003-dressing-static-adventure-a8be2e77dd.json) kept matching state and population hashes through 360 ticks.
- **CX-003 body sync and kill work.** An empty SG-02 rebuild queue stops one map lookup per eligible body. Mining now resolves the recorded wreck identity without building a second cargo and salvage record. The same Round 12 tape applied all 161 inputs in both arms with matching opening and final digests and event counts. The 47-A reload golden also matched all 20 runs.
- **Adventure collision.** The Answering Buoy's retained native shape turns with the hull. At the authored Helios placement, two projectile paths now agree with the visible pose after 600 ticks of rotation, keeping the native body and its handle.
- **CX-010.** The gold cue follows the aimed life or current aimed point. Armed cuts require the payload itself to move, and points already inside it cannot claim a future hit or prevent a manual release. In the [pre-fix Easy replay](../../../.devshots/codex/CX-010/easy-seed73311-native-contacts.json), 0/8 qualified throws landed. Two of three apparent blockers came after the payload was relatched. The scorer now ends credit on a same-life relatch or a new release. The third was a station hit from an already off-solution release. The post-fix hit rate remains open.
- **CX-010 field preview.** The ghost and the receipt now end at the first predicted contact. The saved Wasp example touches in 0.845 s, and its old preview passed that point by 63.34 WU. The route advisory still receives the full timed samples. The [Round 12 tape comparison](../../../.devshots/sim-bench/cx010-field-contact-round12-pair.json) kept the outcome and population hashes. The host was busy during that comparison, so it is outcome evidence only. The cause of the saved native miss and the Easy hit rate remain open.
- **CX-024.** Again skips unused hidden roster preparation and campaign autosave capture. The resident path uses one scene walk to check detached textures and geometry when textures need no refill. The [first native replay](../../../.devshots/play-route/cx024-native-hud-and-resident-rehearsal/report.json) reached submitted thrust in 3.97 seconds and spent 1.26 seconds sealing the first picture. A later change skips bounds checks for already-settled meshes without a pending detail change. The focused fixture saw four world-matrix refreshes fall to zero for a settled mesh and a live detail transition still hold admission. The [later native replay](../../../.devshots/play-route/cx024-native-settled-opening-roots/report.json) reached submitted thrust in 4.52 seconds, including 67 ms from input to submitted motion, and spent 1.41 seconds in sealing. These runs used different revisions. The native result remains above 3 seconds and a matched timing benefit is unverified.
- **CX-024 restart soak.** Ten ordinary T4 attempts had a 3.45 s median and 5.23 s worst case. A later trace reached control in 3.394 s and named the two slurry-tank Taps as seal blockers. The current code can carry proven Tap program and resource preparation across Again and still requires each new pad's own attached draw. The native reuse and time-to-control comparison are queued. [Ten attempts](../vm-results/t4-again-a.md) · [Pad trace](../vm-results/t4-again-pad-phases-a.md)
- **CX-106 Round 4.** The contextual Shove hint uses the current binding and tells the pilot to put the Wasps between the ship and the press. That is the direction in which the radial force can push them. The hint and binding pass the focused teaching fixture. Player kill share and the captured moment remain open.
- **CX-113.** The seeded headless pilot can enter the real Round 5. The first full pilot run crashed on a live Dart swallowed while the Maw was stunned with no recovery record. After the fix, the ordinary Rigger cleared seed 73311. The Maw died after 14.67 seconds with six swallows. The [same-seed provenance run](../../../.devshots/codex/CX-113/iron-maw-ordinary-seed73311-provenance.json) found five swallows with no player credit, including one of the Maw's own shells. The other body was shot by the pilot. No confirmed throw fed the Maw in this sample. The 60–90 second median target and the live fight strip remain open.
- **CX-113 follow-up.** A lunge could sweep the mouth over parked bodies and supply their apparent intake speed. The jaw still tests contact in the moving mouth's frame, and now qualifies the body's own swept speed against the 80 WU/s requirement. In the [same-seed replay](../../../.devshots/codex/CX-113/iron-maw-ordinary-seed73311-body-speed.json), the ordinary pilot cleared Round 5 and the Maw survived 62.68 seconds with seven swallows. This is one headless fight. Pilot credit, the distribution over seeds, and the live fight strip still need measurement.
- **CX-181 and CX-138.** The fully lit steel deck is less bright under the pilot. The instrument island, compact status plates and event banner share cool translucent glass in the [native Again frame](../../../.devshots/play-route/cx024-native-hud-and-resident-rehearsal/04c-again-controlled.png). The darker minimap preserves map contrast. The level and score plates now use cool edges, and shared receipt and utility plates use the same glass. Warm highlights flag scrap, rewards or threats. The bake still produces the same native-resolution bytes. HUD receipt placement reuses fresh alert bounds through the first solver read. The full value-order, first-control landmark and HUD states are still open.

## What would make the failures pass
- **CX-010:** find why releases are `blocked` (7/20) and make Easy throws land ≥55% within 2 s,
  first throw ≤25 s; do not widen again.
- **CX-018:** six alternating real-game rounds with ticks dropped/min and 5th-centile world speed;
  capture a real shield break with one `SHIELDS DOWN`; describe the bend strips.
- **CX-019:** same-route 12-frame HEAD-vs-working strip; 20% total-offset cap and panel/minimap
  boxes; 7.5% hull harness; the four small adds.
- **CX-024:** cached Again to ≤3 s (median ≤2 s), compile/request counters, ten-Again soak, 1920
  right-half fill, best-moment still.
- **CX-106:** reframe the setup hull; build the beat harness and 20-run table; author the river
  under the hammer; get room-or-throw ≥50%; filmstrips.
- **CX-113:** run the ordinary 10 and perfect 10, record win rate/time/swallows, and capture the jaw
  and death strips.
- **CX-131:** assert the hall claim on a real Swarm launch; re-shoot the three title benches; walk
  the controls.
- **CX-138:** finish the inventory test and the `integrity`/ship-under/1024 shots.
- **CX-181:** sample the five value-order points on a current frame; capture the press/crusher/door
  strips and tally at the play camera; measure room share and draws.
- **CX-182:** meet the p95 bars or write the miss; prove 512 reuse live.
- **CX-001:** stage 2 instancing and the four-light pool; the measured order says lights before the
  static room; 60 fps remains far away.

## Checks run
- `npm run check:camera` — 45/45 plus probes.
- 130 named camera tests; 7 CX-019 tests; 31 feel/release/shake tests.
- `npm run check:crucible:run` — 14/14 suites.
- `npm run check:foundry-ibl` — 16/16.
- `npm run check:sim` — deterministic, `1abc1d30…` unchanged.
- `npm run check:play-route` — Swarm green; Adventure sim 0.505× under the shared host load.
- `test/swarm-feedback-priority.test.mjs` passes all three checks in Chromium. During a fight, a real repair cell's restored hull appears after the kill card, and danger keeps voice priority.

## Deliberate deviations
- **CX-182 Step 0:** skipped because Part 1's laid outline shadows supersede the blob; adding both
  would double-darken.
- **CX-113 later bosses:** only the Iron Maw; the five later sheets are below the line.
- **CX-131 step 3:** reserved to `WISH-THE-REPLAY.md`.
- **CX-019 Add 2-4:** not built.

## Label
**This is the current handoff. The next agent should treat the FAIL rows above as the work queue,
not as stale claims. The three reviewers agree the game boots, titles, sets up Swarm, flies,
fights, dies and returns; they also agree nine plans are not at the Director's bar.**
