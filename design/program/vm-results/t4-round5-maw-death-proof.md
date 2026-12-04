# Round 5 Iron Maw death-seam proof — Windows T4

Measured source: `8fe5092c8b88251a8c8e196c392abe469e812905` (clean public master at capture time).
Machine/route: native Windows Tesla T4, Chrome ANGLE D3D11, 1280x720, one game lock, authored Round 5 Iron Maw route. This is a measurement capture: it uses the dev round jump and in-process bot input, not trusted human keyboard input. No victim was moved or spawned.

## Player-visible result

The remaining framing gap is closed far enough to inspect the death: the boss/carcass remains in the ordinary player-centered frame through the kill and afterward. More importantly, the projection check now shows the death-seam overlay itself reaching the screen.

At SIM 26.666, several seconds after `capitalBoss:mawDeath` at SIM 21.467, the fixed death-seam endpoints projected inside the 1280x720 frame:

- bow: `(971.9, 36.7)` CSS px
- center: `(909.1, 108.4)` CSS px
- stern: `(836.8, 191.0)` CSS px

The matching capture frame shows a pale straight diagonal line at that projected bow-to-stern position:

![projection-matched death seam](https://app.devin.ai/attachments/e7c7d6d8-cf01-4884-8b63-d76a3de558dd/crop-projection-check.png#w=990&h=780)

Full frame:

![full death-seam frame](https://app.devin.ai/attachments/913d22b4-fac0-48e0-93f0-b3d80928958e/death-seam-6.png#w=1280&h=720)

## Exact defect exposed

The seam is visible, but the 0.8 s death timing is wrong. `capitalBoss:mawDeath` fired at SIM 21.467 with `seamFireSeconds: 0.8`. Immediately afterward the fight was terminal:

- `terminal: 'victory'`
- `bossKilled: true`
- `fightClock: 1197`

That same fight clock remained `1197` in every projection sample from SIM 21.783 through SIM 71.333. Because the overlay ages the seam with the fight clock, the clock never reaches `until`; `deathSeamLive()` remains true and the seam does not fade. The overlay canvas also remained unhidden (`canvasHidden: false`) for the whole post-death route.

So the correct narrow conclusion is not “the seam fire is missing.” It is:

1. the seam fire does draw and can be projection-matched in ordinary framing;
2. terminal victory freezes the fight clock;
3. the authored 48-tick death seam never expires, instead of fading after 0.8 s.

Scope note: the fatal `mawSwallowed` flare and the death seam draw the same bow-to-stern keel line at nearly the same time, so the pixels cannot isolate which layer contributes. Because both cues were armed and both aged by the same frozen fight clock, both remained live; this is seam-fire evidence plus an exact expiry defect, not a visual separation of the two overlapping layers.

## Capture facts

- `capitalBoss:mawDeath`: SIM 21.467, tick 1289, position `(-1682.884, -2144.960)`, rotation `2.239174`, radius 60
- Round clear was reached in the same run.
- One unrelated resource 404 console message appeared; no page error was captured.
- Earlier iterations in this same measurement series still failed framing: one lost the boss just before death, and one put the death behind a building. Those failures are preserved in the earlier artifact directories and are not used as proof here.

## Artifacts

Full archive (report JSON, key stills, projection crop, measurement script, and 180.8 s native video): https://app.devin.ai/attachments/38684215-12ce-4e89-8d7c-d06a3cca77c9/t4-round5-maw-death-proof.zip
