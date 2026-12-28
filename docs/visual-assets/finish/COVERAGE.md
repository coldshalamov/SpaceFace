# What counts as finished

**Make a complete circuit of the same population three times.** One asks whether it belongs, one whether it reads and responds, one whether it reaches the player intact and affordably. This is a production sweep. Keep a good item after an actual judgment. Repair the worst where the player sees them. A folder of unexamined renders counts as files made.

The mining minigame and its board, drill, interior, controls, economy, fixtures and dedicated assets are outside this effort. Their rows can stay in the raw catalogue to preserve names, hashes and page order. Do not accept, reject or rework them for this sweep. A shared rock, freighter or system still gets its in-flight and combat checks. Keep station Shipworks, combat mines, the verb Shove and the shared wreck creation code. Do not exclude by substring.

### One roster, small batches

At the handoff there were 445 packaged GLBs on 38 pages and 60 discovery groups. Group counts overlap. The old 60,795-component survey and 292 procedural records are useful search leads. Their identities, classification and age differ from the current package roster. The companion **Inspection** gallery provides 445 package studies plus 20 additional cases, including out-of-scope board material from the previous pass. It includes a CSV with file and reviewed hashes, evidence paths, reason and comparison. Compare hash **and** dependency context. These pictures can establish a prior package appearance. A player-path assertion always requires a player-path witness.

At the root, use the director's shared inventory in [the workshop](WORKSHOP.md). On a new run refresh `scope.mjs` and `sweep.mjs`, then run `desk.mjs freeze` and `desk.mjs matrix`. Each page label uses the actual order, independent of file-system enumeration. Every member is printed. The stable unit under a page is a package **ID + current bytes**. Each group is labelled with its source and its actual member list in `scope.json`. The director can divide a group between workers and mark it once its union is accounted for. Use one note at the end of a real batch. No individual ticket per bolt.

| Present-day range | What to group | Pay attention to |
|---|---|---|
| p1–2 | Cockpits, engines, fins and fittings | Believable recess, directional glass, socket, standalone vs native whole-ship use |
| p3–14 | Whole hulls, fitted and generic bodies, distance variants | Primary silhouette, stock and actual fit, family repaint, lights and first reinforcement |
| p15–19 | Tail end of ships, aftermath, recoverable sections, freight | Late split, hanging attachment, motion, contact, interior and warm edge |
| p20–27 | Cargo, landmarks, claims, machinery, structures, ship fragments | Repeated construction, real role, lighting at play scale, physical access |
| p28–33 | Rocks, stations and variants, start of board-only catalogue | Shape families, material change with light, gates, station machinery. Skip board use. |
| p34–35 | Board packages then the next production families | At this snapshot p34 is board-only. Record that exclusion once across the batch. Resume at the next relevant ID. |
| p36–38 | Story props, gear, ordnance, sentries, weapons | Open/closed and first-use states, emitted tip, hit and spent stage |
| g1–7 | 15 hulls, 52 shipped weapons, 161 module definitions, 8 bomb IDs, 14 faction kits, 8 looks, 36 enemy types | Actual selected fit, poster, public gate, owned slot, impact and death |
| g8–12 | 58 fauna, 24 rock bodies, 10 substances, 23 machine hazards, 15 weather volumes | Add drift_kelp and shellback to the older fauna leads. Check live/scarred/dead and both sides of the silhouette. |
| g13–19 | 25 sectors with 35 station, 253 POI, 75 gate, 54 field and 32 hazard entries, 11 site manifests | Use [the atlas](ATLAS.md). Reconcile repeated dressing with functional owners, nearby overlays and procedural substitutes. |
| g20–28 | 7 arenas with 3 current doors, 30 rounds, 16 roster enemies, 14 late champions, 20 brood and 7 machine families | Separate active, selectable, cameo, retired, reused and gated. Inspect attacks and remains. |
| g29–36 | 8 drops, 29 draft offers, 6 call-ins, 7 legendaries, 5 crossover entries, 375 encounters, 6 field kinds, 7 station event profiles | Group encounters by actual action, asset choice and script. Read every outlier. Do not fly 375 identical text variants. |
| g37–44 | Five power bindings, 31 draw variants, seven engines, 16 flow recipes, four Ruckus assets, two sets of course substitutions and ten seams | Include F and RMB through their own controllers. Inspect onset, hold, refusal and decay, ballistic consequences and hidden joint. |
| g45–48 | 98 poster entries, 227 UI fixtures, 28 screen module paths, historical procedural leads | Retain mobile flight. Skip dedicated mining screens. Match user-visible actions to fixtures and public reachability. Keep missed and retired surfaces distinct. |
| g49–55 | Render, UI, audio, presentation, flight, combat and style files | Resolve every unmatched lead to a family or a utility. Trace pools, cold start, low motion, lost focus and feedback conflicts. |
| g56–60 | Characters, UI art, backgrounds, portraits and authored motions | Include alpha fringes, shared crops, obsolete copies, pose binding, facial and livery continuity. |

