# 09 — Sound (the last lane; the game must read muted)

**Director, 2026-11-18.** Ruling R8: the owner plays with sound off, so **every sound has a visual
twin** and the game reads completely muted — that rule binds every other page. Audio still gets an
A-list pass because players and viewers have sound on. This lane runs last and never displaces picture
or feel work. Doc 18 §1 (the rope as an instrument, one voice per gun family, places that keep time,
layered music, silence used) is the content and stands.

## What is there (`02` D12)

`assets/audio` is 134 MB, produced by `generate-samples.mjs` and `generate-themes.mjs`; the mixer and
the score director (`src/audio/scoreDirector.js`, `src/audio/masslineInstrument.js`) are good
architecture driving synthesised loops and one-shots. The size ceiling in doc 18 (~12 MiB) is far
exceeded by uncompressed WAV.

## The plan

1. **Format first:** encode everything to Opus/OGG (stereo where it matters); target ≤ 20 MB.
2. **Thirty hero sounds** from professional royalty-free libraries (e.g. the Sonniss GDC bundles,
   free for commercial use), layered and pitched by physics through the existing mixer: latch clack,
   tension creak that rises with load, release twang and its perfect-release overtone, impact crunch
   scaled by mass, shield shatter, hull breach, explosion with a sub-drop, boost ignition, one voice per
   gun family, the freight horn, the crusher, the furnace.
3. **Music:** a licensed or commissioned score — Swarm's driving loop that adds a layer every ten
   rounds and follows the style meter (`04` §4); town themes in quiet/working/trouble layers. Generated
   music only if it survives a blind comparison against a licensed track.
4. **Real space for reverb:** convolution impulse responses for hangars, corridors and the board's
   tunnels, replacing noise-times-decay reverb (`src/audio/environmentMix.js`).
