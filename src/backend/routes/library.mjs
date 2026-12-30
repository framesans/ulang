// Loads the signed-in user’s deck and card lists.
import { DEFAULT_SOURCE_LANG, DEFAULT_TARGET_LANG } from '../config.mjs';
import { selectCards } from '../db/cards.mjs';
import { selectDecks } from '../db/decks.mjs';
import { json } from '../lib/responses.mjs';

export async function getLibrary(db, owner) {
  const [decks, cards] = await db.batch([selectDecks(db, owner), selectCards(db, owner)]);
  return json({
    decks: decks.results.map(deck => ({
      ...deck,
      source_lang: deck.source_lang ?? DEFAULT_SOURCE_LANG,
      target_lang: deck.target_lang ?? DEFAULT_TARGET_LANG,
    })),
    cards: cards.results,
  });
}
