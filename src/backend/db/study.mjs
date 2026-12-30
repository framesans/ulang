// Reads eligible queues and atomically records or reverses review operations.
import { NEW_CARDS_PER_DAY } from '../config.mjs';

export const introducedToday = `(
  SELECT COUNT(*) FROM cards introduced JOIN decks owned ON owned.id= introduced.deck_id
  WHERE owned.owner=day.owner AND (SELECT MIN(reviewed_at) FROM review_log WHERE card_id=introduced.id)
    BETWEEN day.start AND day.end
)`;
export const dayQuery = `WITH day AS (SELECT ? AS start, ? AS end, ? AS now, ? AS owner),
  allowance AS (SELECT MAX(0,COALESCE((SELECT new_cards_per_day FROM learning_preferences WHERE owner=day.owner),${NEW_CARDS_PER_DAY})-${introducedToday}) AS remaining,
    COALESCE((SELECT new_cards_per_day FROM learning_preferences WHERE owner=day.owner),${NEW_CARDS_PER_DAY}) AS daily_limit FROM day)`;
const remainingNew = '(SELECT remaining FROM allowance)';
const stats = `
  (SELECT COUNT(*) FROM cards WHERE deck_id = deck.id AND due_at <= day.now) AS due_count,
  (SELECT COUNT(*) FROM cards WHERE deck_id = deck.id AND due_at > day.now AND due_at <= day.end) AS later_count,
  (SELECT COUNT(*) FROM cards WHERE deck_id = deck.id AND due_at IS NULL) AS total_new,
  (SELECT COUNT(*) FROM cards WHERE deck_id = deck.id) AS card_count,
  (SELECT MAX(last_reviewed_at) FROM cards WHERE deck_id = deck.id) AS last_studied_at,
  MIN((SELECT COUNT(*) FROM cards WHERE deck_id = deck.id AND due_at IS NULL), ${remainingNew}) AS new_count,
  (SELECT MIN(due_at) FROM cards WHERE deck_id = deck.id AND due_at > day.now) AS next_due_at`;
const dayArgs = (day, now, owner) => [day.start, day.end, now, owner];

export function prepareDeckStudyCounts(db,owner,day,now) {
  return db.prepare(`
    ${dayQuery}
    SELECT deck.id, deck.name, COALESCE(deck.source_lang,'de') AS source_lang,
      COALESCE(deck.target_lang,'en') AS target_lang, ${stats}
    FROM decks AS deck CROSS JOIN day WHERE deck.owner = ? ORDER BY deck.name, deck.id
  `).bind(...dayArgs(day, now, owner), owner);
}

export async function listDeckStudyCounts(db,owner,day,now) {
  return (await prepareDeckStudyCounts(db,owner,day,now).all()).results;
}

export async function getStudyQueue(db, owner, deckId, day, now) {
  const [details, queue] = await db.batch([
    db.prepare(`
      ${dayQuery} SELECT COUNT(*) AS deck_count, MIN(cards.due_at) FILTER(WHERE cards.due_at>day.now) AS next_due_at,
      SUM(cards.due_at>day.now AND cards.due_at<=day.end) AS later_count,
      SUM(cards.due_at<=day.now) AS due_count,
      SUM(cards.due_at IS NULL AND cards.id IS NOT NULL) AS total_new, ${remainingNew} AS remaining,(SELECT daily_limit FROM allowance) AS daily_limit
      FROM decks deck LEFT JOIN cards ON cards.deck_id=deck.id CROSS JOIN day
      WHERE deck.owner=? AND (? IS NULL OR deck.id=?)
    `).bind(...dayArgs(day, now, owner), owner, deckId, deckId),
    db.prepare(`
      ${dayQuery}, eligible AS (
        SELECT cards.*, deck.name AS deck_name, COALESCE(deck.source_lang,'de') AS source_lang,
          COALESCE(deck.target_lang,'en') AS target_lang
        FROM cards JOIN decks deck ON deck.id=cards.deck_id WHERE deck.owner=? AND (? IS NULL OR deck.id=?)
      ), ranked_new AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY deck_id ORDER BY created_at,id) AS position, created_at, deck_id
        FROM eligible WHERE due_at IS NULL
      ), new_cards AS (
        SELECT id FROM ranked_new ORDER BY position,created_at,deck_id,id LIMIT ${remainingNew}
      ) SELECT eligible.* FROM eligible CROSS JOIN day
      WHERE due_at<=day.now OR id IN (SELECT id FROM new_cards)
      ORDER BY due_at IS NULL, due_at, (SELECT position FROM ranked_new WHERE ranked_new.id=eligible.id),created_at,deck_id,id
      LIMIT 200
    `).bind(...dayArgs(day, now, owner), owner, deckId, deckId),
  ]);
  const state = details.results[0];
  if (deckId && !state.deck_count) return null;
  let next = state.next_due_at;
  if (state.daily_limit>0 && state.total_new > state.remaining) next = Math.min(next ?? Infinity, day.end + 1);
  return { cards: queue.results, next_due_at: next, later_count: state.later_count ?? 0,
    available_count:(state.due_count??0)+Math.min(state.total_new??0,state.remaining) };
}

