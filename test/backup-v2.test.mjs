// Exercises bounded recovery using synthetic libraries larger than every legacy history limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../test-support/database.mjs';
import {digest} from '../src/backend/lib/backup-plan.mjs';
import {exportManifest,exportPage} from '../src/backend/db/backup-export.mjs';
import {exportData} from '../src/backend/routes/backup.mjs';
import {backupLines} from '../src/frontend/scripts/dialogs/backup-transfer.js';
const ok=result=>{assert.ok(result.status>=200&&result.status<300,JSON.stringify(result));return result.data;};
function seedLarge(sqlite,{cards=2000,reviews=10000,attempts=20000}={}){
  sqlite.exec("BEGIN; INSERT INTO decks(id,owner,name,source_lang,target_lang) VALUES ('german','owner','German','de','en'),('private','other','Private','de','en'); INSERT INTO learning_preferences(owner,time_zone) VALUES ('owner','Europe/Berlin');");
  const card=sqlite.prepare('INSERT INTO cards(id,deck_id,front,back,example,example_translation,note,created_at,due_at,interval_days,ease,reps,lapses,last_reviewed_at) VALUES (?,\'german\',?,?,?,? ,?,1,10000000000,3,2.5,2,1,10000)');
  for(let i=0;i<cards;i++)card.run('c'+i,'die Rechnung '+i,'bill '+i,'Eine Rechnung '+i+'.','A bill '+i+'.','synthetic');
  const review=sqlite.prepare("INSERT INTO review_log VALUES (?,?,'german','good',?,1,3,2.5)");for(let i=0;i<reviews;i++)review.run('r'+i,'c'+i%cards,100+i);
  const session=sqlite.prepare("INSERT INTO practice_sessions VALUES (?, 'owner','flashcards','[\"german\"]','{\"listening\":\"vocabulary\",\"ignorePunctuation\":false}','{}',0,100000,100000,'completed',100)");
  for(let i=0;i<Math.ceil(attempts/100);i++)session.run('s'+i);
  const attempt=sqlite.prepare("INSERT INTO practice_attempts VALUES (?,?,?,'owner',?,'german','flashcards',?,?,'self_missed','self','self_reported',100,1,0,0,NULL,NULL,'{}')");
  for(let i=0;i<attempts;i++)attempt.run('a'+i,crypto.randomUUID(),'s'+Math.floor(i/100),'c'+i%cards,100+i,i%100+1);
  sqlite.exec('COMMIT');
}
async function snapshot(db,owner='owner'){
  const {manifest,revision}=await exportManifest(db,owner),parts=[];let chain=await digest(JSON.stringify(manifest)),sequence=0;
  for(const [entity,count] of Object.entries(manifest.counts)){
    if(!count)continue;let cursor='';
    do{const page=await exportPage(db,owner,entity,revision,cursor);if(page.rows.length){const hash=await digest(chain+'\n'+JSON.stringify({entity,rows:page.rows}));parts.push({sequence,previous_hash:chain,entity,rows:page.rows,hash});chain=hash;sequence++;}cursor=page.next_cursor;}while(cursor);
  }
  return {manifest,parts,hash:chain};
}
async function stage(send,data,owner='restored'){
  let job=ok(await send('data/v2/begin',{manifest:data.manifest},owner));
  for(const part of data.parts)job=ok(await send('data/v2/part',{job_id:job.id,...part},owner));
  const preview=ok(await send('data/v2/preview',{job_id:job.id,final_hash:data.hash},owner));
  return ok(await send('data/v2/confirm',{job_id:job.id,token:preview.preview_token,confirmed:true},owner));
}
async function recover(send,job,owner='restored'){
  let steps=0;while(['restoring','cancelling'].includes(job.status)){job=ok(await send('data/v2/step',{job_id:job.id,cursor:job.cursor},owner));assert.ok(++steps<1000);}return job;
}

