# CX-121: Interface states, decided. Every control's look in every state, plus each show-route screen's primary action (implements CX-055)

Chunk: I · Wave 3 · Owners: the deckplate UI, `src/ui/orrery/tokens.js` (`--dp-fin-*`, HUD-POLISH-1), and every screen
module

## The state table (all controls: buttons, cards, tabs, keycaps, list rows)
| State | Visual (tokens only) | Motion |
|---|---|---|
| Rest | the raised plate (`--dp-fin-plate`), label in `--dp-ink` | — |
| Hover (mouse) | lift 1 px (translateY -1px), top hairline `--dp-fin-hair-hi` | `--dp-d-pop`, `--dp-ease-out` |
| Focus (keyboard or pad) | as hover, plus a 2 px inner edge in the player trim hue at 60% (an outline that follows the chamfer) | `--dp-d-pop` |
| Pressed | depress 1 px (translateY +1px), `--dp-fin-key-down`, the lift shadow halved | `--dp-d-press` |
| Selected or active | the lit fill (`--dp-fin-lit`) on the leading edge (a 3 px bar on the inner left), label in full ink | crossfade `--dp-d-tick` |
| Disabled | 40% opacity, no lift, no hover, and a cursor `not-allowed`. Its reason appears as the tooltip (COPY or none) | — |
| Primary action | the amber accent fill on the plate (the existing "Service ship" style) | as above |
| Danger action | the existing red accent on the leading edge, never a red fill | as above |

Text never changes weight between states. Only colour and opacity change, so nothing shifts layout.

## Show-route screens: the one primary action each (focus starts here)
| Screen (bench id) | Primary action | Secondary |
|---|---|---|
| `title` / `mainMenu` | the Swarm door (first run), or Continue (has a save) | the Adventure door, Settings |
| `new-game` | Start | Back |
| the Swarm door | Launch | hull and difficulty selection, Daily, Trials |
| `swarm-teach` / level-up cards | the first card (focus), any card by click or 1-3 | — |
| `game-over` (Run Over) | Again | Title, Share card |
| `pause` | Resume | Settings, Quit to title |
| `station-dock` / `station-hub` | Jobs (when a job is open), else Undock | Market, Shipyard, People |
| `popup-confirm` | the safe choice | the destructive choice (never focused first) |

## Layout invariants (never break these)
- **Positions are fixed to today's layout** (CX-055: polish, never redesign).
- **An 8 px grid.** Labels are ≥ 13 px (desktop) and ≥ 14 px (phone).
- **Touch targets** are ≥ 44 px.
- **One primary action per screen.**
- **No modal over the fight in Swarm** except the level-up cards, which are 6 s at most (CX-023).

## Targets
- A static test: every interactive element on the show-route screens has the six states via the tokens, with no
  literal colours or durations in their CSS.
- The bench `--walk`: focus starts on the primary action listed above, for each screen.
