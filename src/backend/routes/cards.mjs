// Handles requests to save, delete, and move cards.
import {
  deleteCardIfTextMatches, getFrontSnapshot, insertCard, moveSelectedCards, selectCardsForMove, updateCard,
} from '../db/cards.mjs';
import { findDeck } from '../db/decks.mjs';
import { frontKey } from '../lib/import-cards.mjs';
import { json } from '../lib/responses.mjs';
import { field } from '../lib/validation.mjs';

export async function saveCard(db, owner, body) {
  if (!field(body.front, 4000) || !field(body.back, 4000) || !field(body.deckId, 36)) {
    return json({ error: 'Choose a deck and fill in both sides of the card.' }, 400);
  }
  if (body.id !== undefined && !field(body.id, 36)) return json({ error: 'Invalid card.' }, 400);
  const { example, example_translation, note } = body;
  if ([example, example_translation, note].some(value =>
    value !== undefined && (typeof value !== 'string' || value.length > 4000))) {
    return json({ error: 'Card details must be text up to 4000 characters.' }, 400);
  }
  const card = { ...body, example: example ?? null, example_translation: example_translation ?? null, note: note ?? null };
  if (body.id && body.target_deck_id !== undefined && body.deckId !== body.target_deck_id) {
    if (!field(body.target_deck_id, 36)) return json({ error: 'Choose a destination deck.' }, 400);
    const result = await moveSelection(db, owner, [body.id], body.target_deck_id, body.deckId, card);
    if (result.error) return result.error;
    if (result.skipped) return json({ error: 'That deck already has a card with this front. Change the front or choose another deck.' }, 409);
    return json(result.cards[0]);
  }
  const id = body.id ?? crypto.randomUUID();
  const { results: [saved] } = body.id
    ? await updateCard(db, owner, id, card)
    : await insertCard(db, owner, id, card);
  if (!saved) return json({ error: 'Card or deck not found.' }, 404);
  return json(saved, body.id ? 200 : 201);
}

export async function deleteCard(db, owner, body) {
  if (!field(body.id, 36) || !field(body.deckId, 36) || !field(body.front, 4000) || !field(body.back, 4000)) {
    return json({ error: 'Invalid card confirmation.' }, 400);
  }
  const result = await deleteCardIfTextMatches(db, owner, body);
  if (!result.meta.changes) return json({ error: 'The card changed or is no longer in this deck.' }, 409);
  return json({ deleted: true });
}

const maxMoveCards = 100;

async function moveSelection(db, owner, ids, target, source, edits) {
  const deck = await findDeck(db, owner, target);
  const selected = await selectCardsForMove(db, owner, ids);
  if (!deck || selected.length !== ids.length) {
    return { error: json({ error: 'One or more cards or the destination deck are unavailable.' }, 404) };
  }
  if (source && selected.some(card => card.deck_id !== source)) {
    return { error: json({ error: 'The selected cards changed decks. Refresh the library and try again.' }, 409) };
  }
  if (selected.some(card => card.deck_id === target)) {
    return { error: json({ error: 'Choose a destination different from the cards’ current decks.' }, 400) };
  }

  const targetFronts = await getFrontSnapshot(db, target);
  const seen = new Set(JSON.parse(targetFronts).map(frontKey));
  const byId = new Map(selected.map(card => [card.id, card]));
  const movedIds = [];
  for (const id of ids) {
    const key = frontKey(edits?.front ?? byId.get(id).front);
    if (seen.has(key)) continue;
    seen.add(key);
    movedIds.push(id);
  }

  const skipped = ids.length - movedIds.length;
  if (!movedIds.length) return { cards: [], skipped };
  const cards = await moveSelectedCards(db, owner, target, selected, movedIds, targetFronts, edits);
  if (cards.length !== movedIds.length) {
    return { error: json({ error: 'The selected cards or destination deck changed. Refresh the library and try again.' }, 409) };
  }
  return { cards, skipped };
}

export async function moveCards(db, owner, body) {
  // Keep accepting move requests from tabs opened before the new interface.
  const ids = body.card_ids ?? body.ids;
  const target = body.target_deck_id ?? body.destination;
  const source = body.card_ids === undefined ? body.source : undefined;
  if (!field(target, 36) || !Array.isArray(ids) || !ids.length || ids.length > maxMoveCards ||
      ids.some(id => !field(id, 36)) || new Set(ids).size !== ids.length) {
    return json({ error: 'Choose up to 100 different cards and a destination deck.' }, 400);
  }
  const result = await moveSelection(db, owner, ids, target, source);
  if (result.error) return result.error;
  return json({ moved: result.cards.length, skipped: result.skipped });
}