test('v2 round trip: 2000 cards, 10000 reviews, 20000 attempts, preferences, interruption and concurrent retries',async t=>{
  const {sqlite,DB,send}=fixture(t);seedLarge(sqlite);
  const data=await snapshot(DB);assert.deepEqual(data.manifest.counts,{decks:1,cards:2000,reviews:10000,sessions:200,attempts:20000,preferences:1});
  assert.ok(JSON.stringify(data).length>512*1024);assert.ok(data.parts.every(part=>part.rows.length<=100&&Buffer.byteLength(JSON.stringify(part))<256*1024));
  let job=ok(await send('data/v2/begin',{manifest:data.manifest},'restored'));
  const first={job_id:job.id,...data.parts[0]},retries=await Promise.all([send('data/v2/part',first,'restored'),send('data/v2/part',first,'restored')]);assert.ok(retries.every(r=>r.status===200));
  for(const part of data.parts.slice(1))job=ok(await send('data/v2/part',{job_id:job.id,...part},'restored'));
  assert.equal((await send('data/v2/status?job_id='+job.id,undefined,'other')).data.job,null);
  const preview=ok(await send('data/v2/preview',{job_id:job.id,final_hash:data.hash},'restored'));
  assert.equal((await send('data/v2/confirm',{job_id:job.id,token:preview.preview_token},'restored')).status,400);
  job=ok(await send('data/v2/confirm',{job_id:job.id,token:preview.preview_token,confirmed:true},'restored'));
  assert.equal((await send('decks',undefined,'restored')).data.code,'restore_in_progress');
  assert.throws(()=>sqlite.exec("INSERT INTO decks(id,owner,name) VALUES ('blocked','restored','Blocked')"),/recovery is in progress/);
  const parallel=await Promise.all([send('data/v2/step',{job_id:job.id,cursor:0},'restored'),send('data/v2/step',{job_id:job.id,cursor:0},'restored')]);assert.ok(parallel.every(r=>r.status===200));
  job=ok(await send('data/v2/status?job_id='+job.id,undefined,'restored')).job;
  const afterRestart=await recover(send,job);assert.equal(afterRestart.status,'completed');
  assert.equal((await send('data/v2/step',{job_id:job.id,cursor:0},'restored')).status,200);
  const restored=await snapshot(DB,'restored');assert.deepEqual(restored.manifest.counts,data.manifest.counts);
  const originals=data.parts.filter(p=>p.entity==='cards').flatMap(p=>p.rows).map(({id,deck_id,...row})=>row).sort((a,b)=>a.front.localeCompare(b.front));
  const copies=restored.parts.filter(p=>p.entity==='cards').flatMap(p=>p.rows).map(({id,deck_id,...row})=>row).sort((a,b)=>a.front.localeCompare(b.front));assert.deepEqual(copies,originals);
  const originalAttempts=data.parts.filter(p=>p.entity==='attempts').flatMap(p=>p.rows).map(({id,session_id,card_id,deck_id,...row})=>row).sort((a,b)=>a.operation_id.localeCompare(b.operation_id));
  const restoredAttempts=restored.parts.filter(p=>p.entity==='attempts').flatMap(p=>p.rows).map(({id,session_id,card_id,deck_id,...row})=>row).sort((a,b)=>a.operation_id.localeCompare(b.operation_id));assert.deepEqual(restoredAttempts,originalAttempts);
  assert.equal(restored.parts.find(p=>p.entity==='preferences').rows[0].time_zone,'Europe/Berlin');
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
  const duplicate=ok(await send('data/v2/begin',{manifest:data.manifest},'restored'));await send('data/v2/part',{job_id:duplicate.id,...data.parts[0]},'restored');
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner='restored'").get().n,2000);
  console.log('Verified v2 payload:',Buffer.byteLength(JSON.stringify(data)),'bytes;',data.parts.length,'pages; 2000 cards / 10000 reviews / 20000 attempts.');
});
test('invalid references, mutated pages, versions, duplicate IDs and stale snapshots are rejected without changing existing data',async t=>{
  const {sqlite,DB,send,seed}=fixture(t);seed();const data=await snapshot(DB);
  assert.equal((await send('data/v2/begin',{manifest:{...data.manifest,version:99}},'restored')).status,400);
  assert.equal((await send('data/v2/begin',{manifest:{...data.manifest,owner:'forged'}},'restored')).status,400);
  let job=ok(await send('data/v2/begin',{manifest:data.manifest},'restored'));
  assert.equal((await send('data/v2/part',{job_id:job.id,...data.parts[0],hash:'wrong'},'restored')).status,400);
  assert.equal((await send('data/v2/part',{job_id:job.id,...data.parts[0]},'other')).status,404);
  for(const part of data.parts)job=ok(await send('data/v2/part',{job_id:job.id,...part},'restored'));
  const preview=ok(await send('data/v2/preview',{job_id:job.id,final_hash:data.hash},'restored'));
  sqlite.exec("INSERT INTO decks(id,owner,name) VALUES ('existing','restored','Do not change')");
  assert.equal((await send('data/v2/confirm',{job_id:job.id,token:preview.preview_token,confirmed:true},'restored')).status,409);
  assert.equal(sqlite.prepare("SELECT name FROM decks WHERE id='existing'").get().name,'Do not change');
  const {revision}=await exportManifest(DB,'owner');sqlite.exec("UPDATE cards SET note='changed' WHERE id='card'");await assert.rejects(exportPage(DB,'owner','cards',revision),/changed/);
  await send('data/v2/cancel',{job_id:job.id,confirmed:true},'restored');
  const bad=structuredClone(data);bad.parts.find(p=>p.entity==='cards').rows[0].deck_id='absent';let chain=await digest(JSON.stringify(bad.manifest));
  for(const part of bad.parts){part.previous_hash=chain;part.hash=await digest(chain+'\n'+JSON.stringify({entity:part.entity,rows:part.rows}));chain=part.hash;}
  job=ok(await send('data/v2/begin',{manifest:bad.manifest},'empty'));
  for(const part of bad.parts)job=ok(await send('data/v2/part',{job_id:job.id,...part},'empty'));
  assert.equal((await send('data/v2/preview',{job_id:job.id,final_hash:chain},'empty')).status,400);
});
test('cancelled interrupted recovery removes only imported IDs and unlocks the account',async t=>{
  const {sqlite,DB,send,seed}=fixture(t);seed();const before=sqlite.prepare('SELECT * FROM cards ORDER BY id').all(),data=await snapshot(DB);
  let job=await stage(send,data);job=ok(await send('data/v2/step',{job_id:job.id,cursor:job.cursor},'restored'));job=ok(await send('data/v2/step',{job_id:job.id,cursor:job.cursor},'restored'));
  assert.ok(sqlite.prepare("SELECT COUNT(*) AS n FROM decks WHERE owner='restored'").get().n>0);
  job=ok(await send('data/v2/cancel',{job_id:job.id,confirmed:true},'restored'));job=await recover(send,job);assert.equal(job.status,'cancelled');
  assert.deepEqual(sqlite.prepare('SELECT * FROM cards ORDER BY id').all(),before);assert.equal((await send('decks',undefined,'restored')).status,200);
});
test('CSV exports above legacy review limits never query review or practice history and support one deck',async t=>{
  const {DB,sqlite}=fixture(t);seedLarge(sqlite);
  const isolated={...DB,prepare(sql){assert.doesNotMatch(sql,/review_log|practice_/);return DB.prepare(sql);}};
  const response=await exportData(isolated,'owner',new URLSearchParams({format:'csv',deck:'german'}));assert.equal(response.status,200);const text=await response.text();assert.equal(text.split('\r\n').length,2002);assert.doesNotMatch(text,/Private/);
});
test('JSON Lines parser bounds bytes and rejects incomplete or malformed records without reading the whole file',async()=>{
  const rows=[];for await(const row of backupLines(new Blob(['{"test":1}\n{"end":true}\n'])))rows.push(row);assert.equal(rows.length,2);
  await assert.rejects(async()=>{for await(const _ of backupLines(new Blob(['x'.repeat(256*1024+1)]))){}},/256 KiB/);
  await assert.rejects(async()=>{for await(const _ of backupLines({size:129*1024*1024})){}},/128 MiB/);
});

