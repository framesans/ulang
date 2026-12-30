// Persists owner-scoped practice metadata without writing any scheduled-review tables.
import { PracticeError, SESSION_TTL } from '../lib/practice-history.mjs';
import { eligible, germanNoun } from '../../shared/practice.mjs';
const first=async statement=>(await statement.all()).results[0];
export const sessionFor=(db,owner,id)=>first(db.prepare('SELECT * FROM practice_sessions WHERE owner=? AND id=?').bind(owner,id));
export function publicSession(row){
  const {owner,start_payload,deck_scope,options,...session}=row;
  return {...session,deck_ids:JSON.parse(deck_scope),options:JSON.parse(options),interrupted:row.status==='active'&&row.last_activity_at<Date.now()-86400000};
}
export function publicAttempt(row){const {owner,payload,...attempt}=row;return attempt;}
export async function startSession(db,owner,input,now){
  const payload=JSON.stringify(input),existing=await sessionFor(db,owner,input.id);
  if(existing){if(existing.start_payload!==payload)throw new PracticeError('Session ID already has different settings.',409);return publicSession(existing);}
  const {results:decks}=await db.prepare('SELECT id FROM decks WHERE owner=? AND id IN (SELECT value FROM json_each(?))').bind(owner,JSON.stringify(input.deck_ids)).all();
  if(decks.length!==input.deck_ids.length)throw new PracticeError('One of these decks is no longer available.',404);
  await db.prepare(`INSERT INTO practice_sessions(id,owner,mode,deck_scope,options,start_payload,started_at,last_activity_at,status,planned_count)
    SELECT ?,?,?,?,?,?,?,?,'active',? WHERE
    (SELECT COUNT(*) FROM practice_sessions WHERE owner=? AND started_at>=?)<200
    AND (SELECT COUNT(*) FROM practice_sessions WHERE owner=?)<20000
    AND (SELECT COUNT(*) FROM decks WHERE owner=? AND id IN (SELECT value FROM json_each(?)))=?
    ON CONFLICT(id) DO NOTHING`).bind(input.id,owner,input.mode,JSON.stringify(input.deck_ids),JSON.stringify(input.options),payload,now,now,input.planned_count,owner,now-86400000,owner,owner,JSON.stringify(input.deck_ids),input.deck_ids.length).run();
  const session=await sessionFor(db,owner,input.id);
  if(!session)throw new PracticeError('Session limit reached or deck changed. Try again later; export and clear old practice history if needed.',429);
  if(session.start_payload!==payload)throw new PracticeError('Conflicting session ID.',409);
  return publicSession(session);
}
export async function recordAttempt(db,owner,session,input,now){
  const payload=JSON.stringify(input),find=()=>first(db.prepare('SELECT * FROM practice_attempts WHERE owner=? AND session_id=? AND operation_id=?').bind(owner,session.id,input.operation_id));
  const replay=await find();
  if(replay){if(replay.payload!==payload)throw new PracticeError('Attempt ID already has different data.',409);return publicAttempt(replay);}
  if(session.status!=='active'||session.last_activity_at<now-SESSION_TTL)throw new PracticeError('This session is closed or expired. Start a new session.',409,'practice_closed');
  const card=await first(db.prepare('SELECT c.*,d.source_lang,d.target_lang FROM cards c JOIN decks d ON d.id=c.deck_id WHERE c.id=? AND d.owner=?').bind(input.card_id,owner));
  if(!card||card.revision!==input.card_revision||!JSON.parse(session.deck_scope).includes(card.deck_id))throw new PracticeError('This card changed, was deleted, or moved outside the session. Discard this pending attempt and continue.',409,'practice_card_changed');
  if(!eligible(card,session.mode,JSON.parse(session.options).listening))throw new PracticeError('This card is no longer eligible for the exercise.',409,'practice_card_changed');
  const article=session.mode==='articles'?germanNoun(card)?.article:null;
  const id=crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO practice_attempts(id,operation_id,session_id,owner,card_id,deck_id,mode,recorded_at,question_no,outcome,assessment,category,duration_ms,revealed,hint_used,overridden,automatic_outcome,expected_article,payload)
      SELECT ?,?,s.id,s.owner,c.id,c.deck_id,s.mode,?,?,?,?,?,?,?,?,?,?,?,?
      FROM practice_sessions s JOIN cards c ON c.id=? JOIN decks d ON d.id=c.deck_id AND d.owner=s.owner
      WHERE s.id=? AND s.owner=? AND s.status='active' AND s.last_activity_at>=?
      AND c.revision=? AND c.deck_id IN (SELECT value FROM json_each(s.deck_scope))
      AND (SELECT COUNT(*) FROM practice_attempts WHERE session_id=s.id)<2000
      AND (SELECT COUNT(*) FROM practice_attempts WHERE owner=s.owner AND recorded_at>=?)<20000
      AND (SELECT COUNT(*) FROM practice_attempts WHERE owner=s.owner)<250000
      ON CONFLICT DO NOTHING`).bind(id,input.operation_id,now,input.question_no,input.outcome,input.assessment,input.category,input.duration_ms,Number(input.revealed),Number(input.hint_used),Number(input.overridden),input.automatic_outcome,article,payload,input.card_id,session.id,owner,now-SESSION_TTL,card.revision,now-86400000),
    db.prepare(`UPDATE practice_sessions SET last_activity_at=MAX(last_activity_at,?) WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM practice_attempts WHERE id=?)`).bind(now,owner,session.id,id),
  ]);
  const result=await find();
  if(!result)throw new PracticeError('Attempt not saved: question already recorded, session changed, or practice limit reached.',409,'practice_conflict');
  if(result.payload!==payload)throw new PracticeError('Attempt ID already has different data.',409);
  return publicAttempt(result);
}
export async function finishSession(db,owner,id,status,now){
  const session=await sessionFor(db,owner,id);
  if(!session)throw new PracticeError('Practice session not found.',404);
  if(session.status!=='active'&&session.status!==status)throw new PracticeError('Session was already closed differently.',409,'practice_closed');
  await db.prepare("UPDATE practice_sessions SET status=?,completed_at=?,last_activity_at=MAX(last_activity_at,?) WHERE owner=? AND id=? AND status='active'").bind(status,now,now,owner,id).run();
  const updated=await sessionFor(db,owner,id);
  if(updated.status!==status)throw new PracticeError('Session changed in another tab.',409,'practice_closed');
  return publicSession(updated);
}
export async function historyPage(db,owner,{limit,cursor,mistakes=false,sessions=false}){
  const table=sessions?'practice_sessions':'practice_attempts',time=sessions?'started_at':'recorded_at';
  const predicate=mistakes?"AND (automatic_outcome IN ('incorrect','near_match') OR outcome='self_missed')":'';
  const {results}=await db.prepare(`SELECT * FROM ${table} WHERE owner=? ${predicate}
    AND (${time}<? OR (${time}=? AND id<?)) ORDER BY ${time} DESC,id DESC LIMIT ?`).bind(owner,cursor[0],cursor[0],cursor[1],limit+1).all();
  const rows=results.slice(0,limit),last=rows.at(-1);
  return {items:rows.map(sessions?publicSession:publicAttempt),next_cursor:results.length>limit?JSON.stringify([last[time],last.id]):null};
}
export async function practiceSummary(db,owner,start,end){
  const {results}=await db.prepare(`SELECT mode,assessment,outcome,automatic_outcome,category,overridden,COUNT(*) AS count
    FROM practice_attempts WHERE owner=? AND recorded_at>=? AND recorded_at<=?
    GROUP BY mode,assessment,outcome,automatic_outcome,category,overridden`).bind(owner,start,end).all();
  return {start,end,groups:results};
}
export async function clearHistory(db,owner){
  // One owner-scoped delete cascades only into practice_attempts.
  await db.prepare('DELETE FROM practice_sessions WHERE owner=?').bind(owner).run();
  return {cleared:true};
}