These ranges are **navigation hints**. Use the live matrix after any roster change. Group-level screening means each ID is included in a real comparison, material/role scan, owner trace or demonstrated alias, with exceptional members seen separately. Avoid equating 1,550 UI files to 1,550 distinct screens. For 375 encounter definitions try grouping by actual asset producer, event, effect and consequence. Parse once, separate unique outcomes from data-only variations, open a representative of each cluster and every flagged exception. Check dynamic consumers outside the simple lists. Add a flag for a newly found in-scope path, identify siblings and include the result before close.

### Evidence and cost

In a batch capture index, name the units, edition and lens. Use `satisfactory`, `repaired`, `intentionally simple`, `superseded` or `out of scope` with a reason for exceptional IDs. State which were seen in active play, in a staged view, in a source file or by automated screening only. State the common disposition once, followed by the different rows. Use `needs repair` or `unresolved` for open work and give it a live flag. A candidate deliberately rejected for cost can leave a competent original in place. Record the comparison and original. A prominent unresolved defect cannot disappear into an average or a future engine project.

- A live shot must identify the actor, actual view and displayed representation. For geometry a labelled contact sheet keyed to exact IDs can cover a family. For movement use video or a short ordered strip plus the physical cause. A shader change needs its actual rendered result. A silent timing log supports pacing only.
- Use the smallest honest cost measurement. Static bytes, decoded surfaces and before/after draws for an unchanged workload are useful. A group of three identical pack variants is not three simultaneous frame savings. A new full-screen pass, recurring traversal, physics body or additional upload demands a matched runtime check. Count the combined change under actual load.
- Compare a clean normal-speed clip before opening the diagnostic overlays. Look at the exposed underside and place of use. A generated view of the source is weaker than a decoded package, which still cannot settle final lighting, input, motion and legibility. Record both when they disagree.

### The small local desk

Use `node docs/visual-assets/finish/desk.mjs next` at start and after a handoff. `list` shows the orders. `brief E01 E02` returns just those instructions. `matrix B` lists the outstanding second pass. It does not spawn anything. The **director alone** writes `.devshots/graphics-finish/desk.json`. It is local and ignored. Store proof in stable, unique paths outside rolling reports. Keep this folder and the referenced evidence when resuming elsewhere. The desk can be rebuilt from real receipts. A missing receipt must never become a remembered success.

One **illustrative** pattern below. Change the ranges, findings, proof paths and orders after doing the work. An index can point to a whole strip run. Plain text is acceptable for an owner trace. It cannot replace an image judgment. Archive an index and referenced images together.

```powershell
$desk = 'docs/visual-assets/finish/desk.mjs'
node $desk matrix A
node $desk mark A "p1-2,g1" seen "Opened the matched fittings sheet, reasons and exceptions in its caption" "$work/fittings.png" "$work/fittings.md"
node $desk flag seat-left "Port nozzle crosses the skin at full bank on the fitted ship"
node $desk resolve seat-left "Corrected at the pivot, checked both sides on the same bank" "$work/bank.mp4"
node $desk close E02 fixed "Side burn seats in metal on both wings in the accepted clip" "Named checks and crowd comparison in capture log" "$work/bank.mp4" "$work/cost.log"
node $desk next
```

Use `seen` for opened artwork or staged frames, `play` for real play and `scan` for an automated or source-only check with limitations. A packaging page A with relevant members requires seen images or play. For a mixed slice use the weakest honest description and list stronger exceptions. Dedicated skipped rows remain excluded. Multiple slices can share evidence only if it actually covers them. Once the common run is complete, close A00, B00 and C00 with the resulting index and finding. `kept` means the tested starting point was satisfactory. `fixed` means the accepted work landed. Never use either for blocked work.

A flag can record a problem, including a wait that leaves other work available. Resolve it with evidence of a fix, a demonstrated false alarm or a justified boundary of this assignment. Use `reopen E02 "Port jet detached on the new fit"` when new evidence overturns a decision. Replace stale proofs by reopening the affected order and saving a new receipt. Re-mark only changed batches. Keep files out of each other's evidence paths. No route stamp until underlying work is settled. A replacement mark requires a new judgment for its A00, B00 or C00. A new flag, even after it is resolved, or a replaced prerequisite requires reviewing the final flights again. Reuse genuinely unaffected footage only after checking it against the accepted build.

