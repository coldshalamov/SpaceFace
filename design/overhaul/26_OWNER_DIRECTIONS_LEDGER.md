# 26 — Owner directions ledger (every idea, where it lives, whether it is done)

The owner, 2026-11-30: "I don't want you to get focused on one thing I've told you and not pay attention to the others,
they should be recorded ... don't make it so the thing I told you 5 messages ago gets lost and not done so then I might
as well have not said it at all." This page is the one list. Every direction the owner gives lands here the same hour
with its home (ruling, plan row, packet, seat) and its status. The lead updates it at each landing. Nothing is removed
until it is DONE and seen working on a real frame; "queued" is not done.

Status words: DONE (landed + seen) · LANDED (in master, not yet seen live) · IN PROGRESS (a seat is on it) ·
QUEUED (packet written, seat assigned) · RECORDED (idea kept for later; no seat yet).

## Standing rules (always apply)
| # | Direction (owner's words, short) | Home | Status |
|---|---|---|---|
| S1 | Performance and stability first: no hitches, nothing moving at different speeds | plan 25 A/B; memory | standing (00:50: Again fixed twice; the veil lifts only onto smooth frames; launch-press and first-launch post-lift frames → HITCH-HUNT-3) |
| S2 | "We just can't have invisible objects" — widen the loading radius if nothing smarter works | plan 25 A; VISIBLE-1/2 | standing |
| S3 | No runtime adaptive quality; one preset, make it run correctly | memory owner-rule-no-runtime-adaptive-quality | standing |
| S4 | Never write the word "demo" on anything | marathon memory | standing |
| S5 | Smooth play is never traded for load time ("I'd rather wait 2 minutes") — and do better on both | ruling R27 | standing |
| S6 | Bounded places have gravity; open space is space; every place commits to what it is | ruling R26 | standing |
| S7 | Physics must never look janky — real rigid-body physics only | ruling R26 (2) | standing |
| S8 | Hill-climb every place/moment to the experience it is reaching for; notice half-ideas yourself | R26 (3); memory | standing |
| S9 | Prefer one good system to five; steady repo cleanup so agents stop getting confused | AGENTS.md; plan 25 I | standing |
| S10 | Act as an equal creative partner; never ask him to judge technical risk; finish the task | CLAUDE.md; memory | standing |
| S11 | Seats: Devin SWE-2.1 Max (2 at once), DeepSeek (OpenCode Go acct 2), Ember (fast investigator; bad at 3D), Neon/agy for 3D animation iteration, Claude subagents (Opus review, Sonnet simple) | memory | standing |

