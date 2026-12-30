// Reads stable, owner-scoped backup pages and vocabulary without loading review history for CSV.
import { ImportError,byteLength } from '../lib/backup-format.mjs';
import { backupLimits,MAX_PART_BYTES,PAGE_ROWS,sessionFields,attemptFields } from '../lib/backup-v2.mjs';
import { deckFields,cardFields,reviewFields } from '../lib/backup-format.mjs';
export const backupSources={
  decks:{table:'decks x',owner:'x.owner',fields:deckFields},
  cards:{table:'cards x JOIN decks d ON d.id=x.deck_id',owner:'d.owner',fields:cardFields},
  reviews:{table:'review_log x JOIN decks d ON d.id=x.deck_id',owner:'d.owner',fields:reviewFields},
  sessions:{table:'practice_sessions x',owner:'x.owner',fields:sessionFields},
  attempts:{table:'practice_attempts x',owner:'x.owner',fields:attemptFields},
  preferences:{table:'learning_preferences x',owner:'x.owner',fields:['new_cards_per_day','daily_review_goal','practice_size','practice_order','practice_mode','time_zone']},
};
export const revisionSQL='SELECT COALESCE((SELECT version FROM library_versions WHERE owner=?),0) AS version';
export async function exportManifest(db,owner,scope='full'){
  if(!['full','history'].includes(scope))throw new ImportError('Choose a full backup or learning history.');
  const keys=Object.keys(backupSources);
  const result=await db.batch([db.prepare(revisionSQL).bind(owner),...keys.map(key=>{const source=backupSources[key];return db.prepare(`SELECT COUNT(*) AS count FROM ${source.table} WHERE ${source.owner}=?`).bind(owner);})]);
  const counts=Object.fromEntries(keys.map((key,i)=>[key,scope==='history'&&!['sessions','attempts'].includes(key)?0:result[i+1].results[0].count]));
  for(const key of keys)if(counts[key]>backupLimits[key])throw new ImportError('Library exceeds the v2 '+key+' backup limit. Export and clear practice history first if applicable.',413);
  return {revision:result[0].results[0].version,manifest:{app:'ulang',version:2,scope,exported_at:Date.now(),counts}};
}
export async function exportPage(db,owner,entity,version,cursor=''){
  const source=backupSources[entity];if(!source||cursor.length>100||!Number.isSafeInteger(version)||version<0)throw new ImportError('Invalid export page.');
  const key=entity==='preferences'?'x.owner':'x.id';
  const [revision,result]=await db.batch([db.prepare(revisionSQL).bind(owner),db.prepare(`SELECT ${source.fields.map(field=>'x.'+field).join(',')} FROM ${source.table} WHERE ${source.owner}=? AND ${key}>? ORDER BY ${key} LIMIT ?`).bind(owner,entity==='preferences'?(cursor?owner:''):cursor,PAGE_ROWS)]);
  if(revision.results[0].version!==version)throw new ImportError('Your data changed during export. Start the download again.',409);
  const rows=[];let bytes=2;
  for(const raw of result.results){
    const row=entity==='sessions'?{...raw,deck_scope:JSON.parse(raw.deck_scope),options:JSON.parse(raw.options)}:raw;
    const size=byteLength(JSON.stringify(row))+1;
    if(bytes+size>MAX_PART_BYTES-2048)break;
    rows.push(row);bytes+=size;
  }
  return {entity,rows,next_cursor:rows.length&&(rows.length<result.results.length||result.results.length===PAGE_ROWS)?(entity==='preferences'?'done':rows.at(-1).id):null};
}
export async function csvPage(db,owner,deck,cursor=''){
  if(cursor.length>100)throw new ImportError('Invalid CSV cursor.');
  const [revision,data]=await db.batch([db.prepare(revisionSQL).bind(owner),db.prepare(`SELECT c.id,d.name,d.source_lang,d.target_lang,c.front,c.back,c.example,c.example_translation,c.note
    FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner=? AND (?='' OR d.id=?) AND c.id>? ORDER BY c.id LIMIT 100`).bind(owner,deck,deck,cursor)]);
  return {revision:revision.results[0].version,rows:data.results};
}
