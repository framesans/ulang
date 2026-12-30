// Stages validated backup pages and recovers an empty library in resumable bounded transactions.
import { ImportError,byteLength } from '../lib/backup-format.mjs';
import { entities,backupLimits,MAX_TRANSFER_BYTES,MAX_PARTS,validateManifest,validateRows } from '../lib/backup-v2.mjs';
import { digest } from '../lib/backup-plan.mjs';
import { revisionSQL } from './backup-export.mjs';
const first=async statement=>(await statement.all()).results[0];
const jobFor=(db,owner,id)=>first(db.prepare('SELECT * FROM backup_jobs WHERE owner=? AND id=?').bind(owner,id));
export async function activeTransfer(db,owner){return first(db.prepare("SELECT id,status FROM backup_jobs WHERE owner=? AND status IN ('uploading','ready','restoring','cancelling')").bind(owner));}
const view=job=>({id:job.id,status:job.status,sequence:job.sequence,chain:job.chain,bytes:job.bytes,cursor:job.cursor,manifest:JSON.parse(job.manifest),preview_token:job.preview_token});
async function requireJob(db,owner,id){const job=await jobFor(db,owner,id);if(!job)throw new ImportError('Backup transfer not found.',404);return job;}
export async function transferStatus(db,owner,id){const job=id?await jobFor(db,owner,id):await first(db.prepare("SELECT * FROM backup_jobs WHERE owner=? AND status IN ('uploading','ready','restoring','cancelling') ORDER BY updated_at DESC LIMIT 1").bind(owner));return {job:job?view(job):null};}
export async function beginTransfer(db,owner,manifest){
  validateManifest(manifest);if(manifest.scope!=='full')throw new ImportError('Learning-history exports are for inspection. Recovery requires a full backup.');
  // Unconfirmed uploads expire after 24 hours; a live recovery is never silently removed.
  await db.prepare("DELETE FROM backup_jobs WHERE owner=? AND status IN ('uploading','ready','completed','cancelled') AND updated_at<?").bind(owner,Date.now()-86400000).run();
  const active=await activeTransfer(db,owner);if(active)throw new ImportError('Resume or cancel the existing backup transfer first.',409);
  const recent=await first(db.prepare('SELECT COUNT(*) AS count FROM backup_jobs WHERE owner=? AND created_at>=?').bind(owner,Date.now()-86400000));
  if(recent.count>=20)throw new ImportError('Maximum 20 recovery transfers per account per day. Try again tomorrow.',429);
  const revision=await first(db.prepare(revisionSQL).bind(owner)),id=crypto.randomUUID(),chain=await digest(JSON.stringify(manifest));
  try{await db.prepare("INSERT INTO backup_jobs(id,owner,manifest,status,created_at,updated_at,base_version,chain) VALUES (?,?,?,'uploading',?,?,?,?)").bind(id,owner,JSON.stringify(manifest),Date.now(),Date.now(),revision.version,chain).run();}catch{throw new ImportError('A transfer was started in another tab. Open its status to resume it.',409);}
  return view(await jobFor(db,owner,id));
}
function guard(db,job,condition,args=[]){return db.prepare('INSERT INTO import_guard(id,valid) VALUES (?,('+condition+'))').bind(job.id,...args);}
const unlock=(db,job)=>db.prepare('DELETE FROM import_guard WHERE id=?').bind(job.id);
export async function uploadPart(db,owner,body){
  const {job_id,sequence,previous_hash,entity,rows,hash}=body,job=await requireJob(db,owner,job_id);
  validateRows(entity,rows);
  if(!Number.isInteger(sequence)||sequence<0||sequence>=MAX_PARTS||typeof hash!=='string'||hash!==await digest(previous_hash+'\n'+JSON.stringify({entity,rows})))throw new ImportError('Invalid backup page integrity.');
  const previous=await first(db.prepare('SELECT hash FROM backup_parts WHERE job_id=? AND sequence=?').bind(job.id,sequence));
  if(previous){if(previous.hash!==hash)throw new ImportError('Conflicting retry of a backup page.',409);return view(job);}
  if(job.status!=='uploading'||sequence!==job.sequence||previous_hash!==job.chain)throw new ImportError('Out-of-order backup page. Resume from the saved transfer position.',409);
  const bytes=byteLength(JSON.stringify({entity,rows})),count=JSON.parse(job.manifest).counts[entity];
  if(job.bytes+bytes>MAX_TRANSFER_BYTES)throw new ImportError('Backup exceeds 128 MiB.',413);
  const records=rows.map(row=>({source:row.id??'preferences',target:crypto.randomUUID(),data:row}));
  try{await db.batch([
    guard(db,job,"EXISTS(SELECT 1 FROM backup_jobs WHERE id=? AND owner=? AND status='uploading' AND sequence=? AND chain=?) AND (SELECT COUNT(*) FROM backup_rows WHERE job_id=? AND entity=?)+?<=?",[job.id,owner,sequence,previous_hash,job.id,entity,rows.length,count]),
    db.prepare("INSERT INTO backup_rows(job_id,entity,source_id,target_id,data) SELECT ?,?,json_extract(value,'$.source'),json_extract(value,'$.target'),json_extract(value,'$.data') FROM json_each(?)").bind(job.id,entity,JSON.stringify(records)),
    db.prepare('INSERT INTO backup_parts(job_id,sequence,hash) VALUES (?,?,?)').bind(job.id,sequence,hash),
    db.prepare('UPDATE backup_jobs SET sequence=sequence+1,chain=?,bytes=bytes+?,updated_at=? WHERE id=?').bind(hash,bytes,Date.now(),job.id),unlock(db,job),
  ]);}catch{const saved=await first(db.prepare('SELECT hash FROM backup_parts WHERE job_id=? AND sequence=?').bind(job.id,sequence));if(saved?.hash!==hash)throw new ImportError('Page rejected: duplicate IDs, excess records, or a concurrent transfer change.',409);}
  return view(await jobFor(db,owner,job.id));
}
const referenceChecks=[
  `SELECT 1 FROM backup_rows r LEFT JOIN backup_rows d ON d.job_id=r.job_id AND d.entity='decks' AND d.source_id=json_extract(r.data,'$.deck_id') WHERE r.job_id=? AND r.entity='cards' AND d.source_id IS NULL`,
  `SELECT 1 FROM backup_rows r LEFT JOIN backup_rows c ON c.job_id=r.job_id AND c.entity='cards' AND c.source_id=json_extract(r.data,'$.card_id') WHERE r.job_id=? AND r.entity='reviews' AND (c.source_id IS NULL OR json_extract(c.data,'$.deck_id')<>json_extract(r.data,'$.deck_id'))`,
  `SELECT 1 FROM backup_rows r LEFT JOIN backup_rows s ON s.job_id=r.job_id AND s.entity='sessions' AND s.source_id=json_extract(r.data,'$.session_id') LEFT JOIN backup_rows c ON c.job_id=r.job_id AND c.entity='cards' AND c.source_id=json_extract(r.data,'$.card_id') LEFT JOIN backup_rows d ON d.job_id=r.job_id AND d.entity='decks' AND d.source_id=json_extract(r.data,'$.deck_id') WHERE r.job_id=? AND r.entity='attempts' AND (s.source_id IS NULL OR json_extract(s.data,'$.mode')<>json_extract(r.data,'$.mode') OR json_extract(r.data,'$.recorded_at')<json_extract(s.data,'$.started_at') OR json_extract(r.data,'$.recorded_at')>json_extract(s.data,'$.last_activity_at') OR (json_extract(r.data,'$.card_id') IS NOT NULL AND (c.source_id IS NULL OR json_extract(c.data,'$.deck_id') IS NOT json_extract(r.data,'$.deck_id'))) OR (json_extract(r.data,'$.deck_id') IS NOT NULL AND d.source_id IS NULL))`,
  `SELECT 1 FROM backup_rows WHERE job_id=? AND entity='attempts' GROUP BY json_extract(data,'$.session_id'),json_extract(data,'$.question_no') HAVING COUNT(*)>1`,
  `SELECT 1 FROM backup_rows WHERE job_id=? AND entity='attempts' GROUP BY json_extract(data,'$.session_id'),json_extract(data,'$.operation_id') HAVING COUNT(*)>1`,
];
export async function previewTransfer(db,owner,id,hash){
  const job=await requireJob(db,owner,id);if(!['uploading','ready'].includes(job.status)||hash!==job.chain)throw new ImportError('Backup is incomplete or changed.',409);
  const manifest=JSON.parse(job.manifest);
  const checks=await db.batch([db.prepare(revisionSQL).bind(owner),db.prepare('SELECT entity,COUNT(*) AS count FROM backup_rows WHERE job_id=? GROUP BY entity').bind(job.id),...referenceChecks.map(sql=>db.prepare(sql+' LIMIT 1').bind(job.id)),db.prepare('SELECT (SELECT COUNT(*) FROM decks WHERE owner=?)+(SELECT COUNT(*) FROM practice_sessions WHERE owner=?) AS count').bind(owner,owner)]);
  if(checks[0].results[0].version!==job.base_version)throw new ImportError('Your data changed during upload. Cancel this transfer and preview a fresh one.',409);
  const counts=Object.fromEntries(checks[1].results.map(row=>[row.entity,row.count]));
  if(entities.some(entity=>(counts[entity]??0)!==manifest.counts[entity])||checks.slice(2,-1).some(result=>result.results.length))throw new ImportError('Backup counts, relationships, or attempt identifiers are inconsistent.');
  if(checks.at(-1).results[0].count)throw new ImportError('Full recovery requires an empty library and empty practice history. Existing records are preserved. Use CSV/v1 merge for an existing library.',409);
  const token=await digest(JSON.stringify([owner,job.id,job.base_version,job.chain]));
  await db.prepare("UPDATE backup_jobs SET status='ready',preview_token=?,updated_at=? WHERE owner=? AND id=? AND status IN ('uploading','ready')").bind(token,Date.now(),owner,id).run();
  return {...view(await jobFor(db,owner,id)),summary:manifest.counts,notice:'Recover into this empty library. Learning preferences will be replaced; all other existing records are preserved.'};
}
export async function confirmTransfer(db,owner,id,token){
  const job=await requireJob(db,owner,id);
  if(['restoring','completed'].includes(job.status)&&job.preview_token===token)return view(job);
  if(job.status!=='ready'||job.preview_token!==token)throw new ImportError('Preview and explicitly confirm this backup first.',409);
  try{await db.batch([
    guard(db,job,"EXISTS(SELECT 1 FROM backup_jobs WHERE owner=? AND id=? AND status='ready' AND preview_token=?) AND COALESCE((SELECT version FROM library_versions WHERE owner=?),0)=? AND NOT EXISTS(SELECT 1 FROM decks WHERE owner=?) AND NOT EXISTS(SELECT 1 FROM practice_sessions WHERE owner=?)",[owner,id,token,owner,job.base_version,owner,owner]),
    db.prepare("UPDATE backup_jobs SET status='restoring',updated_at=? WHERE owner=? AND id=?").bind(Date.now(),owner,id),unlock(db,job),
  ]);}catch{const current=await requireJob(db,owner,id);if(['restoring','completed'].includes(current.status)&&current.preview_token===token)return view(current);throw new ImportError('Your data or transfer changed. Recovery was not started.',409);}
  return view(await jobFor(db,owner,id));
}

