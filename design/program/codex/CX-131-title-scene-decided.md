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

## Director's review · 2026-12-02 (this wins over the staging above)

**Verdict: the title's still picture is strong. The live scene that replaces it is the weakest first impression in
the game. Hold the still now. Bring the live scene back when it has earned it.**

### What the title is today (read from the code and photographed)
- The first picture is an authored still, `.k-world--plate` (`src/ui/views/menuFrames.js`): a detailed hull standing
  on a lit asteroid under stars, with the logotype, the line `A space brawler where everything has mass.`, two door
  cards with real pictures, and `Load`, `Settings`, `Help`. This is finished-looking work.
- Since TITLE-ATTRACT-1 (2026-11-30) the title's **default** picture is a live replay of a Foundry fight
  (`src/render/titleAttractStage.js`, requested by `mainMenuScreen.stage()`). The still only covers the seconds
  while the hall assembles. When the stage reports live, `data-attract="live"` lets the still fade
  (`src/ui/orrery/titleDoorsLayouts.js`, the rule `[data-k-stage]:not([data-attract="live"]) .k-world--plate`).
- The hall the title assembles is reused: the run claims it (`claimTitleAttractFoundrySet` in `renderer.js`) and
  the title's Swarm warm-up compiles against it. **That part is valuable and stays.**

### What is weak, and why
Photographed today with `node scripts/fleet/game-lock.mjs run -- node scripts/probe-title-attract.mjs`
(`.devshots/title-attract/frame-1…6.png`): the live scene is a straight-down view of a nearly black floor. One
small dim hull, a press, a corner of the gatehouse and the hearth grate, all at about the same darkness. No fire
light, no shadows, no fight you can read. Beside the still it looks like an unfinished tool view.
- It is filmed from directly above. The game is played at a tilt of about 60°.
- It is lit by the replay stage, so none of the furnace light the room has in play reaches it.
- Its hulls are the size the play camera gives them, behind two door cards and a logotype.

So the game opens on its best picture and replaces it, within seconds, with its worst.

### Step 1. Hold the still (one line; do this first)
In `src/ui/screens/mainMenu.js`, in `_startIdleAttract`, change
`rootEl.dataset.attract = 'live';` to `rootEl.dataset.attract = '1';`. Leave `this._attractLive = true`.
- The still stays at full opacity (the rule above only yields to `"live"`).
- The still breathes: `styles/kit.css` already has `[data-screen="mainMenu"][data-attract="1"] .k-world--plate`
  with the 36 s `k-plate-drift` push-in. Confirm `rootEl` is the element that carries `data-screen="mainMenu"`; if
  it is not, set the attribute on the one that does.
- `stage()` still asks for `title-attract`, so the hall still assembles and the run still claims it.
**Check:** `scripts/probe-title-attract.mjs` gets a new expectation: the still is visible 12 s after arrival
(`getComputedStyle(plate).opacity === '1'`), the stage is `title-attract`, and after picking Swarm the run claims the
hall (the claim is logged). Update the probe's old "plate yielded to the live scene" line to say the opposite.
Bench shots `title`, `title-save`, `mainMenu` are unchanged.

### Step 2. Do not pay for a picture nobody sees
While the still covers the stage, the replay does not need to be drawn at display rate. After the hall is
assembled and one frame has been drawn (so its programs compile), stop the tape and skip the stage's draw until
either the still is released or the stage is torn down. `uiStage` already skips per-frame draws while the still
covers `title-field`; extend that to `title-attract`. This gives the Swarm warm-up the whole frame.
**Check:** on the title, with the still held, the stage's draw count stays flat after assembly; the launch veil
for Swarm on the owner's laptop is no longer than before this change (it was 46 s on 2026-12-02; CX-002 owns making
it short).

### Step 3. Earn the live scene back (after CX-181 and CX-182 land)
**Reserved, 2026-12-02. Codex: do not start this step.** It is part of `design/program/WISH-THE-REPLAY.md`, which a
separate agent builds. Steps 1 and 2 above are yours and are not affected. After step 2, leave
`src/render/uiStage.js`, `src/render/titleAttractStage.js`, `src/render/killcamStage.js` and
`src/sim/killcamTape.js` to that agent. The conditions below are its acceptance:

The live fight replaces the still again only when one photograph of it, set beside the still, is the better
picture. It must have all of these:
1. The play camera: the same tilt and scale as flight, not the top view.
2. The room's stored light (CX-181) and laid shadows (CX-182).
3. The fight framed in the right 60% of the picture, clear of the logotype and the two door cards.
4. In any 12 s of tape, at least one body thrown on the Line that kills something.
5. Sixty pictures a second on the owner's laptop with the warm-up running.
Then set `data-attract` back to `'live'`. Until then the still is the title.

### Small things on the still (do with step 1)
- The Swarm card says `Survive the horde in Madame Kiln’s Foundry` (`mainMenu.js` line 401). The owner withdrew
  the horde (fights are composed casts of dozens, R19). COPY.md has no line for
  the Swarm door: add `Thirty rounds in Madame Kiln’s Foundry` to COPY.md and use that.
- Walk both cards and the three buttons with `--walk` (keyboard, mouse, pad, touch).

**The staging section above is void:** it describes building a third scene (a hangar deck). The title does not
need a third scene; it needs its good still held and its live scene finished. The far tug loop above becomes part of
step 3's tape, not a new scene.
