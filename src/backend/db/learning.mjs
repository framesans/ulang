// Aggregates dashboard activity, forecasts, difficulty, and paginated vocabulary.
import { dayQuery, introducedToday, prepareDeckStudyCounts } from './study.mjs';

export async function dashboard(db, owner, day, now, preferences) {
  const boundaries = Array.from({length:7},(_,i)=>({start:day.midnight(i),end:day.midnight(i+1)}));
  const activityDays=Array.from({length:7},(_,i)=>({start:day.midnight(i-6),end:day.midnight(i-5)}));
  const [counts, progress, forecast, deckRows, activityRows, difficultRows] = await db.batch([
    db.prepare(`${dayQuery} SELECT COUNT(*) AS cards, COUNT(DISTINCT deck.id) AS decks,
      COALESCE(SUM(c.due_at<=day.now),0) AS due_count,
      COALESCE(SUM(c.due_at>day.now AND c.due_at<=day.end),0) AS later_count,
      MIN(COALESCE(SUM(c.due_at IS NULL),0),(SELECT remaining FROM allowance)) AS new_count,
      (SELECT remaining FROM allowance) AS remaining_new,
      MIN(c.due_at) FILTER(WHERE c.due_at>day.now) AS next_due_at
      FROM cards c JOIN decks deck ON deck.id=c.deck_id CROSS JOIN day WHERE deck.owner=?
    `).bind(day.start,day.end,now,owner,owner),
    db.prepare(`WITH day AS (SELECT ? AS start,? AS end,? AS owner)
      SELECT COUNT(*) AS completed, COUNT(DISTINCT log.card_id) AS unique_cards, ${introducedToday} AS introduced
      FROM review_log log JOIN cards ON cards.id=log.card_id JOIN decks ON decks.id=cards.deck_id CROSS JOIN day
      WHERE decks.owner=? AND log.reviewed_at BETWEEN day.start AND day.end
    `).bind(day.start,day.end,owner,owner),
    db.prepare(`SELECT json_extract(value,'$.start') AS start, COUNT(cards.id) AS count
      FROM json_each(?) LEFT JOIN cards ON cards.due_at>=json_extract(value,'$.start')
      AND cards.due_at<json_extract(value,'$.end') AND cards.deck_id IN (SELECT id FROM decks WHERE owner=?)
      GROUP BY json_extract(value,'$.start') ORDER BY start
    `).bind(JSON.stringify(boundaries),owner),
    prepareDeckStudyCounts(db,owner,day,now),
    db.prepare(`SELECT json_extract(value,'$.start') AS start, COUNT(log.id) AS count,
      COUNT(DISTINCT log.card_id) AS unique_cards,
      COALESCE(SUM(log.rating='again'),0) AS again, COALESCE(SUM(log.rating='hard'),0) AS hard,
      COALESCE(SUM(log.rating='good'),0) AS good, COALESCE(SUM(log.rating='easy'),0) AS easy
      FROM json_each(?) LEFT JOIN review_log log ON log.reviewed_at>=json_extract(value,'$.start')
      AND log.reviewed_at<json_extract(value,'$.end') AND log.reviewed_at<=?
      AND log.card_id IN (SELECT c.id FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner=?)
      GROUP BY json_extract(value,'$.start') ORDER BY start
    `).bind(JSON.stringify(activityDays),now,owner),
    db.prepare(`${difficultyCte} SELECT COUNT(*) AS count FROM difficulty WHERE difficulty>0`).bind(owner,now-30*86400000),
  ]);
  const decks=deckRows.results;
  const summary = {...counts.results[0],...progress.results[0],decks:decks.length};
  summary.next_scheduled_at=summary.next_due_at;
  summary.next_new_at=preferences.new_cards_per_day>0&&summary.remaining_new===0&&decks.some(deck=>deck.total_new>0)?day.end+1:null;
  if(summary.next_new_at!==null)summary.next_due_at=Math.min(summary.next_due_at??Infinity,summary.next_new_at);
  return {...summary, preferences, time_zone:day.timeZone, forecast:forecast.results,
    activity:activityRows.results, difficult_count:difficultRows.results[0].count,
    recent_decks:[...decks].sort((a,b)=>(b.last_studied_at??0)-(a.last_studied_at??0)||a.name.localeCompare(b.name)).slice(0,5),
    estimate_seconds_per_card:20, estimate_basis:'Estimate: 20 seconds per card until this tab has timed at least 5 reviews.'};
}

export const difficultyCte = `WITH recent AS (
  SELECT log.card_id,log.rating, ROW_NUMBER() OVER (PARTITION BY log.card_id ORDER BY log.reviewed_at DESC,log.rowid DESC) AS position
  FROM review_log log JOIN cards c ON c.id=log.card_id JOIN decks d ON d.id=c.deck_id
  WHERE d.owner=? AND log.reviewed_at>=?
), difficulty AS (
  SELECT card_id, SUM(rating='again') AS again_count, SUM(rating='hard') AS hard_count,
    CASE WHEN SUM(position<=2 AND rating IN ('good','easy'))=2 THEN 0
      ELSE SUM(CASE rating WHEN 'again' THEN 3 WHEN 'hard' THEN 1 ELSE 0 END) END AS difficulty
  FROM recent WHERE position<=5 GROUP BY card_id
)`;
const vocabularyFields = `c.id,c.deck_id,c.revision,c.front,c.back,c.example,c.example_translation,c.note,c.created_at,
  d.name AS deck_name,COALESCE(d.source_lang,'de') AS source_lang,COALESCE(d.target_lang,'en') AS target_lang`;

export async function vocabularyPage(db, owner, {decks=[],query='',offset=0,limit=100,difficult=false}={}) {
  const {results} = await db.prepare(`${difficult?difficultyCte:''}
    SELECT ${vocabularyFields},${difficult?'difficulty.difficulty':'0'} AS difficulty,
      ${difficult?'again_count':'0'} AS again_count,${difficult?'hard_count':'0'} AS hard_count
    FROM cards c JOIN decks d ON d.id=c.deck_id ${difficult?'JOIN difficulty ON difficulty.card_id=c.id':''}
    WHERE d.owner=? AND (?=0 OR c.deck_id IN (SELECT value FROM json_each(?)))
      AND (?='' OR instr(lower(c.front),lower(?))>0 OR instr(lower(c.back),lower(?))>0)
      ${difficult?'AND difficulty.difficulty>0':''}
    ORDER BY ${difficult?'difficulty.difficulty DESC,':''}c.created_at,c.id LIMIT ? OFFSET ?
  `).bind(...(difficult?[owner,Date.now()-30*86400000]:[]),owner,decks.length,JSON.stringify(decks),query,query,query,limit,offset).all();
  return results;
}