const tables={decks:'decks',cards:'cards',reviews:'review_log',sessions:'practice_sessions',attempts:'practice_attempts'};
async function remapRows(db,job,entity,rows){
  const references=new Set();
  for(const row of rows){const data=JSON.parse(row.data);for(const field of ['card_id','deck_id','session_id'])if(data[field])references.add(data[field]);if(entity==='sessions')for(const id of data.deck_scope)references.add(id);}
  const {results:mapped}=await db.prepare('SELECT entity,source_id,target_id FROM backup_rows WHERE job_id=? AND source_id IN (SELECT value FROM json_each(?))').bind(job.id,JSON.stringify([...references])).all();
  const ids=new Map(mapped.map(row=>[row.entity+':'+row.source_id,row.target_id]));
  return rows.map(row=>{
    const data={...JSON.parse(row.data),id:row.target_id};
    if(entity==='decks')data.owner=job.owner;
    if(entity==='cards'||entity==='reviews')data.deck_id=ids.get('decks:'+data.deck_id);
    if(entity==='reviews')data.card_id=ids.get('cards:'+data.card_id);
    if(entity==='sessions'){
      data.owner=job.owner;data.deck_scope=data.deck_scope.map(id=>ids.get('decks:'+id)).filter(Boolean);
      data.start_payload=JSON.stringify({id:data.id,mode:data.mode,deck_ids:[...data.deck_scope].sort(),planned_count:data.planned_count,options:data.options});
      data.deck_scope=JSON.stringify(data.deck_scope);data.options=JSON.stringify(data.options);
    }
    if(entity==='attempts'){
      data.owner=job.owner;data.session_id=ids.get('sessions:'+data.session_id);
      data.card_id=data.card_id===null?null:ids.get('cards:'+data.card_id);data.deck_id=data.deck_id===null?null:ids.get('decks:'+data.deck_id);
      data.payload=JSON.stringify(Object.fromEntries(['operation_id','card_id','question_no','outcome','assessment','category','duration_ms','revealed','hint_used','overridden','automatic_outcome'].map(key=>[key,['revealed','hint_used','overridden'].includes(key)?Boolean(data[key]):data[key]])));
    }
    return data;
  });
}
export async function recoverStep(db,owner,id,cursor){
  const job=await requireJob(db,owner,id);
  if(job.status==='completed'||job.status==='cancelled')return view(job);
  if(!['restoring','cancelling'].includes(job.status))throw new ImportError('Confirm recovery before continuing.',409);
  if(!Number.isInteger(cursor)||cursor<0)throw new ImportError('Invalid recovery cursor.');
  if(cursor<job.cursor)return view(job);
  if(cursor!==job.cursor)throw new ImportError('Recovery cursor changed. Refresh its status.',409);
  const cancelling=job.status==='cancelling';
  const order=cancelling?['attempts','sessions','reviews','cards','decks']:['decks','cards','reviews','sessions','attempts'];
  const parts=await db.prepare(`SELECT entity,COUNT(*) AS count FROM backup_rows WHERE job_id=? AND applied=? AND entity<>'preferences' GROUP BY entity`).bind(id,cancelling?1:0).all();
  const entity=order.find(key=>parts.results.some(row=>row.entity===key&&row.count));
  const statements=[guard(db,job,"EXISTS(SELECT 1 FROM backup_jobs WHERE id=? AND owner=? AND cursor=? AND status=?) AND COALESCE((SELECT version FROM library_versions WHERE owner=?),0)=?",[id,owner,cursor,job.status,owner,job.base_version])];
  if(entity){
    const {results}=await db.prepare('SELECT * FROM backup_rows WHERE job_id=? AND entity=? AND applied=? ORDER BY source_id LIMIT 100').bind(id,entity,cancelling?1:0).all();
    const rows=[];let bytes=0;
    for(const row of results){bytes+=byteLength(row.data);if(bytes>192*1024&&rows.length)break;rows.push(row);}
    if(cancelling){statements.push(db.prepare(`DELETE FROM ${tables[entity]} WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map(row=>row.target_id))));}
    else{
      const records=await remapRows(db,job,entity,rows),fields=Object.keys(records[0]);
      statements.push(db.prepare(`INSERT INTO ${tables[entity]}(${fields.join(',')}) SELECT ${fields.map(field=>"json_extract(value,'$."+field+"')").join(',')} FROM json_each(?)`).bind(JSON.stringify(records)));
    }
    statements.push(db.prepare('UPDATE backup_rows SET applied=? WHERE job_id=? AND entity=? AND source_id IN (SELECT value FROM json_each(?))').bind(cancelling?0:1,id,entity,JSON.stringify(rows.map(row=>row.source_id))));
  }else{
    if(!cancelling){
      const preferences=await first(db.prepare("SELECT data FROM backup_rows WHERE job_id=? AND entity='preferences'").bind(id));
      if(preferences){const prefs=JSON.parse(preferences.data),fields=Object.keys(prefs);statements.push(db.prepare(`INSERT INTO learning_preferences(owner,${fields.join(',')}) VALUES (?,${fields.map(()=>'?').join(',')}) ON CONFLICT(owner) DO UPDATE SET ${fields.map(field=>field+'=excluded.'+field).join(',')}`).bind(owner,...fields.map(key=>prefs[key])));}
    }
    statements.push(db.prepare('UPDATE backup_jobs SET status=? WHERE id=?').bind(cancelling?'cancelled':'completed',id));
    statements.push(db.prepare('DELETE FROM backup_rows WHERE job_id=?').bind(id),db.prepare('DELETE FROM backup_parts WHERE job_id=?').bind(id));
  }
  statements.push(db.prepare('UPDATE backup_jobs SET cursor=cursor+1,base_version=COALESCE((SELECT version FROM library_versions WHERE owner=?),0),updated_at=? WHERE id=?').bind(owner,Date.now(),id),unlock(db,job));
  try{await db.batch(statements);}catch{const current=await requireJob(db,owner,id);if(current.cursor>cursor)return view(current);throw new ImportError('Recovery step was rolled back. Retry from its saved position; no partial step was committed.',409);}
  return view(await jobFor(db,owner,id));
}
export async function cancelTransfer(db,owner,id){
  const job=await requireJob(db,owner,id);
  if(['completed','cancelled'].includes(job.status))return view(job);
  // The CASE handles a confirmation racing with cancellation in another tab.
  await db.batch([
    db.prepare("UPDATE backup_jobs SET status=CASE WHEN status IN ('restoring','cancelling') THEN 'cancelling' ELSE 'cancelled' END,updated_at=? WHERE owner=? AND id=? AND status NOT IN ('completed','cancelled')").bind(Date.now(),owner,id),
    db.prepare("DELETE FROM backup_rows WHERE job_id=? AND EXISTS(SELECT 1 FROM backup_jobs WHERE id=? AND status='cancelled')").bind(id,id),
    db.prepare("DELETE FROM backup_parts WHERE job_id=? AND EXISTS(SELECT 1 FROM backup_jobs WHERE id=? AND status='cancelled')").bind(id,id),
  ]);
  return view(await jobFor(db,owner,id));
}