export async function findStudyCard(db, owner, cardId) {
  const { results: [card] } = await db.prepare(`
    SELECT cards.*, decks.name AS deck_name, COALESCE(decks.source_lang,'de') AS source_lang, COALESCE(decks.target_lang,'en') AS target_lang FROM cards JOIN decks ON decks.id = cards.deck_id
    WHERE cards.id = ? AND decks.owner = ?
  `).bind(cardId, owner).all();
  return card;
}

export async function findOperation(db, owner, operationId) {
  const { results: [operation] } = await db.prepare(
    'SELECT * FROM review_operations WHERE owner = ? AND operation_id = ?'
  ).bind(owner, operationId).all();
  return operation;
}

export async function recordReview(db, owner, card, operationId, rating, now, next, day, zone, requestZone) {
  const reviewId = crypto.randomUUID();
  const previous = Object.fromEntries(['due_at','interval_days','ease','reps','lapses','last_reviewed_at'].map(field => [field, card[field]]));
  const [, , , update] = await db.batch([
    db.prepare('INSERT INTO learning_preferences(owner,time_zone) VALUES (?,?) ON CONFLICT(owner) DO NOTHING').bind(owner,zone),
    db.prepare(`
      ${dayQuery}
      INSERT INTO review_operations(owner,operation_id,card_id,rating,time_zone,expected_revision,review_id,previous_state)
      SELECT ?, ?, cards.id, ?, ?, cards.revision, ?, ?
      FROM cards JOIN decks AS deck ON deck.id = cards.deck_id CROSS JOIN day
      WHERE cards.id = ? AND deck.owner = ? AND cards.revision = ?
        AND (SELECT time_zone FROM learning_preferences WHERE owner=day.owner)=?
        AND (cards.due_at <= day.now OR (cards.due_at IS NULL AND ${remainingNew} > 0))
      ON CONFLICT(owner,operation_id) DO NOTHING
    `).bind(...dayArgs(day, now, owner), owner, operationId, rating, requestZone, reviewId, JSON.stringify(previous), card.id, owner, card.revision, zone),
    db.prepare(`
      INSERT INTO review_log(id,card_id,deck_id,rating,reviewed_at,interval_before,interval_after,ease_after)
      SELECT ?, cards.id, cards.deck_id, ?, ?, cards.interval_days, ?, ?
      FROM cards JOIN review_operations op ON op.card_id = cards.id WHERE op.review_id = ?
    `).bind(reviewId, rating, now, next.interval_days, next.ease, reviewId),
    db.prepare(`
      UPDATE cards SET due_at=?, interval_days=?, ease=?, reps=?, lapses=?, last_reviewed_at=?, revision=revision+1
      WHERE id=? AND EXISTS (SELECT 1 FROM review_operations WHERE review_id=?)
      RETURNING *
    `).bind(next.due_at,next.interval_days,next.ease,next.reps,next.lapses,now,card.id,reviewId),
  ]);
  return update.results[0];
}

export async function undoReview(db, owner, operation) {
  const previous = JSON.parse(operation.previous_state);
  // A unique marker prevents a repeated undo from matching the update and history deletion.
  const marker = crypto.randomUUID();
  const [, update] = await db.batch([
    db.prepare(`
      UPDATE review_operations SET undone=1, undo_marker=?
      WHERE owner=? AND operation_id=? AND undone=0
        AND rowid=(SELECT MAX(rowid) FROM review_operations WHERE owner=?) AND EXISTS (
        SELECT 1 FROM cards JOIN decks ON decks.id=cards.deck_id
        WHERE cards.id=review_operations.card_id AND decks.owner=? AND cards.revision=expected_revision+1
      )
    `).bind(marker,owner,operation.operation_id,owner,owner),
    db.prepare(`
      UPDATE cards SET due_at=?,interval_days=?,ease=?,reps=?,lapses=?,last_reviewed_at=?,revision=revision+1
      WHERE id=? AND EXISTS (SELECT 1 FROM review_operations WHERE undo_marker=?)
      RETURNING *
    `).bind(previous.due_at,previous.interval_days,previous.ease,previous.reps,previous.lapses,previous.last_reviewed_at,operation.card_id,marker),
    db.prepare('DELETE FROM review_log WHERE id=? AND EXISTS (SELECT 1 FROM review_operations WHERE undo_marker=?)').bind(operation.review_id,marker),
  ]);
  return update.results[0];
}