Every final flight needs a real clip interval in minutes and seconds, a camera, an observation and a separate timing record. For example, after an actual review, with the time and files changed to the real ones, use the form below.

```powershell
node $desk close R01 kept "00:12-00:38 Swarm overhead, Wasp lock through the first fresh reward" "Matching population and timing window in overhead log" "$work/overhead.mp4" "$work/overhead.json"
```

`check` recomputes the live package and roster stamps, hashes supporting files and rechecks final runtime paths against the recorded revision. It exits nonzero on missing, stale or incomplete evidence. `next` uses cheaper presence and size checks. Changed page or group stamps invalidate that slice and its global review. A new runtime snapshot or changed earlier order invalidates final routes. Refresh inventories before recording revised work. A change to an **external** map, procedural code, shader, profile, pose or source used under the same ID can change appearance without a new GLB hash. Reopen dependent orders manually. The desk cannot judge a movie, validate a screenshot's subject, follow arbitrary links inside notes, detect lies, know user satisfaction or stop a platform from interrupting a turn. The director is responsible for all of those judgments within their control.

## A00 · Shape, role and origin across the roster

Open the current matched catalogue and the two diagnostic strips per page as applicable. The final page has a single strip. Start with p3–15 for ships, p15–27 for things a pilot can touch, then loop through the remaining relevant fittings, environments and gear. Use the current ID mapping. For each item decide whether its silhouette and construction say what it is and what it does. Compare at actual size. A luminous abstract effect and a structural block have different jobs. Identify a designer's reference case for each weak family. A package consisting of multiple separately deployed parts needs the relevant assembled state. Ugly overlap in a raw library may be harmless. Hidden generic geometry in plain view is urgent.

Apply the same question to each non-package group. Which outline, opening, pose, action, station, portrait or control supplies its identity? Record aliases and inactive branches. Follow the visible procedure, register and generating source. Build the worst cases where they originate. A hull with a moving collar earns higher priority than an invisible bolt. A visually meaningful difference between variants deserves its own glance. Compare silhouettes, decisive colours, control shapes, role and engine or weapon positions. Mark the full ranges after review. Close with the common judgment, individual exceptions, visual index, publication identity and economical check.

## B00 · Surface, timing and physical answer across the roster

Take the same pages and groups in a different order. Begin where aim, consequences, tilt, catch and reward overlap. Follow material role by area, light direction, roughness, alpha, normal and UV information. Compare clean, worn, broken and spent, dark and lamp-lit, front and underside where relevant. For static UI inspect hierarchy, state, accessibility and feedback. A neutral strip reveals UV and normal issues. It cannot certify finished surfaces. Resolve risky rows with lit current material images. For each consequential effect check trigger, anticipation if legal, contact, recovery, cancellation and silence at rest. Compare actual controller state to what the player perceives, including audio and haptics where available.

Exercise each distinct responder in the cheapest representative context. Route high-risk steering, handling, movement, throw and break concerns through D and E. Follow the effects across all applicable users of a shared builder. Identify where an intentional property disappears at speed. Vary gameplay perspective, busy versus quiet background, small versus large target and settings. Check that the strongest parts of the image mean something. Close with complete ranges, observed and automated distinctions, costs, real functional corrections and the surviving exceptions by ID.

## C00 · Delivery and cost across the roster

Run the same set through the delivery path. Resolve generator → release → package or procedural constructor → assigned variant → ready state → draw → final image. For repeated work multiply by likely visible count. Check first use, a later entry, distance transition, held and detached shape, disposal, replacement and foreground priority. For groups without a material, inspect the analogous cold cost, listener lifetime, message, layout, warm or cached path. A beautiful invisible detail can be wasted production. A cheap temporary hull visible during a fight may be a major visual problem. Distinguish the two before spending time on either.

Compare changed bytes to the common baseline. Rerun changed pages under all three lenses after the last promotion. Verify external maps, role bindings, dependent bakes, contact, visibility, no missing launch and a targeted replay or proof for consequential changes. Distinguish a single material definition from actual runtime specializations and passes. Account for memory, startup, visible fallback duration and new work on the busiest frame. Inspect C10 before claiming a speedup. Close with a reproducible listener or render path, the actual exceptions, relevant comparisons and complete ranges.

## The shared final run

Record two normal starts with both camera windows when that covers the questions. Use additional targeted encounters if a naturally required action hasn't occurred. One active game or browser job on this laptop. The operator uses the repository lock, temporary saves, the actual player UI and a supported route from [the workshop](WORKSHOP.md). A staged strong case can complement an ordinary run. Show footage first with HUD and ordinary settings. Do not promote an input injection, granted loadout, viewer or photo mode into a normal public journey. A scripted normal player route can show reproducible timing and motion. Be clear whether a person judged the controls.