5. **The visual twin check:** for each of the thirty hero sounds, name its picture (the creak = the
   cable's colour; the overtone = the release flash; the horn = the lane lights).

## The sound plan in full (director, 20 December 2026)

The five steps above are about format and sources. This is what the game should sound like, written
so each part is a job. Names follow the [build map glossary](../../build_map.md#the-whole-game-area-by-area).
How to add a cue or a track is world recipes 9 and 10 in [the build recipes](../../docs/BUILD_RECIPES.md).

### 1. Who wins the mix

Four voice classes, in this order (`src/audio/voiceBudget.js`): **hero** (one-off events: a boss
arriving, a relic found), **player** (everything the pilot's own hands do), **hits** (things landing
on bodies), **ambience** (the room). A higher class may steal a voice from a lower one. Ambience never
steals from anything, so a fight always wins the budget.

- A spoken line (Kiln, radio, a clerk) dips the music under it and never dips the pilot's own cues.
- Stopping time with telekinesis pulls a low-pass over everything except the pilot's cues. Resuming
  snaps it back. This is the one place the whole mix changes at once.
- The last kill of a round and the death of a boss duck everything but the impact for the length of
  the hold (FX-LAST-KILL-BEAT).
- Nothing cuts mid-note. Beds cross-fade over a second. Music changes land on a bar.

### 2. Every verb, from press to payoff

A verb has three sounds: the press, the hold and the payoff. If one is missing the verb feels unfinished.

| Verb | Press | Hold | Payoff | Its picture |
|---|---|---|---|---|
| The Rope | latch clack, pitched by the mass caught | a creak that rises with tension | a crack and a whoosh scaled by the stored launch | cable colour, the release flash |
| Telekinesis | a half-second downward sweep as time stops | held bodies hum, lower for heavier | the throw's whip, then the impact | the box, the held outline |
| Pull, Shove, Pin, Bomb | one distinct onset each | the field's tone while it lives | bodies arriving, the pin's bite, the blast with a sub-drop | the field's shape |
| Guns | one voice per gun family | hose guns wind up audibly | impact by surface | muzzle, tracer |
| The break (roll) | a short tear of air | | the missed missile passing | the roll itself |
| A missile coming | a rising tone from its bearing; pitch follows time to impact and peaks in the window where a roll breaks its lock | | the miss, or the hit | an edge tick, red |
| Boost and brake | ignition; reverse thrust | plume by thrust | | plume length |
| Jump | the gate's arms close with a clack | the gate winds for a second | the throw, then arrival | the ribs of the lane |
| Dock | guide lamps tick | | two clamps close with a clack, the hull settles | the clamps |

Impacts are told apart by surface. Plate rings. Rock cracks dull. A hull thuds with a short metallic
tail. A thrown body scraping a wall grinds for as long as the contact lasts. A ship below 15 percent
hull has a rough engine note (FX-DAMAGE-SHOWS). Being pulled out of a jump gets a groan from the
direction of the pull; it is silent today. The other silent rows in `src/audio/combatVerbCues.js`
stay silent, because each would double a voice that already plays.

Job: FX-VERB-SOUNDS-WHOLE.

### 3. Music that follows the fight

The score director already knows title, round, boss and Run Over. It needs arrangement inside a round.

- **Four layers per room:** pulse, bass, harmony, lead. Pulse always plays. Bass enters when half the
  round's cast is alive at once. Harmony enters when the pilot holds two or more level-up cards. Lead
  plays while a combo or chain is live and for four bars after.
- **Driven by facts, never a timer:** ships alive, the pilot's hull, whether a combo is live.
- **Round clear:** a one-bar drum fill into a held chord that lasts through the breath. The next
  round's pulse picks up on the downbeat.
- **Bosses:** each has a four-note figure on the lead. It plays as the boss arrives and plays inverted
  when it dies.
- **Rooms:** each room has its own lead instrument. The Foundry is struck metal, Cryo is glass,
  Lagrange is a bowed tone.
- **Adventure:** a bed per sector, plus a danger layer that enters when the law is after the pilot or
  a hostile is inside gun range, and leaves eight seconds after.

The stems are synthesised for now. **This is the one decision in the sound plan that is the owner's:**
a game at this bar needs a composer or licensed tracks. The arrangement above is what a real score
plugs into, so the work is not thrown away.

Job: FX-MUSIC-ARRANGEMENT.

### 4. Each place has its own air

One ambient bed and two or three positional details per place, all in the ambience class.

| Place | Bed | Details |
|---|---|---|
| The Foundry | low plant hum | spark showers off the crane rail between drops; a distant loudspeaker reading clerk lines every forty seconds, captioned |
| Cryo | ice creak | a sharp crack that travels along the cold front as it advances; the hot wreck ticking |
| Lagrange | a tone whose pitch and loudness follow the room's pull | bodies whistling as they fall inward |
| Helios Station | dock machinery and a far announcer | sleds passing, a welder, clamps somewhere else on the ring |
| A deep place (the lower deck) | the lane's hum, muffled from above | dripping coolant, one failing lamp buzzing, the rotor's weight creaking |
| The claim | the machines that are running, each audible from its socket | a starved lane is silent, which is how you hear a fault |

Job: FX-ROOM-SOUND-IDENTITY.

### 5. Madame Kiln's lines

Kiln's lines sit in seven owners with no table. They move into one table keyed by event, six lines or
more per event, and every owner asks the table. A line never repeats inside a run until its event has
used all six.

The voice: a fight promoter who has seen everything. Dry. Never cheering, never explaining. Eight
words or fewer.

| Event | Lines like |
|---|---|
| A missile sent back | "Return to sender." |
| A redraw of the hand | "Picky. I like picky." |
| A bet lost | "That's coming out of your deposit." |
| A boss arriving | "Mind the big one. He bills hourly." |
| A round cleared the clever way | "Somebody read the room." |
| A near miss | "Paint's extra." |
| Death | "Sweep him up. Next." |

Job: CONTENT-KILN-LINE-BANK.

### 6. Captions and silence

Every cue has a caption, because the game must read muted (R8). The caption says what happened in
the voice, never "[sound of]". Silence is used on purpose in three places: the drop before a boss's
entrance, the hold on a round's last kill, and the first second inside a deep place.

### 7. Order

FX-VERB-SOUNDS-WHOLE first, because the verbs are what a player touches most. Then
CONTENT-KILN-LINE-BANK, FX-MUSIC-ARRANGEMENT and FX-ROOM-SOUND-IDENTITY. The `review-the-mix` group
finishes the fight mix that shipped earlier. The audio file itself is cut apart first where a job
needs it (STRUCT-SPLIT-AUDIO), because two builders may not write one file.

## Done when

A stranger listening with eyes closed to thirty seconds of Swarm can tell a throw from a gunshot from
a collision; the build's audio is ≤ 20 MB; muted play loses nothing.
