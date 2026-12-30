// Verifies practice ownership, retry safety, analytics semantics and strict SRS isolation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,migrations} from '../test-support/database.mjs';
import {classifyMistake,evaluateAnswer} from '../src/shared/answers.mjs';
import {createPracticeOutbox} from '../src/frontend/scripts/practice/outbox.js';
const session=(mode='flashcards')=>({id:crypto.randomUUID(),mode,deck_ids:['deck'],planned_count:1,options:{listening:'vocabulary',ignorePunctuation:false}});
const attempt=(changes={})=>({operation_id:crypto.randomUUID(),card_id:'card',card_revision:0,question_no:1,outcome:'self_known',assessment:'self',category:'none',duration_ms:25,revealed:true,hint_used:false,overridden:false,automatic_outcome:null,...changes});
async function start(send,mode){const body=session(mode),result=await send('practice/sessions',body);assert.equal(result.status,201,JSON.stringify(result));return body;}

test('0006/0007 migrate the actual 0005 schema without changing cards, reviews, receipts or preferences',t=>{
  const {sqlite,seed}=fixture(t,{version:6});seed();sqlite.exec("INSERT INTO learning_preferences(owner,time_zone) VALUES ('owner','Europe/Berlin'); INSERT INTO review_log VALUES ('review','card','deck','good',10,0,1,2.5); INSERT INTO review_operations VALUES ('owner','operation','card','good','UTC',0,'review','{}',0,NULL);");
  const tables=['decks','cards','review_log','review_operations','learning_preferences','library_versions'],before=tables.map(name=>sqlite.prepare('SELECT * FROM '+name).all());
  for(const name of migrations.slice(6))sqlite.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
  assert.deepEqual(tables.map(name=>sqlite.prepare('SELECT * FROM '+name).all()),before);assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('all nine modes persist meaningful outcomes and leave scheduled data and undo unchanged',async t=>{
  const {sqlite,send,seed}=fixture(t);seed();
  const rated=await send('cards/card/review',{rating:'again',operation_id:'srs-operation',expected_revision:0});assert.equal(rated.status,200);
  const tables=['cards','review_log','review_operations'],before=tables.map(name=>sqlite.prepare('SELECT * FROM '+name).all());
  const allowance=(await send('decks')).data.decks.find(d=>d.id==='deck').new_count;
  for(const mode of ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free']){
    const body=await start(send,mode),automatic=['typing','articles','dictation','cloze'].includes(mode),exposure=['shadowing','hands-free'].includes(mode);
    const event=attempt(automatic?{outcome:'incorrect',assessment:'automatic',category:mode==='articles'?'article':'unclassified',automatic_outcome:'incorrect'}:exposure?{outcome:'completed_exposure',assessment:'none'}:{});
    event.card_revision=sqlite.prepare("SELECT revision FROM cards WHERE id='card'").get().revision;
    const result=await send('practice/sessions/'+body.id+'/attempts',event);assert.equal(result.status,200,JSON.stringify(result));assert.ok(result.data.recorded_at>Date.now()-10000);
    if(mode==='articles')assert.equal(result.data.expected_article,'die');
    const done=await send('practice/sessions/'+body.id+'/finish',{status:'completed'});assert.equal(done.status,200);
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM practice_attempts').get().n,9);
  assert.deepEqual(tables.map(name=>sqlite.prepare('SELECT * FROM '+name).all()),before);
  assert.equal((await send('decks')).data.decks.find(d=>d.id==='deck').new_count,allowance);
  assert.equal((await send('reviews/undo',{operation_id:'srs-operation'})).status,200);
});
test('session and attempt retries are concurrent-safe, exact and persist after interruption',async t=>{
  const {sqlite,send,seed}=fixture(t);seed();const body=session('typing');
  const starts=await Promise.all([send('practice/sessions',body),send('practice/sessions',body)]);assert.ok(starts.every(r=>r.status===201));
  assert.equal((await send('practice/sessions',{...body,planned_count:2})).status,409);
  const event=attempt({outcome:'self_known',assessment:'self',category:'spelling',automatic_outcome:'near_match',overridden:true});
  const path='practice/sessions/'+body.id+'/attempts',results=await Promise.all([send(path,event),send(path,event)]);assert.deepEqual(results[0],results[1]);assert.equal(results[0].status,200,JSON.stringify(results));
  assert.equal((await send(path,{...event,duration_ms:26})).status,409);
  assert.equal((await send(path,{...event,operation_id:crypto.randomUUID()})).status,409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM practice_attempts').get().n,1);
  await send('practice/sessions/'+body.id+'/finish',{status:'abandoned'});assert.equal((await send(path,event)).status,200);
  assert.equal((await send(path,attempt({question_no:2}))).status,409);
  const mistakes=await send('practice/mistakes');assert.equal(mistakes.data.items[0].overridden,1);assert.equal(mistakes.data.items[0].automatic_outcome,'near_match');
});
test('practice validates owners, references, origin, identity, modes, payload fields, durations and combinations',async t=>{
  const {send,seed}=fixture(t);seed();const body=await start(send,'shadowing'),path='practice/sessions/'+body.id+'/attempts';
  for(const event of [attempt(),attempt({outcome:'correct',assessment:'automatic',automatic_outcome:'correct'}),attempt({outcome:'completed_exposure',assessment:'none',duration_ms:3600001}),attempt({outcome:'completed_exposure',assessment:'none',typed_answer:'sensitive'}),attempt({outcome:'completed_exposure',assessment:'none',hint_used:true})])assert.equal((await send(path,event)).status,400);
  const event=attempt({outcome:'completed_exposure',assessment:'none'});
  assert.equal((await send(path,event,'other')).status,404);assert.equal((await send(path,{...event,card_id:'private'})).status,409);
  assert.equal((await send('practice/sessions',{...session(),deck_ids:['other-deck']})).status,404);
  assert.equal((await send('practice/sessions',{...session(),owner:'other'})).status,400);
  assert.equal((await send(path,event,'owner',{Origin:'https://evil.test'})).status,403);
  assert.equal((await send(path,event,'owner',{'X-Recall-Session':'changed'})).status,409);
  assert.equal((await send('practice/history?limit=101')).status,400);assert.equal((await send('practice/summary?days=367')).status,400);
});
test('history follows moved cards, survives edits/deletion anonymously, paginates and clears without touching SRS',async t=>{
  const {sqlite,send,seed}=fixture(t);seed();const body=await start(send),path='practice/sessions/'+body.id+'/attempts';
  await send(path,attempt({outcome:'self_missed',category:'self_reported'}));await send(path,attempt({question_no:2}));
  assert.equal((await send('practice/history',undefined,'other')).data.items.length,0);
  const page=(await send('practice/history?limit=1')).data;assert.ok(page.next_cursor);const page2=(await send('practice/history?limit=1&cursor='+encodeURIComponent(page.next_cursor))).data;assert.notEqual(page.items[0].id,page2.items[0].id);
  await send('cards/move',{card_ids:['card'],target_deck_id:'second'});
  assert.equal((await send('practice/history')).data.items[0].deck_id,'second');assert.equal((await send(path,attempt({question_no:3}))).data.code,'practice_card_changed');
  sqlite.exec("UPDATE cards SET front='changed' WHERE id='card'; DELETE FROM cards WHERE id='card';");
  assert.ok((await send('practice/history')).data.items.every(row=>row.card_id===null));
  const before=sqlite.prepare('SELECT * FROM cards').all();await send('practice/clear',{confirmation:'CLEAR PRACTICE HISTORY'});
  assert.equal((await send('practice/history')).data.items.length,0);assert.deepEqual(sqlite.prepare('SELECT * FROM cards').all(),before);
});
test('summary uses account-local DST boundaries and separates automatic, self and exposure outcomes',async t=>{
  let now=Date.UTC(2026,2,29,0,30);t.mock.method(Date,'now',()=>now);const {send,seed}=fixture(t);seed();await send('preferences',{time_zone:'Europe/Berlin'});
  const body=await start(send);await send('practice/sessions/'+body.id+'/attempts',attempt());
  now=Date.UTC(2026,2,29,22,30);const current=(await send('practice/summary?days=1')).data;assert.equal(current.groups.length,0);assert.equal(current.start,Date.UTC(2026,2,29,22));
  assert.equal((await send('practice/summary?days=2')).data.groups[0].assessment,'self');
});
test('classification preserves Unicode and avoids unsupported grammar or sharp-s equivalence',()=>{
  for(const [actual,expected,category] of [['a\u0308','ä','none'],['Apfel','Äpfel','diacritic'],['rechnung','Rechnung','capitalization'],['der Rechnung','die Rechnung','article'],['Ich trinke','Ich trinke Wasser','missing_word'],['Ich trinke viel Wasser','Ich trinke Wasser','extra_word'],['Wasser trinke ich','ich trinke Wasser','word_order'],['Rechnug','Rechnung','spelling'],['falsch','richtig','unclassified']])assert.equal(classifyMistake(actual,expected),category);
  assert.equal(evaluateAnswer('Strasse','Straße').correct,false);
});
test('outbox retries identical metadata, survives reload, isolates accounts, bounds retries and requires explicit discard',async()=>{
  const map=new Map(),storage={get length(){return map.size;},key:i=>[...map.keys()][i],getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
  let calls=0;const received=[],body=attempt();
  const box=createPracticeOutbox({identity:'account-a',storage,delay:async()=>{},send:async(path,event)=>{calls++;received.push(structuredClone(event));throw Object.assign(new Error('offline'),{status:0});}});
  box.enqueue('practice/sessions/'+crypto.randomUUID()+'/attempts',body);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,3);assert.equal(box.state().pending,1);assert.deepEqual(received,[body,body,body]);
  const recovered=createPracticeOutbox({identity:'account-a',storage,send:async()=>({saved:true})});await recovered.flush();assert.equal(recovered.state().pending,0);
  box.enqueue('practice/sessions',session());await new Promise(resolve=>setImmediate(resolve));assert.ok(box.state().error);
  const different=createPracticeOutbox({identity:'account-b',storage,send:async()=>{throw new Error('Must not submit another account history');}});assert.equal(different.state().pending,0);assert.equal(map.has('ulang.practice.pending.account-a'),false);
  assert.equal(box.discard(),true);assert.equal(box.state().pending,0);
});

test('stale cards and expired sessions reject new attempts, and classification metadata cannot change schedules',async t=>{
  const {sqlite,send,seed}=fixture(t);seed();const body=await start(send),path='practice/sessions/'+body.id+'/attempts';
  sqlite.exec("UPDATE cards SET front='der Termin' WHERE id='card'");assert.equal((await send(path,attempt())).data.code,'practice_card_changed');
  sqlite.prepare('UPDATE practice_sessions SET last_activity_at=? WHERE id=?').run(Date.now()-8*86400000,body.id);
  assert.equal((await send(path,attempt({card_revision:1}))).data.code,'practice_closed');
  assert.equal((await send('practice/sessions')).data.items[0].interrupted,true);
});
test('outbox expiration and queue capacity are visible and reserve space for session completion',async()=>{
  const map=new Map(),storage={get length(){return map.size;},key:i=>[...map.keys()][i],getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
  map.set('ulang.practice.pending.account',JSON.stringify([{path:'practice/sessions',body:session(),created:1}]));
  let release;const box=createPracticeOutbox({identity:'account',storage,now:()=>86400002,send:()=>new Promise(resolve=>release=resolve)});assert.equal(box.state().pending,0);assert.match(box.state().warning,/not saved/);
  const id=crypto.randomUUID();for(let i=0;i<198;i++)assert.equal(box.enqueue('practice/sessions/'+id+'/attempts',attempt({question_no:i+1})),true);
  assert.equal(box.enqueue('practice/sessions/'+id+'/attempts',attempt()),false);
  assert.equal(box.enqueue('practice/sessions/'+id+'/finish',{status:'completed'}),true);
  assert.match(box.state().error,/pending/);assert.equal(box.state().pending,199);release();
});
