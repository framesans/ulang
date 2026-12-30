// Holds the SQL for reading, creating, and deleting decks.
export function selectDecks(db, owner) {
  return db.prepare('SELECT id, name, source_lang, target_lang FROM decks WHERE owner = ? ORDER BY name, id').bind(owner);
}

export function insertDeck(db, owner, id, name, sourceLang, targetLang) {
  return db.prepare('INSERT INTO decks (id, owner, name, source_lang, target_lang) VALUES (?, ?, ?, ?, ?)').bind(id, owner, name, sourceLang, targetLang).run();
}

export function deleteDeckIfCountMatches(db, owner, id, count) {
  return db.prepare(`
      DELETE FROM decks WHERE id = ? AND owner = ?
        AND (SELECT COUNT(*) FROM cards WHERE deck_id = decks.id) = ?
    `).bind(id, owner, count).run();
}

export async function findDeck(db, owner, id) {
  const { results: [deck] } = await db.prepare(
    'SELECT source_lang, target_lang FROM decks WHERE owner = ? AND id = ?'
  ).bind(owner, id).all();
  return deck;
}

export async function updateDeckName(db, owner, id, name) {
  const { results: [deck] } = await db.prepare(`
    UPDATE decks SET name = ? WHERE owner = ? AND id = ?
    RETURNING id, name, source_lang, target_lang
  `).bind(name, owner, id).all();
  return deck;
}
