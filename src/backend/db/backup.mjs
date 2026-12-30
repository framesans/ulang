// Reads bounded owner snapshots and commits an import as one D1 batch.
import { LIMITS, ImportError, byteLength, MAX_BACKUP_BYTES } from '../lib/backup-format.mjs';

export async function readBackupSnapshot(db, owner) {
  const [version,decks,cards,reviews] = await db.batch([
    db.prepare('SELECT version FROM library_versions WHERE owner=?').bind(owner),
    db.prepare('SELECT id,name,source_lang,target_lang FROM decks WHERE owner=? ORDER BY id LIMIT ?').bind(owner,LIMITS.decks+1),
    db.prepare(`
      SELECT c.id,c.deck_id,c.front,c.back,c.example,c.example_translation,c.note,c.created_at,
        c.due_at,c.interval_days,c.ease,c.reps,c.lapses,c.last_reviewed_at
      FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner=? ORDER BY c.id LIMIT ?
    `).bind(owner,LIMITS.cards+1),
    db.prepare(`
      SELECT r.id,r.card_id,c.deck_id,r.rating,r.reviewed_at,r.interval_before,r.interval_after,r.ease_after
      FROM review_log r JOIN cards c ON c.id=r.card_id JOIN decks d ON d.id=c.deck_id
      WHERE d.owner=? ORDER BY r.reviewed_at,r.id LIMIT ?
    `).bind(owner,LIMITS.reviews+1),
  ]);
  const data = { decks:decks.results,cards:cards.results,reviews:reviews.results };
  if (Object.keys(data).some(key => data[key].length > LIMITS[key]) || byteLength(JSON.stringify(data)) > MAX_BACKUP_BYTES)
    throw new ImportError('This library exceeds the supported backup limits.',413);
  return { version:version.results[0]?.version ?? 0,data };
}

function chunks(rows) {
  const result = [];
  let chunk = [], size = 2;
  for (const row of rows) {
    const bytes = byteLength(JSON.stringify(row))+1;
    if (size+bytes > 64*1024 && chunk.length) { result.push(chunk); chunk=[]; size=2; }
    chunk.push(row); size+=bytes;
  }
  if (chunk.length) result.push(chunk);
  return result;
}

const deckSQL = 'INSERT INTO decks(id,owner,name,source_lang,target_lang) SELECT json_extract(value,\'$.id\'), ?, json_extract(value,\'$.name\'), json_extract(value,\'$.source_lang\'), json_extract(value,\'$.target_lang\') FROM json_each(?)';
const insertSQL = (table,fields) => `INSERT INTO ${table}(${fields.join(',')}) SELECT ${fields.map(field => "json_extract(value,'$."+field+"')").join(',')} FROM json_each(?)`;
const cardSQL = insertSQL('cards',['id','deck_id','front','back','example','example_translation','note','created_at','due_at','interval_days','ease','reps','lapses','last_reviewed_at']);
const reviewSQL = insertSQL('review_log',['id','card_id','deck_id','rating','reviewed_at','interval_before','interval_after','ease_after']);

export async function applyImport(db, owner, version, changes) {
  const id = crypto.randomUUID();
  const statements = [
    // The CHECK constraint aborts the entire batch if any owner data changed since preview.
    db.prepare('INSERT INTO import_guard(id,valid) VALUES (?,COALESCE((SELECT version FROM library_versions WHERE owner=?),0)=?)').bind(id,owner,version),
  ];
  for (const rows of chunks(changes.decks)) statements.push(db.prepare(deckSQL).bind(owner,JSON.stringify(rows)));
  for (const rows of chunks(changes.cards)) statements.push(db.prepare(cardSQL).bind(JSON.stringify(rows)));
  for (const rows of chunks(changes.reviews)) statements.push(db.prepare(reviewSQL).bind(JSON.stringify(rows)));
  // Verify every planned ID and relationship before the transaction can complete.
  for (const [table,rows] of [['decks',changes.decks],['cards',changes.cards],['review_log',changes.reviews]]) {
    for (const part of chunks(rows.map(row => ({id:row.id,deck_id:row.deck_id,card_id:row.card_id})))) {
      const match = table === 'decks' ? 'item.owner=?' : table === 'cards'
        ? "item.deck_id=json_extract(expected.value,'$.deck_id')"
        : "item.card_id=json_extract(expected.value,'$.card_id') AND item.deck_id=json_extract(expected.value,'$.deck_id')";
      const args = [JSON.stringify(part)];
      if (table === 'decks') args.push(owner);
      args.push(part.length,id);
      statements.push(db.prepare(`UPDATE import_guard SET valid=(
        SELECT COUNT(*) FROM json_each(?) expected JOIN ${table} item ON item.id=json_extract(expected.value,'$.id')
        WHERE ${match}
      )=? WHERE id=?`).bind(...args));
    }
  }
  statements.push(db.prepare('DELETE FROM import_guard WHERE id=?').bind(id));
  await db.batch(statements);
}