test('oversized and repeated records reject atomically; failed recovery steps are retryable',async t=>{
  const {DB,sqlite,send,seed}=fixture(t);seed();const data=await snapshot(DB);
  let job=ok(await send('data/v2/begin',{manifest:data.manifest},'restored'));
  const first=data.parts[0],duplicated={...first,rows:[...first.rows,first.rows[0]]};duplicated.hash=await digest(duplicated.previous_hash+'\n'+JSON.stringify({entity:duplicated.entity,rows:duplicated.rows}));
  assert.equal((await send('data/v2/part',{job_id:job.id,...duplicated},'restored')).status,400);
  assert.equal((await send('data/v2/part',{job_id:job.id,...first,rows:Array(101).fill(first.rows[0])},'restored')).status,400);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM backup_rows WHERE job_id=?').get(job.id).n,0);
  await send('data/v2/cancel',{job_id:job.id,confirmed:true},'restored');job=await stage(send,data);
  assert.equal((await send('data/v2/manifest',undefined,'restored')).status,409);
  job=ok(await send('data/v2/step',{job_id:job.id,cursor:job.cursor},'restored'));
  sqlite.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON cards WHEN NEW.deck_id IN (SELECT id FROM decks WHERE owner='restored') BEGIN SELECT RAISE(ABORT,'Synthetic failure'); END;");
  const failure=await send('data/v2/step',{job_id:job.id,cursor:job.cursor},'restored');assert.equal(failure.status,409);assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner='restored'").get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM import_guard').get().n,0);sqlite.exec('DROP TRIGGER synthetic_failure');
  assert.equal((await recover(send,job)).status,'completed');
});
