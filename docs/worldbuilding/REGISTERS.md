# Faction registers

A writer opens one house sheet, or this index, and writes one bark. A reader
assigns that bark to its house without guessing.

These are voice references, not repository policy. Lore stays on the sheets.
Examples cite `src/data/barks.js` or `src/data/narrative.js`; update those citations
when editing a cited line. Preserve each faction's character while improving dialogue.

## The eight houses below predate the 2026-10-26 adoption of six more (Understory, Fulfillment,
Archive, Pitborn, Verge-Layers, Free Frontier — see CANON-LEDGER and
sheets/characters/: dree, ivo, lien, pell, spence, sump, wex); those have no register yet. The eight

Canon houses from `orgs/factions-CANONICAL.md`. Not a ninth house.

| House | Sheet | Tell (primary; the sheet lists them all) | Cite |
|---|---|---|---|
| Concord | `sheets/factions/concord.md` | `Ref 44-C` | `src/data/barks.js#faction_scn.scan[0]` |
| Choir | `sheets/factions/choir.md` | `The Choir observes` | `src/data/barks.js#faction_choir.scan[0]` |
| Helix | `sheets/factions/helix.md` | `VARIANCE FILE OPEN` | `src/data/narrative.js#COMMS.story.story_b8_helix_audit` |
| Vael | `sheets/factions/vael.md` | `Clause 1` | `src/data/barks.js#faction_vael.scan[0]` |
| Quiet | `sheets/factions/quiet.md` | `Seen.` | `src/data/barks.js#faction_quiet.scan[0]` |
| Drift | `sheets/factions/drift.md` | `Long shift` | `src/data/barks.js#faction_dmc.scan[0]` |
| Reach | `sheets/factions/reach.md` | `Weigh-slip` | `src/data/barks.js#faction_reach.scan[3]` |
| MTS | `sheets/factions/mts.md` | `Nothing personal` | `src/data/barks.js#faction_mts.scan[0]` |

Each house sheet carries `register_rule`, `register_tell`,
`register_forbidden`, `register_example`, `register_example_cite` and
`voice_direction`. No script checks them.

- `register_tell` is one tell phrase per line, primary first. Matching is
  case-insensitive. A new bark should carry at least one tell from its own
  sheet, or a reader cannot assign it without guessing.
- `register_forbidden` is one contrast term per line. It is an editorial hint, not a
  ban on live dialogue. Read the sentence in context: Concord can name a containment
  pattern, and Helix can price salvage, without adopting another faction's voice.
- `register_example` must match the cited source bytes: no invented example text.
  It carries at least one of its own tells, uses no forbidden term and cites its own
  house.

## Free Frontier cite — not a ninth house

`sheets/factions/free-frontier.md` already has `voice_register`. Cite it. Do
not invent register keys on it. Do not make `faction_free` a ninth house.

`voice_register` bytes:

```text
Nobody's. The Frontier has no customs arm, no song, no flag — only a
contract board door at the B4 clearing station. The door says FREE CAPTAINS.
The freight says whatever the Quiet vetted it to say.
```

## Voice

Directed synthetic voice. No recorded actor. PQ-158.04 is the pipeline; each
sheet's `voice_direction` names its register. Helix now has a live bark table;
its cited filing remains a text reference. Runtime audio mappings own voiced delivery.

| House | Sample | Fundamental | Rate | Bandpass |
|---|---|---|---|---|
| Concord | `bark_scn` | 110 Hz | 0.94x | 420–2600 Hz |
| MTS | `bark_mts` | 140 Hz | 1.04x | 380–3200 Hz |
| Drift | `bark_dmc` | 95 Hz | 0.90x | 280–2200 Hz |
| Reach | `bark_reach` | 155 Hz | 1.08x | 500–3400 Hz |
| Quiet | `bark_quiet` | 125 Hz | 0.78x | 360–1800 Hz |
| Choir | `bark_choir` | 170 Hz | 0.88x | 440–3000 Hz |
| Vael | `bark_vael` | 80 Hz | 0.86x | 220–1600 Hz |
| Helix | unvoiced filing | — | — | — |

## Voice review

Use the sheets to preserve recognizable faction characters in context. Player
recognition remains unmeasured. Read the lines and their cites by hand.