Confirm the actual keymap and state. At inspection `Backslash` toggled cameras in the local driver. Read `viewKind` and `viewMix` through settlement. Record the transition too. A zoom change alone is insufficient. Include at least one quiet coast, a direction change, a multi-body collision, a rejected action and return of control. Keep player-facing and measured runs comparable. Record both output and scene dimensions, cap, setting, backend, configuration, seed where available, state and current runtime. Keep quiet timing windows apart from movie encoding where feasible. R entries need a current clip plus a separate trace per covered section. A shared file is fine with truthful timestamps, meaningful camera names, measured intervals and the right build. If other builders changed files, compare the actual diff and refresh affected shots. Batch final checks on one stable snapshot if possible.

## R01 · Swarm overhead

Start at the real door. Fresh hull and actual opening gun. Watch the first Wasp and a reinforcement. Identify a useful object, maintain independent aim, latch, carry through a turn and release into traffic. Fire during motion. Use Shove, include an ordinary kill and a visible recovery or second collision. Confirm the player knows what paid and what remains usable. Look at the lane machinery under load, not just during the countdown. Reach a meaningful choice or first interruption and return to flight.

Acceptance needs an unobstructed first threat, one clear counter, visible mass, payout truth, no jarring cheap replacement and a legible way back into action. Record spawn/readiness, population, submitted cadence, slowest frame, picture age and action timing. Check whether the correction jets indicate the actual sign under a turn. If the normal run misses the important fracture, pair with the D07/E07 reproduction and continue until the public route contains a real consequential hit.

## R02 · Swarm chase

Switch during motion. Bank, level, climb and dive within the actual limits. Confirm W/S, A/D, X, Shift, independent aim and firing. Compare a sustained side correction, a clean ignition and a sharp change of direction. Follow an actual shot from the mounted gun to a threat while the plume takes up screen space. Bring another body across the nose. Try the line across a steep view, a quick reorientation and a return to overhead. Inspect a full-speed approach to a hazard, a live hit, loss or arrest and the first safe action after it.

Acceptance needs visible ship assembly, no detaching jets, no giant wash of flame over the shot, correct contact, one clean camera transition each way and no hidden change in outcome. Check the Foundry floor versus a separate zero-floor study for E04. If a different legal run is needed to see an earned room, include a staged matched comparison alongside the real opener. Do not claim you unlocked it. End with a genuine choice, next-round return, defeat or retry and verify the controls recover.

## R03 · Adventure overhead

Enter by New Game or a valid isolated Continue. Prove one uninterrupted local journey from piloting into a meaningful interaction and back to piloting. Identify a real starting freight object separately from background traffic. Track a throw, catch, tow or recoverable remains. Include a greeting, approach, hazard or interruption with a physical consequence. Examine one active industrial object against its collision and cue. Inspect a station interaction and return, ideally a changed fitting that persists. When already in reach, compare automatic combat pay to the handling of actual freight. Record a failed trade honestly if applicable.

Acceptance needs a distinct place, strong foreground, intelligible controls and consequences, coherent mounted gear, and an unbroken transition from action to quieter flight. Confirm restored positions, motion, appearance and one-time settlement on a disposable save if that path was affected. Measure initial exposure, animation after returning from UI, cadence, age and the highest stall. A staged dock is a supplement. Avoid forcing unrelated progress or using the player's real saves.

## R04 · Adventure chase

Find a physical reference at an actual destination. Use a lit hull, service arm, a wreck, a large gate or a dark, close structure. Coast and let the eye adjust. Sweep a lamp across a detailed surface, pass it at speed, roll, fire, correct a slide and punch out with Shift. Aim off-axis. Let the visible fittings and engine answer. Include landing in a new scene or a real flight-to-UI-to-flight handover. Return through a camera switch. Contrast a real open-space ship with the earlier floor hover. A Ceres or Sedna diagnostic can clarify an issue that a fresh route cannot yet reach.

Acceptance needs scale from motion and light, clear gun and jet roots, a stable horizon where intended, unambiguous visual depth and agency through the transition. Record internal dimensions, backend, steering response, visible asset arrival, presentation gaps and picture age. This view lacks a matched timing baseline in the inherited set. Give its actual numbers without presenting another camera as its before. Reopen any changed order that fails in the integrated build.

**Conclusion.** Collect the strongest matching pairs, one clip per mode covering both views with time ranges, the live versions, the disposition totals and the largest remaining costs. One note for future engineering is enough for unrelated throughput limits. State any blocked proof exactly. Stop adding ideas to this campaign once all in-scope work and the four route judgments hold.