## Directions given 2026-11-30 (first-hour marathon)
| # | Direction | Home | Seat | Status |
|---|---|---|---|---|
| 1 | First hour professional; the show is 2026-12-01 evening | plan 25 | lead | IN PROGRESS |
| 2 | Swarm's first 15 minutes are the hook; a newcomer must survive Easy | D9 / SWARM-SURVIVE-1 | deepseek | LANDED 765e08551b |
| 3 | Adventure's opening | E5 ADV-PICTURE-1; K5 ADV-HARBOUR-1; ADV-HARBOUR-2 | devin3 | LANDED (seen live 16:20: station not in first frame, caption on freighter, hub ring → ADV-HARBOUR-2 QUEUED) |
| 4 | UX, controls, global polish; the dev pill/hitch toast off for players | F rows | various | LANDED F7; rest QUEUED |
| 5 | Repo cleanup ("5 systems where 1 would do"); refresh ORIENTATION/MODULE_MAP | CLEANUP-1 c21d690e87..cf8f49b26e; doc 27 duplicate-system map; doc 28 perf targets | ember | LANDED (I1–I7; consolidation itself is the after-show queue in doc 27) |
| 6 | The Foundry is an enclosed hall, not a deck that falls off into space | FOUNDRY-HALL-1 (receipt in .devshots/director/marathon/) | Opus builder | LANDED (closed level, Doors Open on camera, boss through the gate; lead saw frames; final machine-tone pass + playable pending) |
| 7 | The Foundry is 5x the size of the first bounded hall (a real level) | FOUNDRY-HALL-1 | Opus builder | LANDED (~5200x4000, 166 machines in bays, wings, freight tunnels) |
| 8 | Bounded levels have downward gravity: blasted things fall to the floor, ships hover; reusable for planets | FLOOR-GRAVITY-1 (13 commits; switch floorGravity OFF) | Opus ×2 → deepseek #3 | IN PROGRESS (holds headless + playable 18/18 with it ON: no physics tail, debris sleeps, no launches, nothing leaves the world; left: proving frames, gate on a quiet machine, slow-throw reach (lead: loft 90); decision 12-01 12:00) |
| 9 | Gravity must not be janky (real physics) | FLOOR-GRAVITY-1 no-jank bar | Opus builder #2 | IN PROGRESS (law OFF unless the bar holds by 12-01 12:00; continue #2 02c5c38702) |
| 10 | Find what else is obvious that we're not seeing (experience audit) | plan 25 K | lead | DONE (audit); K4 SWARM-FIRST-RUN-1 LANDED (real rooms, Kiln host plate, level-up in the breath); K5 ADV-HARBOUR-1/2 LANDED; K6 TITLE-ATTRACT-1 landed unseen (lead verifying); first fight/jump → ADV-FIRST-FIGHT-1 QUEUED |
| 11 | Loading shorter without ever costing gameplay smoothness | R27; LOAD-1 9d8becaffe e6b2dc122b | deepseek | IN PROGRESS (LOAD-1 PARTIAL: first picture before the stock, bigger GPU/HTTP caches; round-6 title→control 45→36 s, launch→title 28.8 s. LOAD-2 f662529265 running: the title warms the round-1 ships/rocks so title→Swarm ~21 s → target ≤ 6 s) |
| 12 | Find the "dumb things" computed for nothing; deterministic-until-touched for off-screen things | waste hunt report (lead resume 15:10); SIM-WASTE-1; hall pieces → FOUNDRY-HALL-1 | deepseek; Opus builder | REPORT DONE; fixes QUEUED (dormant shelving already exists for bodies — systems/plants next) |
| 13 | A lean player build/launcher and a dev build/launcher; pick the fastest runtime (Electron/Chrome/…) | PLAYER-BUILD-1 8f7c8fa30a; plan J4 | deepseek | LANDED build + launchers; Electron chosen on smoothness (R27): 94–114 vs 132–134 frames over 50 ms/min; Chrome loads 1.7–2.7 s sooner. Receipt in the PLAYER-BUILD-1 run folder |
| 14 | Hit flash goes flat white and wipes the texture | 225c94f212 | lead | LANDED (not seen live) |
| 15 | Striped/ribbed surfaces; bodies sinking in and violently repelled | HIT-FEEL-1 item 3 | devin3 | LANDED (stripes = coplanar pillar caps, fixed; seen in after-frames) |
| 16 | Shots landing must feel visceral, calibrated, satisfying | HIT-FEEL-1 | devin3 | LANDED (material + force-scaled impacts and audio; Bruiser/rock sequences not yet looked at) |
| 17 | Knocked-off-line enemies TUMBLE end over end, bowling balls until they recover | TUMBLE-READ-1 2ef45e5bbf | devin3 → neon2 | LANDED pass 1 (2ef45e5bbf); TUMBLE-ANIM-1 on Gemini Neon (owner's pick): impulse-driven spin-up, bowling-ball collisions, RCS-fought recovery; judged in frame sequences |
| 18 | A satisfying vanquish (flames, pieces) when enemies die | VANQUISH-1 293f3ab620..7eea0e4d1a | devin3 | LANDED (flash, seam fire, slabs with momentum, class-scaled, audio; boss death not yet seen live) |
| 19 | Debuffs like burning; a flamethrower / fire-AoE gun; weapon variety as a rich vein | plan 25 K (after the show) | — | RECORDED |
| 20 | Every other Swarm arena commits to inside-with-gravity or open-space-with-an-edge | plan 25 K (after the show) | — | RECORDED |
| 21 | Planet surfaces later reuse the gravity law | FLOOR-GRAVITY-1 design | — | RECORDED |
| 22 | Speed: the world must not slow down under load (sim headroom) | SIM-COST-1 520a0cc8b3; SIM-WASTE-1 1bbd2509d7 | deepseek | LANDED (reply tail -27 %, sensors halved, step p50 -14 %; quiet-machine gate SCORED 19:18: world pace 0.992, callback p50 15.8 ms, 0 late bodies, 0 stand-ins) |
| 23 | Flight responsiveness (the one-clock change must not add lag) | CLOCK-2 4b12641988 | Opus fixer | LANDED (3 ms clean) |
| 24 | (lead) No hitches from on-glass compiles: compile drain off the presented frame, background bodies warmed | HITCH-RENDER-1 fbe838744a..422250f44e | devin3 | LANDED (not scored: machine busy) |
| 25 | Towable hazards ("totems"): objects with a power around them — swirling electricity, a neutron-star chunk that sucks things in, fire, radiation, a shield bubble — that you latch and tow, so "wherever it goes behind me is mayhem". Swarm first, special places in Adventure later | HAZARD-TOW-1 e1b5ada623 (the Arc Coil in the Foundry first; one generic hazard owner so the others slot in; flag OFF until it clears the bar by 12-01 12:00) | Opus → deepseek #2 | LANDED, flag OFF (the Arc Coil: 3 in the Foundry, real weight, charged chain, card; lead saw frames). Pass 2 running: storm look while towed, strike the crowd, reach 280, hum, prove ON; decision 12-01 12:00 |
| 26 | Combine hazards to make a different effect (e.g. tow two together) | plan 25 K (after the show) on HAZARD-TOW-1's owner | — | RECORDED |
| 27 | (owner, seen in a test) a small towed object just "comes along for the ride" — towing must matter: what you tow has weight, a job or a power | HAZARD-TOW-1 (towed coil is real mass); experience audit | lead | IN PROGRESS |
| 28 | Shield generator you tow close to get a bubble; gravity core; fire/radiation sources | HAZARD-TOW-1 follow-ups (after the Arc Coil reads well) | — | RECORDED |
| 29 | Swarm ships make sense as a set: a balanced (janky, low-level) starter, a quick light nimble fast ship, a heavy juggernaut tank — "3 random ships" today; one turns way too fast to control | SHIP-TRIAD-1 (door offers the three archetypes, Swarm-only stat/handling profiles; lead seen: the door is a 14-hull carousel, no stats) | devin3 | LANDED pass 1 (86877f7594 4a08f15167: Hitch Balanced / Wasp Light / Mule Juggernaut, Swarm power ≈ Hornet; Wasp turn 0.53 s no overshoot); continue #2 queued: widen the differences + rounds 1–3 balance + live frames |
| 30 | A recognisable traits/stats system: understand which ships are good and roughly what gear does (stat bars, role, gear deltas) — "most games have an organisational system for customisation" | TRAITS-UI-1 (one stat profile from the real numbers; bars on the ship pick and refit; gear shows +/- on the same bars) | deepseek | LANDED pass 1 (4101fa782b f3831d6fea 99ed3b39cf: the spinning three-ship ring + six bars + locked Saucer on the Swarm door; refit shows each part's +/- on the bars and plain tags; lead opened the door shot); continue #2 running: bars relative to the trio |
| 31 | Review and tune ship handling and weapons — set long ago by a weak agent, likely immature | SHIP-TRIAD-1 handling targets; maturity audit row 32 | lead | IN PROGRESS |
| 32 | Lead's job: find which parts of the game are immature/weak vs the rest, and the higher-ROI improvements | doc 29 maturity map (lead) | lead | IN PROGRESS |
| 33 | (tool) agy-fleet accounts: Gemini out, Claude Sonnet in agy can invoke Imagen for high-def 2D art (frontend redo) — light usage, image calls only | memory; use for ship/gear art if the trait screens need it | — | RECORDED |
| 34 | Fold ZCode (GLM 5.3 Flash, max reasoning, has vision; resets every 5 h) into the workflow and never drop a seat when it runs dry — schedule its return after each reset (same for agy) | seat-queue.mjs per seat (sleeps to the stated reset, probes others); seat roster in memory | lead | IN PROGRESS (zcode queue running FRAME-QA-1, its vision pass over tonight's frames) |
| 35 | OpenCode Go (DeepSeek) has a huge unused allowance — use it much more | more concurrent deepseek lanes; Claude subagents only for what needs them | lead | IN PROGRESS (4 deepseek lanes at once: LOAD-2, RED-TESTS-1, TRAITS-UI-1, TEXTURE-LATE-1) |
| 36 | HungerG is no longer free (released as Step5) — stop using it; DeepSeek has ~5x the usage | fleet roster; memory | lead | DONE (retired) |
| 37 | Objects show reflective gold, then their textures blip in: textures arrive after the model (late, not on time) | TEXTURE-LATE-1 325adc3a9d (measure texture lateness as a gate line; nothing drawn before its textures are ready) | deepseek | LANDED (dad9f69377..65ba658aa4: maps upload as soon as an asset decodes; nothing is drawn before its maps — it keeps its previous finished look; load time restored; gate line texturesLate = 0). Seen live: pending (FRAME-QA-3) |
| 38 | (lead, from ZCode's frame review of 54 frames) see-through player ship, garbled job headline, toast pile-ups, magenta blob, stacked labels, white/gold untextured masses, dock dim stuck, slack tether invisible | FRAME-QA-1 report; VISUAL-DEFECTS-1 + UI-DECLUTTER-1 32a6bb5aad; FRAME-QA-2 re-check | deepseek ×2, zcode | VISUAL-DEFECTS-1 DONE (slack tether draws at rest f5a802d187 d9b9357fb4; harbour wreck panels 29dd4d066d; docked pad markers; see-through ship + white walls already fixed; pink blob = red hostile; gold = TEXTURE-LATE-1). UI-DECLUTTER-1 landed toasts/labels/headline/dock dim/ticker/latch pins. FRAME-QA-2 re-check at 01:01 |
| 39 | (lead, from ZCode) Swarm launch broken in the working tree since ~00:33 ("Startup could not finish"); pushed master f2fa086e15 is safe | SWARM-LAUNCH-1 46593c8185 (+ a Swarm launch added to the playable check) | neon1 | DONE (3d3e0bc86f + f22067bbcb; Swarm round 1 and 2 live, Again ×3 at 2.6–3.0 s, playable now launches Swarm too — 23/23) |
| 40 | agy quota reset early (owner, 02:05): both accounts back on Gemini Neon, the best model on hand — use them | neon1 SWARM-LAUNCH-1, neon2 TUMBLE-ANIM-1 via seat-queue | lead | IN PROGRESS |
| 41 | (owner) Ember has a free window — fold it in for non-3D work | ember queue: SHOW-SCRIPT-1 (doc 30 run sheet, DRAFT DONE dd8d934985 — lead finalises after the freeze), WEAPONS-DESIGN-1 (doc 31, after the show) | ember | IN PROGRESS |
| 42 | (owner, 12-01 05:37) Before ~96% of the lead's weekly usage: read deep into the game until the ideal is clear next to the real, then write a LARGE library of exact plans for Codex (its usage resets 12-02 night), integrated into build_map.md. Codex: dogged, top coder and 3D, parallel subagents, but no taste and bad copy, so every creative call (copy, colour, feel, numbers, pass/fail) is made in the plan | lead: show first via the fleet; deep reading in quiet stretches; owner correction 05:41: writing burst starts AT 96% (not before); until then orchestrate + read deep; the last 4% is mostly the stream of plan documents, finishing only a couple of jobs; highest value first, each committed as written | lead | IN PROGRESS |
| 43 | (owner, 12-01 05:50) People will want to play after the show: put the lean show build (no developer tooling, made to run its best) live on Vercel, and deploy it BEFORE the lead's weekly usage runs out | WEB-RELEASE-1 (deepseek): strip bloat, production headers, local smoke, preview deploy; the lead plays the preview and promotes it; same verified bundle is frozen for the local show | lead + deepseek | IN PROGRESS |
| 44 | (owner, 12-01 05:50) Mobile and game controllers deserve planning and DeepSeek agents | CONTROLLER-1 (pad mapping decided by the lead, glyphs, rumble, whole show route on a pad) and MOBILE-1 (landscape twin-stick touch, phone preset chosen once at boot, plan doc 32) on deepseek | deepseek | IN PROGRESS |
| 45 | (owner, 12-01 05:48) DeepSeek has a lot of usage left: redline it, deploy more, iterate, be more ambitious | lock-free lanes added: REVIEW-SIM/RENDER/UI-1 (bugs since 11-30), RED-TESTS-2, SAVE-SAFETY-1, ECONOMY-TABLE-1, SWARM-LATE-ROUNDS-1; cap raised to 19; show protected by a frozen verified bundle (deploy-web --snapshot) | lead | IN PROGRESS |
| 46 | (owner, 12-01 07:15) Attacked ships keep disappearing, especially when they use VFX; loaded things disappear and reappear (a separate bug from late loading) | VANISH-1 (deepseek): residency holds a whole presented root when a new child (effect) is unready; name episodes, hold only the child, warm attachable VFX, gate presented-hidden-again at 0 | deepseek | IN PROGRESS |

## How the lead keeps this honest
- Update this table at every landing; record a new direction here before acting on it.
- At the final stretch (plan 25 J) walk every row: each is DONE, or the owner is told plainly why not.
