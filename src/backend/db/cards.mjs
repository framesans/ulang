// Holds the SQL for reading, saving, deleting, and moving cards.
export function selectCards(db, owner) {
  return db.prepare('SELECT c.id, c.deck_id, c.front, c.back, c.example, c.example_translation, c.note FROM cards c JOIN decks d ON d.id = c.deck_id WHERE d.owner = ? ORDER BY c.created_at, c.id').bind(owner);
}

export function updateCard(db, owner, id, { deckId, front, back, example, example_translation, note }) {
  return db.prepare(`
    UPDATE cards SET front = ?, back = ?, example = COALESCE(?, example),
      example_translation = COALESCE(?, example_translation), note = COALESCE(?, note)
    WHERE id = ? AND deck_id IN (SELECT id FROM decks WHERE id = ? AND owner = ?)
    RETURNING id, deck_id, front, back, example, example_translation, note
  `).bind(front, back, example, example_translation, note, id, deckId, owner).all();
}

export function insertCard(db, owner, id, { deckId, front, back, example, example_translation, note }) {
  return db.prepare(`
    INSERT INTO cards (id, deck_id, front, back, example, example_translation, note, created_at)
    SELECT ?, id, ?, ?, ?, ?, ?, ? FROM decks WHERE id = ? AND owner = ?
    RETURNING id, deck_id, front, back, example, example_translation, note
  `).bind(id, front, back, example, example_translation, note, Date.now(), deckId, owner).all();
}

export function deleteCardIfTextMatches(db, owner, { id, deckId, front, back }) {
  return db.prepare(`
      DELETE FROM cards WHERE id = ? AND deck_id = ? AND front = ? AND back = ?
        AND EXISTS (SELECT 1 FROM decks WHERE id = cards.deck_id AND owner = ?)
    `).bind(id, deckId, front, back, owner).run();
}

export async function selectCardsForMove(db, owner, ids) {
  const { results } = await db.prepare(`
    SELECT cards.id, cards.deck_id, cards.front
    FROM cards JOIN decks ON decks.id = cards.deck_id
    WHERE decks.owner = ? AND cards.id IN (SELECT value FROM json_each(?))
  `).bind(owner, JSON.stringify(ids)).all();
  return results;
}

export async function moveSelectedCards(db, owner, target, selection, movedIds, targetFronts, edits) {
  // Reject the whole move if a card or destination changed after the duplicate check.
  const assignments = edits ? `
    front = ?, back = ?, example = COALESCE(?, example),
    example_translation = COALESCE(?, example_translation), note = COALESCE(?, note),
  ` : '';
  const fields = edits ? [edits.front, edits.back, edits.example, edits.example_translation, edits.note] : [];
  const [result] = await db.batch([db.prepare(`
    WITH expected AS (
      SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.deck_id') AS deck_id,
        json_extract(value, '$.front') AS front FROM json_each(?)
    ), eligible AS MATERIALIZED (
      SELECT cards.id FROM expected JOIN cards USING (id, deck_id, front)
        JOIN decks ON decks.id = cards.deck_id WHERE decks.owner = ?
    )
    UPDATE cards SET ${assignments} deck_id = ?
    WHERE id IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM decks WHERE id = ? AND owner = ?)
      AND (SELECT COUNT(*) FROM eligible) = ?
      AND ? = (SELECT json_group_array(front)
               FROM (SELECT front FROM cards WHERE deck_id = ? ORDER BY id))
    RETURNING id, deck_id, front, back, example, example_translation, note
  `).bind(JSON.stringify(selection), owner, ...fields, target, JSON.stringify(movedIds),
    target, owner, selection.length, targetFronts, target)]);
  return result.results;
}

export async function getFrontSnapshot(db, deckId) {
  const { results: [row] } = await db.prepare(`
    SELECT json_group_array(front) AS fronts
    FROM (SELECT front FROM cards WHERE deck_id = ? ORDER BY id)
  `).bind(deckId).all();
  return row.fronts;
}

export async function insertImportedCards(db, owner, deckId, cards, frontSnapshot) {
  const rows = cards.map(card => ({ ...card, id: crypto.randomUUID() }));
  // A concurrent edit can invalidate the duplicate check. Insert the entire selection only if the fronts still match.
  const [result] = await db.batch([db.prepare(`
    INSERT INTO cards (id, deck_id, front, back, example, example_translation, note, created_at)
    SELECT json_extract(item.value, '$.id'), decks.id,
      json_extract(item.value, '$.front'), json_extract(item.value, '$.back'),
      NULLIF(json_extract(item.value, '$.example'), ''),
      NULLIF(json_extract(item.value, '$.example_translation'), ''),
      NULLIF(json_extract(item.value, '$.note'), ''), ?
    FROM decks CROSS JOIN json_each(?) AS item
    WHERE decks.owner = ? AND decks.id = ?
      AND ? = (SELECT json_group_array(front)
               FROM (SELECT front FROM cards WHERE deck_id = ? ORDER BY id))
    RETURNING id, deck_id, front, back, example, example_translation, note
  `).bind(Date.now(), JSON.stringify(rows), owner, deckId, frontSnapshot, deckId)]);
  return result.results;
}
