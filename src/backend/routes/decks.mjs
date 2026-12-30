// Handles deck creation, renaming, and deletion requests.
import { DEFAULT_SOURCE_LANG, DEFAULT_TARGET_LANG, LANGUAGES } from '../config.mjs';
import { deleteDeckIfCountMatches, insertDeck, updateDeckName } from '../db/decks.mjs';
import { json } from '../lib/responses.mjs';
import { field } from '../lib/validation.mjs';

export async function createDeck(db, owner, body) {
  if (!field(body.name, 80)) return json({ error: 'Enter a deck name up to 80 characters.' }, 400);
  const { source_lang = DEFAULT_SOURCE_LANG, target_lang = DEFAULT_TARGET_LANG } = body;
  if (![source_lang, target_lang].every(code => typeof code === 'string' && Object.hasOwn(LANGUAGES, code))) {
    return json({ error: 'Choose a supported source and target language.' }, 400);
  }
  const id = crypto.randomUUID();
  const name = body.name.trim();
  await insertDeck(db, owner, id, name, source_lang, target_lang);
  return json({ id, name, source_lang, target_lang }, 201);
}

export async function deleteDeck(db, owner, body) {
  if (!field(body.id, 36) || !Number.isSafeInteger(body.count) || body.count < 0) {
    return json({ error: 'Invalid deck confirmation.' }, 400);
  }
  const result = await deleteDeckIfCountMatches(db, owner, body.id, body.count);
  if (!result.meta.changes) return json({ error: 'The deck changed or is no longer available.' }, 409);
  return json({ deleted: true });
}

export async function renameDeck(db, owner, id, body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!field(name, 80)) return json({ error: 'Enter a deck name up to 80 characters.' }, 400);
  const deck = await updateDeckName(db, owner, id, name);
  if (!deck) return json({ error: 'This deck is unavailable.' }, 404);
  return json({
    ...deck,
    source_lang: deck.source_lang ?? DEFAULT_SOURCE_LANG,
    target_lang: deck.target_lang ?? DEFAULT_TARGET_LANG,
  });
}
