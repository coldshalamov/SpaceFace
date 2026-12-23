// src/ui/swarmWagerPrompt.js — a Swarm event's wager on the flight decision deck.
//
// src/systems/swarmEvents.js arms each seeded card and publishes its wager on
// `swarm:eventTelegraphed`: ENGAGE fires the event as authored and pays the stated bounty, REFUSE
// stands the room down and forfeits both. The deadline is the director's own fire line and the
// unanswered default is authored (`wager.timeout`), so this adapter only draws the offer and
// returns exactly one `swarm:eventVerdict`.
//
// Kiln's bet never lands here: it is offered in the between-round breath (src/ui/pilotCards.js)
// with no flight clock, never as a card over a live round.

import { getPromptDeck } from './promptDeck.js';

const DECK_ID = 'swarm:event-wager';

export function createSwarmWagerPrompt({ bus }) {
  const settle = () => !!getPromptDeck()?.resolveDecision(DECK_ID);
  const offs = [
    bus.on('swarm:eventTelegraphed', (payload) => {
      if (!payload?.eventId || !payload.wager || payload.eventId === 'kiln') return;
      const deck = getPromptDeck();
      if (!deck) return;
      const score = Number(payload.wager.score);
      deck.offerDecision({
        id: DECK_ID,
        kind: 'warn',
        sender: 'ARENA EVENT',
        statusFlag: 'WAGER',
        headline: String(payload.name || payload.eventId).toUpperCase(),
        detail: `${String(payload.telegraph || 'The room is about to move.')}${score > 0 ? ` +${Math.round(score)} score if it lands.` : ''}`,
        deadlineAt: Number.isFinite(payload.deadlineAt) ? Number(payload.deadlineAt) : null,
        choices: [
          { id: 'accept', label: 'ENGAGE' },
          { id: 'refuse', label: 'REFUSE', danger: true, cancel: true },
        ],
        onChoose: (choiceId, source) => {
          deck.resolveDecision(DECK_ID);
          bus.emit('swarm:eventVerdict', {
            wave: payload.wave, eventId: payload.eventId, accept: choiceId === 'accept', source,
          });
        },
      });
    }),
    // Any settlement the room reports (spend, decline, calm) retires the offer.
    bus.on('swarm:event', settle),
  ];
  return {
    destroy() {
      for (const off of offs.splice(0)) off?.();
      settle();
    },
  };
}
