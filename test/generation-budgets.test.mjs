// Verifies migration safety, retention and request/save budgets with disposable data and no provider calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from '../test-support/database.mjs';
import {beginRun,dispatchCall,finishRun,usageSummary} from '../src/backend/db/generation.mjs';
import {requestStructured} from '../src/backend/lib/openai.mjs';
import {GENERATION_LIMITS as limits} from '../src/backend/config.mjs';
const input=()=>({operation_id:crypto.randomUUID(),mode:'topic',quality:'standard',count:1});
const context={ip:'synthetic',ipKey:'synthetic-hash',hash:'request-hash',model:'fixture-model',verificationModel:null,budget:2};

test('migration 0008 adds operational tables without changing existing learning data or schemas',t=>{
  const {sqlite,seed}=fixture(t,{version:8});seed();
  sqlite.exec("UPDATE cards SET due_at=12345,interval_days=3,reps=2 WHERE id='card'; INSERT INTO review_log(id,card_id,deck_id,rating,reviewed_at,interval_before,interval_after,ease_after) VALUES('review','card','deck','good',1000,1,3,2.5)");
  const tables=sqlite.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all();
  const before=tables.map(({name})=>sqlite.prepare('SELECT * FROM "'+name+'"').all());
  sqlite.exec(readFileSync(new URL('../drizzle/0008_ai_generation.sql',import.meta.url),'utf8'));
  tables.forEach(({name,sql},index)=>{assert.deepEqual(sqlite.prepare('SELECT * FROM "'+name+'"').all(),before[index]);assert.equal(sqlite.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(name).sql,sql);});
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM generation_runs').get().n,0);
});

test('request cap and expired lease stop dispatch, while rolling quotas use each actual call time',async t=>{
  const {DB,sqlite}=fixture(t);const run=await beginRun(DB,'owner',input(),context);
  await dispatchCall(DB,run,'generate','fixture-model');await dispatchCall(DB,run,'top_up','fixture-model');
  await assert.rejects(dispatchCall(DB,run,'verify','fixture-model'),{code:'generation_budget'});await finishRun(DB,run,1,'completed');
  // An old run's recent top-up still consumes today's rolling-hour request budget.
  sqlite.prepare('UPDATE generation_runs SET started_at=? WHERE id=?').run(Date.now()-3700000,run.id);
  for(let n=0;n<17;n++)sqlite.prepare("INSERT INTO generation_calls(id,run_id,owner,ip_key,started_at,phase,model,status) VALUES (?,?,'owner',?,?, 'top_up','fixture-model','completed')").run(crypto.randomUUID(),run.id,context.ipKey,Date.now());
  await assert.rejects(beginRun(DB,'owner',input(),context),{code:'rate_limit'});
  const other=await beginRun(DB,'other',input(),{...context,ipKey:'different',budget:1});
  sqlite.prepare('UPDATE generation_runs SET deadline=? WHERE id=?').run(Date.now()-1,other.id);
  await assert.rejects(dispatchCall(DB,other,'generate','fixture-model'),{code:'generation_budget'});
});

test('retention prunes expired metadata and calls, retains recent receipts, and does not erase vocabulary',async t=>{
  const {DB,sqlite,seed}=fixture(t);seed();const run=await beginRun(DB,'owner',input(),context);
  await dispatchCall(DB,run,'generate','fixture-model');await finishRun(DB,run,1,'completed');
  const old=Date.now()-31*86400000;
  sqlite.prepare('UPDATE generation_runs SET started_at=? WHERE id=?').run(old,run.id);
  sqlite.prepare("INSERT INTO ai_save_receipts VALUES ('owner','old','hash','[]',?)").run(old);
  sqlite.prepare("INSERT INTO ai_save_receipts VALUES ('owner','recent','hash','[]',?)").run(Date.now());
  await beginRun(DB,'owner',input(),context);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM generation_calls').get().n,0);
  assert.deepEqual(sqlite.prepare('SELECT operation_id FROM ai_save_receipts').all().map(row=>row.operation_id),['recent']);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cards').get().n,2);
  assert.equal((await usageSummary(DB,'owner')).operations,1);
});

test('save receipt quota rejects new operations but permits exact acknowledged retries',async t=>{
  const {send,sqlite,seed}=fixture(t);seed();
  const draft={front:'die Rechnung',back:'the bill',example:'',example_translation:'',note:''};
  const preview=await send('decks/deck/cards/preview',{cards:[draft],source_lang:'de',target_lang:'en'});
  const body={cards:[draft],deck_stamp:preview.data.deck_stamp,operation_id:crypto.randomUUID()};
  assert.equal((await send('decks/deck/cards/bulk',body)).status,201);
  for(let i=1;i<limits.savesPerHour;i++)sqlite.prepare("INSERT INTO ai_save_receipts VALUES ('owner',?,'hash','[]',?)").run(crypto.randomUUID(),Date.now());
  assert.equal((await send('decks/deck/cards/bulk',{...body,operation_id:crypto.randomUUID()})).status,429);
  const replay=await send('decks/deck/cards/bulk',body);assert.equal(replay.status,201);assert.equal(replay.data.replayed,true);assert.equal(replay.data.saved_count,0);
});

test('upstream input, output and operation time limits never cause an automatic retry',async t=>{
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('x'.repeat(limits.responseBytes+1));});
  const env={OPENAI_API_KEY:'synthetic',OPENAI_MODEL:'fixture'},payload={system:'rules',data:'{}',format:{}};
  assert.equal((await requestStructured(env,{...payload,deadline:Date.now()-1})).error,'openai_timeout');
  assert.equal((await requestStructured(env,{...payload,data:'x'.repeat(limits.inputBytes+1)})).error,'generation_input_budget');assert.equal(calls,0);
  assert.equal((await requestStructured(env,payload)).error,'openai_oversized');assert.equal(calls,1);
});
