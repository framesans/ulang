// Serves daily study counts, queues, and server-calculated reviews.
import { getPreferences } from '../db/preferences.mjs';
import { STARTING_EASE } from '../config.mjs';
import { findStudyCard, findOperation, getStudyQueue, listDeckStudyCounts, recordReview, undoReview } from '../db/study.mjs';
import { json } from '../lib/responses.mjs';
import { previewIntervals, RATINGS, schedule } from '../lib/srs.mjs';
import { studyCalendar } from '../lib/calendar.mjs';

const scheduleState = card => card.due_at === null ? { ...card, ease: STARTING_EASE } : card;
export const withPreviews = (card, now) => ({ ...card, previewIntervals: previewIntervals(scheduleState(card), now) });
const failure = (code, error, status = 409) => json({ code, error }, status);
const validOperation = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);

export async function calendar(db, owner, zone, now) {
  const preferences = await getPreferences(db,owner);
  try {
    // Validate the request even when this account already has a fixed learning timezone.
    studyCalendar(zone ?? 'UTC',now);
    const timeZone = preferences.initialized ? preferences.time_zone : zone ?? 'UTC';
    return {...studyCalendar(timeZone,now), timeZone};
  }
  catch { return null; }
}

export async function listStudyDecks(db, owner, params) {
  const now = Date.now();
  const day = await calendar(db, owner, params.get('time_zone'), now);
  if (!day) return failure('invalid_timezone','Choose a valid timezone.',400);
  return json({ decks: await listDeckStudyCounts(db, owner, day, now) });
}

export async function studyDeck(db, owner, deckId, params) {
  const now = Date.now();
  const day = await calendar(db, owner, params.get('time_zone'), now);
  if (!day) return failure('invalid_timezone','Choose a valid timezone.',400);
  const session = await getStudyQueue(db, owner, deckId, day, now);
  if (!session) return failure('deck_not_found','This deck is unavailable.',404);
  return json({ ...session, cards: session.cards.map(card => withPreviews(card, now)) });
}

async function replay(db, owner, operation, cardId, body, now) {
  if (operation.card_id !== cardId || operation.rating !== body.rating || operation.time_zone !== (body.time_zone ?? 'UTC') || operation.expected_revision !== body.expected_revision)
    return failure('operation_conflict','This operation ID was already used.');
  if (operation.undone) return failure('review_undone','This review has already been undone.');
  const card = await findStudyCard(db, owner, cardId);
  if (!card || card.revision !== operation.expected_revision + 1)
    return failure('stale_review','This review was saved, but the card has changed. Refresh the session.');
  return json(withPreviews(card, now));
}

export async function reviewCard(db, owner, cardId, body) {
  if (!RATINGS.includes(body.rating)) return failure('invalid_rating','Choose a valid rating.',400);
  const card = await findStudyCard(db, owner, cardId);
  if (!card) return failure('card_not_found','This card is unavailable.',404);
  if (!validOperation(body.operation_id) || !Number.isSafeInteger(body.expected_revision) || body.expected_revision < 0)
    return failure('upgrade_required','Refresh Recall before submitting another review.',400);
  const now = Date.now();
  const existing = await findOperation(db, owner, body.operation_id);
  if (existing) return replay(db,owner,existing,cardId,body,now);
  if (card.revision !== body.expected_revision) return failure('stale_review','This card changed. Refresh the session.');
  if (card.due_at !== null && card.due_at > now) return failure('not_due','This card is not due yet.');
  const day = await calendar(db,owner,body.time_zone,now);
  if (!day) return failure('invalid_timezone','Choose a valid timezone.',400);
  const next = schedule(scheduleState(card),body.rating,now);
  if (next.interval_days > 0) next.due_at = day.midnight(next.interval_days);
  const updated = await recordReview(db,owner,card,body.operation_id,body.rating,now,next,day,day.timeZone,body.time_zone ?? 'UTC');
  if (updated) return json(withPreviews({...card,...updated},now));
  const raced = await findOperation(db,owner,body.operation_id);
  if (raced) return replay(db,owner,raced,cardId,body,now);
  return failure('stale_review','This card or daily allowance changed. Refresh the session.');
}

export async function undoLastReview(db, owner, body) {
  if (!validOperation(body.operation_id)) return failure('invalid_operation','Choose a saved review.',400);
  const operation = await findOperation(db,owner,body.operation_id);
  if (!operation) return failure('review_not_found','This review cannot be undone.',404);
  if (operation.undone) return failure('already_undone','This review was already undone.');
  const card = await undoReview(db,owner,operation);
  if (!card) return failure('stale_review','This card has changed since the review.');
  return json(withPreviews(card,Date.now()));
}

export async function getCurrentCard(db,owner,id) {
  const card=await findStudyCard(db,owner,id);
  return card?json(withPreviews(card,Date.now())):failure('card_not_found','This card is unavailable.',404);
}
