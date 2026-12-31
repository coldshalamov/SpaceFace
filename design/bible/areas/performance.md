# Speed and the engine

The [engine plan](../engine-target.md) explains the proposed approach. The [performance plan](../../../plans/first-hour/PERFORMANCE-PLAN.md) tracks the targets and measurements. The costs below belong to particular builds.

### PERF-01 What is fast enough?

**Decision.** On the reference laptop, plugged in, packaged, 720 world.

| | For strangers | For the free ten rounds |
|---|---|---|
| Launch to control | 20 s | 15 s |
| Again | 3 s | 3 s |
| Round 6, nineteen frames in twenty | under 33 ms | under 22 ms |
| Worst gap in an eight-ship burst | 100 ms | 50 ms |

The aim after that is a steady 60 pictures a second.

**Why.** A late picture is a late release. A miss here outranks cards, bosses and sound.

**Check.** One quiet reading per landed batch, by one person.

**Now.** Partly — the last packaged reading was far short of it (20 pictures a second, 350 ms worst gap, 15 December). See `plans/first-hour/PERFORMANCE-PLAN.md`.

**Picture.** No

### PERF-02 Do we change the engine under the game?

**Decision.** WebGL2 is the working baseline. When a measured cost points to the renderer, a small [WebGPU comparison](../engine-target.md#3-webgpu) on the same scene can tell us whether switching a pass is worth pursuing.

**Why.** A faster drawing pass may leave the pilot waiting just as long for the simulation or for a transfer. The best target can change as the game changes.

**Check.** Compare the affected stage and the whole frame, including uploads, first use and recovery. Can players on the existing path still play?

**Now.** Built — WebGL2 is live. See the engine target for the evidence.

**Picture.** No

### PERF-03 What do we fix first?

**Decision.** Follow the most expensive delay in the current fight. Per-object work on the page was a good lead in the December trial. Today it might be cheaper to skip a whole pass or move a decision to where the state changes.

**Why.** On 23 December, throwing every draw call away left a Foundry fight at the same 27 pictures a second. Clean-up pauses are not the hitches: 5 of 640 slow steps.

**Check.** Page milliseconds and draws per picture in the round 12 Foundry fight, in alternating pairs.

**Now.** Part built. A see-through crystal no longer draws every solid object twice, and the menu keeps moving while shaders are prepared. See trial 1 in the engine target.

**Picture.** No

### PERF-04 What is the drawing budget?

**Decision.** 16 programs in the world, 24 in all, 24 material changes a frame. Every ship shares one material family and a paint atlas. Ships and wrecks of one kind draw together. A room uses about five materials. One effect system (VFX-06).

**Why.** Counting materials is how launch stays short.

**Check.** The room census (row GATE-ROOM-CENSUS) goes red if a room breaks it.

**Now.** Partly — a live budget gate landed (GATE-ROOM-BUDGET-LIVE). Rows DRAW-HALL-FEW-MATERIALS, DRAW-HULLS-FEW-MATERIALS and DRAW-PROPS-FEW-MATERIALS open.

**Picture.** No

### PERF-05 How is loading done?

**Decision.** One short list of everything a run needs, all prepared while the title is up. Nothing is built for the first time in play. If a thing is not on the list the room does not open. Fewer kinds is the cure, not cleverer waiting.

**Why.** One hitch at the first burst undoes a month.

**Check.** First burst after a cold start: no gap over the bar.

**Now.** Partly — LOAD-32 landed. Rows LOAD-TABLE-HOLES and LOAD-BINDINGS-BY-TIME open.

**Picture.** No

### PERF-06 How many things can be alive?

**Decision.** 40 living, 60 wrecks and 400 shots (start) inside the budget. If that is slow, change the structure. Never thin the crowd, dim the room or shorten the burst.

**Why.** Owner rule: faster by design, never dumber or emptier.

**Check.** Fight at those numbers, headless.

**Now.** Not built — dozens are live and the budget is not met, see the [engine target](../engine-target.md).

**Picture.** No

### PERF-07 Does quality change while I play?

**Decision.** Never. One picture setting, chosen once. Delete "Automatic".

**Why.** Owner ruling S3. A picture that changes in a fight reads as broken.

**Check.** Search Settings for "Automatic". Gone.

**Now.** Partly — nothing adapts by itself except where the lighting option in `src/ui/screens/settings.js` still offers Automatic.

**Picture.** No

### PERF-08 How much of the world is simulated?

**Decision.** What you can see or reach. Everything further is a timetable. No system runs for a place you are not in.

**Why.** Distant lives only need to be true when you arrive.

**Check.** Leave Helios. Its cost goes to nothing.

**Now.** Partly — distant catch-up is live, `src/core/catchupPolicy.js`. Many systems still run everywhere, see the engine target.

**Picture.** No

### PERF-09 How does the code get smaller?

**Decision.** By replacing. The new system and the deletion of the old one are one change. No targets for file counts, no big rewrite, no second copy, no "clean-up" jobs that change nothing for a player or a builder. Whatever no player can reach does not ship.

**Why.** Half-replaced systems are how the tree got this big.

**Check.** After a change, one owner of the idea is left.

**Now.** Partly — a rule in `AGENTS.md`. Examples open: STRUCT-SPLIT-VFX, STRUCT-ONE-ORE-PATH.

**Picture.** No

### PERF-10 How big is the download?

**Decision.** Swarm under 400 MB, the free ten rounds under 150 MB (start). Textures packed for the graphics card, two sizes, one paint atlas a faction. Sound 20 MB.

**Why.** A friend's link should open before they lose interest.

**Check.** Weigh the package.

**Now.** Not built — release ships alone are about 524 MB in `assets/ships/`. Row LOAD-SKY-LIGHT-PACKED open.

**Picture.** No

### PERF-11 What if the machine is weaker, or something fails?

**Decision.** Phones aim at 30 pictures a second at 0.70 scale with sharp text, and the same fight. A device that cannot run it gets a plain reason and a link. After a crash it comes back once by itself and says so, and offers the last breath. A second crash offers Quit.

**Why.** People forgive a crash that tells the truth.

**Check.** Pull the graphics driver out from under it. One readable sentence.

**Now.** Partly — rows PLAY-FAILED-LAUNCH-READS, PLAY-GRAPHICS-LET-GO and FX-STARTUP-FAIL-CARD-720 open.

**Picture.** No
