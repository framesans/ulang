// Exercises the Worker study endpoints against migrated SQLite data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { NEW_CARDS_PER_DAY } from '../src/backend/config.mjs';
import { createWorker } from '../src/backend/worker.mjs';

const origin = 'https://recall.test';
const end = Date.UTC(2026, 11, 11) - 1;
const start = Date.UTC(2026, 11, 10);
const day = '?time_zone=UTC';

function fixture(t,{version=8}={}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const migration of ['0000_library', '0001_flashcard_import', '0002_spaced_repetition', '0003_move_review_history', '0004_reliability', '0005_learning_preferences', '0006_practice_history', '0007_backup_transfers', '0008_ai_generation'].slice(0,version+1)) {
    sqlite.exec(readFileSync(new URL('../drizzle/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  sqlite.exec(`
    INSERT INTO decks (id, owner, name) VALUES
      ('deck', 'owner', 'Deck'), ('second', 'owner', 'Second'), ('private', 'other', 'Private')
  `);
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = sqlite.prepare(sql);
          return {
            all: () => ({ results: statement.all(...args) }),
            run: () => ({ meta: statement.run(...args) }),
          };
        },
      };
    },
    batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => statement.all());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const worker = createWorker(new Map(), { allowDevAuth: true });
  function addCard(id, deck = 'deck', { created = 1, due = null } = {}) {
    sqlite.prepare(`
      INSERT INTO cards (id, deck_id, front, back, created_at, due_at) VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, deck, id, 'answer', created, due);
  }
  function seedReview(id, card, deck, time) {
    sqlite.prepare(`
      INSERT INTO review_log VALUES (?, ?, ?, 'good', ?, 0, 1, 2.5)
    `).run(id, card, deck, time);
  }
  async function send(path, body, owner = 'owner', bindings = {}) {
    const response = await worker.fetch(new Request(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { DB, DEV_AUTH_USER: owner, ...bindings });
    return { status: response.status, data: await response.json() };
  }
  return { sqlite, addCard, seedReview, send };
}

test('study counts and queue use the same local-day allowance and due ordering', async t => {
  t.mock.method(Date,'now',()=>start+12*3600000);
  const { addCard, seedReview, send } = fixture(t);
  for (let i = 0; i <= NEW_CARDS_PER_DAY; i++) addCard('new-' + i, 'deck', { created: i });
  addCard('late', 'deck', { due: end });
  addCard('early', 'deck', { due: start - 1 });
  addCard('tomorrow', 'deck', { due: end + 1 });
  addCard('older-review', 'deck', { due: end + 2 });
  addCard('moved', 'second', { due: end + 3 });
  seedReview('review-1', 'late', 'deck', start);
  seedReview('review-2', 'late', 'deck', start + 1);
  seedReview('review-3', 'older-review', 'deck', start - 1);
  seedReview('review-4', 'older-review', 'deck', start + 1);
  seedReview('review-5', 'moved', 'deck', start + 1);
  seedReview('review-6', 'moved', 'second', start + 1);

  const { data: { decks } } = await send('decks' + day);
  assert.deepEqual(decks.map(({id,due_count,new_count,later_count})=>({id,due_count,new_count,later_count})),[
    {id:'deck',due_count:1,new_count:NEW_CARDS_PER_DAY-2,later_count:1},
    {id:'second',due_count:0,new_count:0,later_count:0},
  ]);
  const { data: session } = await send('decks/deck/study' + day);
  assert.equal(session.next_due_at, end);
  assert.deepEqual(session.cards.slice(0, 3).map(card => card.id), ['early', 'new-0','new-1']);
  assert.equal(session.cards.length, NEW_CARDS_PER_DAY-1);
  assert.equal(session.cards[2].previewIntervals.easy, '4d');
  assert.equal((await send('decks/private/study' + day)).status, 404);
  assert.equal((await send('decks?time_zone=invalid')).status, 400);
});

test('review uses server time, saves history atomically, and deletes history with the card', async t => {
  const { sqlite, addCard, send } = fixture(t);
  addCard('card');
  assert.equal((await send('cards/card/review', { rating: 'invalid' })).status, 400);
  assert.equal((await send('cards/card/review', { rating: 'good' }, 'other')).status, 404);
  const responses = await Promise.all([
    send('cards/card/review', { rating: 'again', operation_id:'op1',expected_revision:0, now: 0, interval_days: 999 }),
    send('cards/card/review', { rating: 'again', operation_id:'op2',expected_revision:0, now: 0, interval_days: 999 }),
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  const { data: card } = responses.find(response => response.status === 200);
  assert.equal(card.lapses, 1);
  assert.ok(card.last_reviewed_at > 0);
  assert.equal(card.due_at - card.last_reviewed_at, 600_000);
  const history = sqlite.prepare('SELECT * FROM review_log').all();
  assert.equal(history.length, 1);
  assert.equal(history[0].interval_before, 0);
  assert.equal(history[0].interval_after, 0);
  assert.equal(history[0].ease_after, card.ease);
  const deletion = await send('cards/delete', { id: card.id, deckId: card.deck_id, front: card.front, back: card.back });
  assert.equal(deletion.status, 200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM review_log').get().count, 0);
});

test('bulk move skips Unicode case duplicates and carries each moved card’s schedule and history', async t => {
  const { sqlite, addCard, seedReview, send } = fixture(t);
  addCard('ÄPFEL', 'second');
  addCard('äpfel');
  addCard('first');
  addCard('second-card');
  addCard('private-card', 'private');
  sqlite.exec(`
    UPDATE cards SET due_at = 100, interval_days = 4, ease = 2.65, reps = 1, lapses = 2,
      last_reviewed_at = 50 WHERE id = 'first'
  `);
  seedReview('r1', 'first', 'deck', 50);
  seedReview('r2', 'äpfel', 'deck', 50);
  const fields = 'due_at, interval_days, ease, reps, lapses, last_reviewed_at';
  const before = sqlite.prepare('SELECT ' + fields + " FROM cards WHERE id = 'first'").get();
  const invalid = await send('cards/move', { card_ids: ['first', 'private-card'], target_deck_id: 'second' });
  assert.equal(invalid.status, 404);
  assert.deepEqual(await send('cards/move', {
    card_ids: ['first', 'äpfel', 'second-card'], target_deck_id: 'second',
  }), { status: 200, data: { moved: 2, skipped: 1 } });
  assert.deepEqual(sqlite.prepare('SELECT ' + fields + " FROM cards WHERE id = 'first'").get(), before);
  assert.equal(sqlite.prepare("SELECT deck_id FROM cards WHERE id = 'first'").get().deck_id, 'second');
  assert.equal(sqlite.prepare("SELECT deck_id FROM cards WHERE id = 'äpfel'").get().deck_id, 'deck');
  assert.equal(sqlite.prepare("SELECT deck_id FROM review_log WHERE id = 'r1'").get().deck_id, 'second');
  assert.equal(sqlite.prepare("SELECT deck_id FROM review_log WHERE id = 'r2'").get().deck_id, 'deck');
  assert.equal((await send('cards/move', { card_ids: ['first'], target_deck_id: 'second' })).status, 400);
});

test('editing and moving one card succeeds together or leaves its text and deck unchanged', async t => {
  const { sqlite, addCard, seedReview, send } = fixture(t);
  addCard('first');
  addCard('taken', 'second');
  seedReview('r1', 'first', 'deck', 50);
  const data = { id: 'first', deckId: 'deck', target_deck_id: 'second', back: 'Edited answer' };

  const rejected = await send('cards', { ...data, front: 'TAKEN' });
  assert.equal(rejected.status, 409);
  const before = sqlite.prepare("SELECT deck_id, front, back FROM cards WHERE id = 'first'").get();
  assert.deepEqual({ ...before }, { deck_id: 'deck', front: 'first', back: 'answer' });

  const moved = await send('cards', { ...data, front: 'Available', note: 'New note' });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.deck_id, 'second');
  assert.equal(moved.data.front, 'Available');
  assert.equal(moved.data.note, 'New note');
  assert.equal(sqlite.prepare("SELECT deck_id FROM review_log WHERE id = 'r1'").get().deck_id, 'second');
});

test('write requests still require a matching Origin after authentication', async () => {
  const worker = createWorker(new Map(), { allowDevAuth: true });
  for (const [method, path] of [['POST', '/api/decks'], ['PATCH', '/api/decks/deck']]) {
    for (const requestOrigin of [null, 'https://other.example']) {
      const headers = requestOrigin ? { Origin: requestOrigin } : {};
      const response = await worker.fetch(new Request(origin + path, {
        method, headers, body: JSON.stringify({ name: 'Deck' }),
      }), { DEV_AUTH_USER: 'owner' });
      assert.equal(response.status, 403);
    }
  }
});

test('reviews are idempotent, learning delays are real, and undo is monotonic', async t => {
  let now=Date.UTC(2026,11,20,11);
  t.mock.method(Date,'now',()=>now);
  const {sqlite,addCard,send}=fixture(t);
  addCard('card');
  const body={rating:'again',operation_id:'first',expected_revision:0,time_zone:'Europe/Berlin'};
  const first=await send('cards/card/review',body);
  assert.equal(first.status,200);
  assert.equal(first.data.due_at,now+600000);
  assert.deepEqual(await send('cards/card/review',body),first);
  assert.equal((await send('cards/card/review',{...body,rating:'good'})).status,409);
  assert.equal((await send('decks/deck/study?time_zone=Europe/Berlin')).data.cards.length,0);
  assert.equal((await send('cards/card/review',{...body,operation_id:'early',expected_revision:1})).status,409);
  now+=600000;
  assert.equal((await send('decks/deck/study?time_zone=Europe/Berlin')).data.cards.length,1);
  const second=await send('cards/card/review',{...body,rating:'good',operation_id:'second',expected_revision:1});
  assert.equal(second.status,200);
  assert.equal((await send('reviews/undo',{operation_id:'first'})).status,409);
  assert.equal((await send('reviews/undo',{operation_id:'second'},'other')).status,404);
  const undo=await send('reviews/undo',{operation_id:'second'});
  assert.equal(undo.status,200);
  for (const field of ['due_at','interval_days','ease','reps','lapses','last_reviewed_at']) assert.equal(undo.data[field],first.data[field]);
  assert.equal(undo.data.revision,3);
  assert.equal((await send('reviews/undo',{operation_id:'second'})).status,409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_log').get().n,1);
});

for (const rating of ['again','hard','good','easy']) {
  test('undo restores new card allowance after '+rating,async t=>{
    const {sqlite,addCard,send}=fixture(t);
    for(let i=0;i<21;i++) addCard('card-'+i);
    const reviewed=await send('cards/card-0/review',{rating,operation_id:'op',expected_revision:0,time_zone:'UTC'});
    assert.equal(reviewed.status,200);
    assert.equal((await send('decks')).data.decks[0].new_count,NEW_CARDS_PER_DAY-1);
    const undone=await send('reviews/undo',{operation_id:'op'});
    assert.equal(undone.data.due_at,null);
    assert.equal(undone.data.revision,2);
    assert.equal((await send('decks')).data.decks[0].new_count,NEW_CARDS_PER_DAY);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_log').get().n,0);
  });
}

test('editing a reviewed card invalidates undo and stale review revisions',async t=>{
  const {addCard,send}=fixture(t);addCard('card');
  const reviewed=await send('cards/card/review',{rating:'good',operation_id:'op',expected_revision:0});
  assert.equal(reviewed.status,200);
  assert.equal((await send('cards',{id:'card',deckId:'deck',front:'Edited',back:'Answer'})).status,200);
  assert.equal((await send('reviews/undo',{operation_id:'op'})).status,409);
  assert.equal((await send('cards/card/review',{rating:'good',operation_id:'op2',expected_revision:1})).status,409);
});

test('Berlin calendar handles spring and autumn clock changes', async ()=>{
  const {studyCalendar}=await import('../src/backend/lib/calendar.mjs');
  for(const [month,date,hours] of [[2,29,23],[9,25,25]]) {
    const day=studyCalendar('Europe/Berlin',Date.UTC(2026,month,date,12));
    assert.equal(day.end-day.start+1,hours*3600000);
    assert.equal(day.midnight(1),day.end+1);
  }
});

test('portable backup of 7 decks, 96 cards and 12 reviews restores exactly once',async t=>{
  const {sqlite,addCard,seedReview,send}=fixture(t);
  for(let i=0;i<5;i++) sqlite.prepare('INSERT INTO decks(id,owner,name,source_lang,target_lang) VALUES(?,?,?,?,?)').run('extra-'+i,'owner','Extra '+i,'de','en');
  for(let i=0;i<96;i++){
    const deck=i%7===0?'deck':i%7===1?'second':'extra-'+(i%7-2);
    addCard('word-'+i,deck);
    if(i<12){seedReview('review-'+i,'word-'+i,deck,100+i);sqlite.prepare('UPDATE cards SET due_at=?, interval_days=3,ease=2.65,reps=2,last_reviewed_at=? WHERE id=?').run(200+i,100+i,'word-'+i);}
  }
  addCard('private-only','private');
  const exported=await send('data/export');
  assert.equal(exported.status,200);
  assert.equal(exported.data.decks.length,7);
  assert.equal(exported.data.cards.length,96);
  assert.equal(exported.data.reviews.length,12);
  assert.ok(!JSON.stringify(exported.data).includes('private-only'));
  assert.ok(!Object.hasOwn(exported.data.decks[0],'owner'));
  const body={format:'json',data:exported.data};
  const preview=await send('data/preview',body,'destination');
  assert.equal(preview.status,200);
  assert.equal(preview.data.summary.cards.new,96);
  assert.equal((await send('data/restore',{...body,revision:preview.data.revision},'destination')).status,409);
  const restore=await send('data/restore',{...body,revision:preview.data.revision,confirmed:true},'destination');
  assert.equal(restore.status,200);
  assert.equal(restore.data.committed,true);
  const copy=await send('data/export',undefined,'destination');
  assert.equal(copy.data.cards.length,96);
  assert.equal(copy.data.reviews.length,12);
  const byFront=new Map(copy.data.cards.map(c=>[c.front,c]));
  for(const old of exported.data.cards){
    const newer=byFront.get(old.front);
    for(const field of ['due_at','interval_days','ease','reps','lapses','last_reviewed_at','created_at'])assert.equal(newer[field],old[field]);
  }
  const again=await send('data/preview',body,'destination');
  assert.equal(again.data.summary.cards.new,0);
  assert.equal(again.data.summary.reviews.duplicates,12);
  assert.equal((await send('data/restore',{...body,revision:again.data.revision,confirmed:true},'destination')).status,200);
  assert.equal(sqlite.prepare('PRAGMA foreign_key_check').all().length,0);
});

test('restore rejects stale previews and rolls back a failed batch',async t=>{
  const {sqlite,addCard,send}=fixture(t);
  addCard('new-word');
  const data=(await send('data/export')).data;
  const body={format:'json',data};
  const preview=await send('data/preview',body,'destination');
  sqlite.exec("INSERT INTO decks(id,owner,name) VALUES ('changed','destination','Changed')");
  assert.equal((await send('data/restore',{...body,revision:preview.data.revision,confirmed:true},'destination')).status,409);
  const fresh=await send('data/preview',body,'destination');
  sqlite.exec("CREATE TRIGGER reject_test BEFORE INSERT ON cards WHEN NEW.front='new-word' BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.equal((await send('data/restore',{...body,revision:fresh.data.revision,confirmed:true},'destination')).status,409);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM decks WHERE owner='destination'").get().n,1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM import_guard').get().n,0);
});

test('CSV merge reports duplicates, conflicts, invalid rows, and cross-deck warnings',async t=>{
  const {addCard,send}=fixture(t);
  addCard('Wort');
  addCard('anderes','second');
  const data='deck,front,back,example\r\nDeck,wort,answer,\r\nDeck,WORT,different,\r\nDeck,anderes,other,"a,b\n""quoted"""\r\nDeck,,missing,\r\n';
  const body={format:'csv',data};
  const preview=await send('data/preview',body);
  assert.equal(preview.status,200);
  assert.equal(preview.data.summary.cards.duplicates,1);
  assert.equal(preview.data.summary.cards.conflicts,1);
  assert.equal(preview.data.summary.cards.invalid,1);
  assert.equal(preview.data.summary.cards.new,1);
  assert.equal(preview.data.crossDeckWarnings,1);
  assert.equal((await send('data/restore',{...body,revision:preview.data.revision,confirmed:true})).status,200);
});

test('JSON import rejects forged ownership, invalid references, versions and oversized files',async t=>{
  const {addCard,send}=fixture(t);
  addCard('card');
  const data=(await send('data/export')).data;
  for(const malformed of [
    {...data,version:99},
    {...data,decks:[{...data.decks[0],owner:'other'}]},
    {...data,cards:[{...data.cards[0],deck_id:'missing'}]},
    {...data,cards:Array.from({length:1001},(_,i)=>({...data.cards[0],id:String(i)}))},
    JSON.parse('{"__proto__":{}}'),
  ]) assert.equal((await send('data/preview',{format:'json',data:malformed})).status,400);
  assert.equal((await send('data/preview',{format:'csv',data:'front,back\n'+ 'a'.repeat(530000)})).status,400);
  assert.equal((await send('data/export',undefined,'empty')).data.cards.length,0);
});

test('CSV handles Unicode, escaping, and formula prefixes',async ()=>{
  const {parseCSV,serializeCSV}=await import('../src/backend/lib/csv.mjs');
  const values=['Deutsch','de','en','Äpfel, Öl','a "quote"','erste\nzweite','\u200b＝1+1','\t@x'];
  const [header,row]=parseCSV(serializeCSV([values]));
  assert.equal(header.length,8);
  assert.deepEqual(row.slice(0,6),values.slice(0,6));
  assert.equal(row[6],"'"+values[6]); assert.equal(row[7],"'"+values[7]);
  assert.throws(()=>parseCSV('front,back\n"unclosed'));
});

test('concurrent confirmed merges do not duplicate records; a larger backup fits bounded batches',async t=>{
  const {sqlite,addCard,seedReview,send}=fixture(t);
  for(let i=0;i<500;i++){
    const id='word-'+i;
    addCard(id);
    for(let j=0;j<2;j++) seedReview('review-'+i+'-'+j,id,'deck',100+j);
    sqlite.prepare('UPDATE cards SET due_at=1000,interval_days=3,reps=2,last_reviewed_at=101 WHERE id=?').run(id);
  }
  const body={format:'json',data:(await send('data/export')).data};
  assert.equal(body.data.cards.length,500);
  assert.equal(body.data.reviews.length,1000);
  const preview=await send('data/preview',body,'destination');
  assert.equal(preview.status,200);
  const request={...body,revision:preview.data.revision,confirmed:true};
  const results=await Promise.all([send('data/restore',request,'destination'),send('data/restore',request,'destination')]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  assert.equal((await send('data/export',undefined,'destination')).data.cards.length,500);
});

test('legacy and sequential duplicate review requests cannot advance the card twice',async t=>{
  let now=Date.UTC(2026,11,20,12);
  t.mock.method(Date,'now',()=>now);
  const {addCard,send}=fixture(t);addCard('card');
  assert.equal((await send('cards/card/review',{rating:'good'})).status,400);
  const body={rating:'good',operation_id:'op',expected_revision:0};
  const first=await send('cards/card/review',body);
  now+=1000;
  assert.equal(first.status,200);
  assert.deepEqual(await send('cards/card/review',body),first);
  assert.equal((await send('cards/card/review',{...body,operation_id:'other'})).status,409);
  assert.equal((await send('cards/card/review',{...body,time_zone:'Europe/Berlin'})).status,409);
});

test('data endpoints reject missing authentication, bad origin, and changed browser identity',async ()=>{
  const worker=createWorker(new Map());
  const local=createWorker(new Map(),{allowDevAuth:true});
  for(const path of ['/api/data/export','/api/data/template','/api/data/preview','/api/data/restore']) {
    const response=await worker.fetch(new Request(origin+path),{});
    assert.equal(response.status,401);
  }
  for(const path of ['/api/data/preview','/api/data/restore']) {
    const response=await local.fetch(new Request(origin+path,{method:'POST',headers:{Origin:'https://other.example'},body:'{}'}),{DEV_AUTH_USER:'owner'});
    assert.equal(response.status,403);
  }
  const response=await local.fetch(new Request(origin+'/api/data/restore',{
    method:'POST',headers:{Origin:origin,'X-Recall-Session':'old-account'},body:'{}',
  }),{DEV_AUTH_USER:'owner'});
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'identity_changed');
  const malformed=await local.fetch(new Request(origin+'/api/data/restore',{
    method:'POST',headers:{Origin:origin},body:'{',
  }),{DEV_AUTH_USER:'owner'});
  assert.equal(malformed.status,400);
  const oversized=await local.fetch(new Request(origin+'/api/data/restore',{
    method:'POST',headers:{Origin:origin},body:'x'.repeat(1200000),
  }),{DEV_AUTH_USER:'owner'});
  assert.equal(oversized.status,413);
});

test('CSV headers and explicit destination language pairs are validated',async t=>{
  const {sqlite,send}=fixture(t);
  sqlite.exec("UPDATE decks SET source_lang='de', target_lang='en' WHERE id='deck'");
  assert.equal((await send('data/preview',{format:'csv',data:'front,unknown\nword,x'})).status,400);
  const mismatch=await send('data/preview',{format:'csv',target_deck_id:'deck',data:'front,back,source_lang,target_lang\nword,answer,en,de'});
  assert.equal(mismatch.status,200);
  assert.equal(mismatch.data.summary.cards.invalid,1);
  assert.equal(mismatch.data.summary.cards.new,0);
});

test('existing AI import still generates a preview and saves new cards using a fake OpenAI response',async t=>{
  const {send}=fixture(t);
  const card={front:'der Apfel',back:'apple',example:'Der Apfel ist rot.',example_translation:'The apple is red.',note:'',category:'noun',noun_form:'common',source_lang:'de',target_lang:'en',evidence:'der Apfel'};
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({
    status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({cards:[card]})}]}],
  }));
  const preview=await send('decks/deck/generate',{mode:'text',text:'Ein Text über der Apfel.'},'owner',{OPENAI_API_KEY:'synthetic-only',OPENAI_MODEL:'test'});
  assert.equal(preview.status,200);
  assert.equal(mock.mock.callCount(),1);
  assert.equal((await send('decks/deck/cards/bulk',{cards:preview.data.cards})).status,201);
  const queue=await send('decks/deck/study');
  assert.equal(queue.data.cards[0].revision,0);
  assert.equal(queue.data.cards[0].due_at,null);
});

test('v1.2 dashboard reports real owner-only progress, due times, forecast and undo',async t=>{
  const now=Date.UTC(2026,11,20,11);t.mock.method(Date,'now',()=>now);
  const {sqlite,addCard,send}=fixture(t);
  let result=await send('dashboard?time_zone=Europe/Berlin');
  assert.equal(result.status,200);assert.equal(result.data.cards,0);assert.equal(result.data.completed,0);
  assert.equal(result.data.new_count,0);assert.equal(result.data.decks,2);
  addCard('due','deck',{due:now-1});addCard('later','deck',{due:now+600000});
  addCard('next-day','second',{due:Date.UTC(2026,11,21,0)});addCard('private','private',{due:0});
  for(let i=0;i<15;i++) addCard('new'+i,i%2?'deck':'second');
  result=await send('dashboard?time_zone=Europe/Berlin');
  assert.equal(result.data.due_count,1);assert.equal(result.data.later_count,1);
  assert.equal(result.data.new_count,10);assert.equal(result.data.forecast[0].count,2);
  assert.equal(result.data.forecast[1].count,1);assert.equal(result.data.next_due_at,now+600000);
  assert.equal(result.data.cards,18);
  await send('cards/new0/review',{rating:'again',operation_id:'dashboard-op',expected_revision:0,time_zone:'Europe/Berlin'});
  result=await send('dashboard?time_zone=UTC');
  assert.equal(result.data.time_zone,'Europe/Berlin');assert.equal(result.data.completed,1);
  assert.equal(result.data.introduced,1);assert.equal(result.data.new_count,9);
  await send('reviews/undo',{operation_id:'dashboard-op'});
  result=await send('dashboard');assert.equal(result.data.completed,0);assert.equal(result.data.new_count,10);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_log').get().n,0);
  const empty=await send('dashboard',undefined,'empty');
  assert.equal(empty.data.decks,0);assert.equal(empty.data.new_count,0);
});

test('v1.2 Study All distributes new cards fairly across seven decks and caps the global allowance atomically',async t=>{
  const now=Date.UTC(2026,11,20,12);t.mock.method(Date,'now',()=>now);
  const {sqlite,addCard,send}=fixture(t);
  for(let d=0;d<7;d++) {
    sqlite.prepare('INSERT INTO decks(id,name,owner,source_lang,target_lang) VALUES (?,?,?,?,?)').run('d'+d,'Deck '+d,'owner',d===6?'en':'de',d===6?'id':'en');
    for(let i=0;i<16;i++) addCard('c'+d+'-'+i,'d'+d,{created:i});
  }
  addCard('overdue','deck',{due:now-9999});addCard('due-now','second',{due:now});
  addCard('wait','second',{due:now+1});
  let all=await send('study');assert.equal(all.status,200);
  assert.deepEqual(all.data.cards.slice(0,2).map(c=>c.id),['overdue','due-now']);
  assert.equal(new Set(all.data.cards.slice(2,9).map(c=>c.deck_id)).size,7);
  assert.equal(new Set(all.data.cards.map(c=>c.id)).size,12);
  assert.equal(all.data.cards.some(c=>c.id==='wait'),false);
  await send('preferences',{new_cards_per_day:1,time_zone:'Europe/Berlin'});
  const bodies=['c0-0','c1-0'].map((id,i)=>send('cards/'+id+'/review',{rating:'good',operation_id:'race'+i,expected_revision:0,time_zone:'Europe/Berlin'}));
  const raced=await Promise.all(bodies);assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
  assert.equal((await send('dashboard')).data.new_count,0);
  assert.equal((await send('study')).data.cards.filter(c=>c.due_at===null).length,0);
  assert.equal((await send('decks/d2/study')).data.cards.length,0);
  const winner=raced.findIndex(r=>r.status===200), card=raced[winner].data;
  assert.equal((await send('cards/'+card.id+'/review',{rating:'good',operation_id:'race'+winner,expected_revision:0,time_zone:'Europe/Berlin'})).status,200);
  await send('cards/move',{card_ids:[card.id],target_deck_id:'d4'});
  assert.equal((await send('dashboard')).data.new_count,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_log').get().n,1);
});

test('v1.2 preferences validate, persist per owner and honor local DST daily boundaries',async t=>{
  let now=Date.UTC(2026,2,28,23,30);t.mock.method(Date,'now',()=>now);
  const {addCard,send}=fixture(t);addCard('one');addCard('two','second');
  assert.equal((await send('preferences',{new_cards_per_day:101})).status,400);
  assert.equal((await send('preferences',{owner:'other'})).status,400);
  assert.equal((await send('preferences',{time_zone:'bad'})).status,400);
  const settings={new_cards_per_day:1,daily_review_goal:1,practice_size:25,practice_order:'original',practice_mode:'cloze',time_zone:'Europe/Berlin'};
  assert.deepEqual((await send('preferences',settings)).data,{...settings,initialized:true});
  assert.deepEqual((await send('preferences')).data,{...settings,initialized:true});
  assert.equal((await send('preferences',undefined,'other')).data.new_cards_per_day,10);
  const review=await send('cards/one/review',{rating:'good',operation_id:'dst',expected_revision:0,time_zone:'UTC'});
  assert.equal(review.data.due_at,Date.UTC(2026,2,29,22));
  assert.equal((await send('dashboard')).data.new_count,0);
  now=Date.UTC(2026,2,29,21,59);assert.equal((await send('dashboard')).data.new_count,0);
  now=Date.UTC(2026,2,29,22);assert.equal((await send('dashboard')).data.new_count,1);
  assert.equal((await send('study')).data.cards[0].id,'one');
});

test('v1.2 practice, difficult words and paginated search never mutate scheduling or leak owners',async t=>{
  const now=Date.UTC(2026,11,20,12);t.mock.method(Date,'now',()=>now);
  const {sqlite,addCard,seedReview,send}=fixture(t);
  for(let i=0;i<310;i++) addCard('word-'+i);
  addCard('secret','private');
  sqlite.exec("UPDATE cards SET front='die Rechnung',back='the bill',example='Bitte die Rechnung bezahlen.' WHERE id='word-0'");
  seedReview('hard','word-0','deck',now-1000);
  sqlite.exec("UPDATE review_log SET rating='again' WHERE id='hard'");
  const before=JSON.stringify(sqlite.prepare('SELECT * FROM cards ORDER BY id').all());
  for(const mode of ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free']) {
    const result=await send('practice?mode='+mode+'&size=10');assert.equal(result.status,200);
    assert.ok(result.data.total>0);assert.ok(result.data.cards.length<=10);
    assert.equal(result.data.cards.some(c=>c.id==='secret'),false);
  }
  const search=await send('vocabulary?q=bill');assert.equal(search.data.cards.length,1);
  const page=await send('vocabulary');assert.equal(page.data.cards.length,100);assert.equal(page.data.next_offset,100);
  const difficult=await send('practice?difficult=true');assert.equal(difficult.data.total,1);
  assert.equal(difficult.data.cards[0].again_count,1);
  assert.equal((await send('practice?deck=private')).data.total,0);
  assert.equal((await send('practice?mode=bad')).status,400);
  assert.equal(JSON.stringify(sqlite.prepare('SELECT * FROM cards ORDER BY id').all()),before);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_log').get().n,1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM review_operations').get().n,0);
  seedReview('success1','word-0','deck',now);seedReview('success2','word-0','deck',now+1);
  assert.equal((await send('practice?difficult=true')).data.total,0);
});

test('initializing settings is safe across devices and new endpoints retain auth, Origin and owner checks',async t=>{
  const {addCard,send}=fixture(t);addCard('secret','private');
  const [first,second]=await Promise.all([
    send('preferences/initialize',{time_zone:'Europe/Berlin'}),
    send('preferences/initialize',{time_zone:'Asia/Jakarta'})
  ]);
  assert.equal(first.status,200);assert.equal(second.status,200);assert.equal(first.data.time_zone,second.data.time_zone);
  assert.equal((await send('preferences/initialize',{time_zone:'invalid'})).status,400);
  assert.equal((await send('preferences',{constructor:'bad'})).status,400);
  assert.equal((await send('cards/secret')).status,404);
  const blocked=createWorker(new Map());
  for(const path of ['dashboard','practice','study','preferences','vocabulary','cards/secret']){
    const response=await blocked.fetch(new Request(origin+'/api/'+path),{});assert.equal(response.status,401);
  }
  const local=createWorker(new Map(),{allowDevAuth:true});
  const response=await local.fetch(new Request(origin+'/api/preferences/initialize',{method:'POST',headers:{Origin:'https://other.example'},body:JSON.stringify({time_zone:'UTC'})}),{DEV_AUTH_USER:'owner'});
  assert.equal(response.status,403);
});

test('migration 0005 preserves the actual v1.1 schema, card state, receipts and undo history',async t=>{
  const {sqlite,addCard,send}=fixture(t,{version:4});
  addCard('progress');
  const now=Date.now();
  sqlite.prepare('INSERT INTO review_operations(owner,operation_id,card_id,rating,time_zone,expected_revision,review_id,previous_state) VALUES (?,?,?,?,?,?,?,?)').run('owner','old-operation','progress','again','UTC',0,'old-review',JSON.stringify({due_at:null,interval_days:0,ease:2.5,reps:0,lapses:0,last_reviewed_at:null}));
  sqlite.prepare('INSERT INTO review_log VALUES (?,?,?,?,?,?,?,?)').run('old-review','progress','deck','again',now,0,0,2.3);
  sqlite.prepare('UPDATE cards SET due_at=?,ease=2.3,lapses=1,last_reviewed_at=?,revision=1 WHERE id=?').run(now+600000,now,'progress');
  const tables=['cards','decks','review_log','review_operations','library_versions'];
  const before=tables.map(name=>JSON.stringify(sqlite.prepare('SELECT * FROM '+name).all()));
  sqlite.exec(readFileSync(new URL('../drizzle/0005_learning_preferences.sql',import.meta.url),'utf8'));
  assert.deepEqual(tables.map(name=>JSON.stringify(sqlite.prepare('SELECT * FROM '+name).all())),before);
  for(const name of ['0006_practice_history','0007_backup_transfers'])sqlite.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));
  assert.equal((await send('preferences')).data.new_cards_per_day,10);
  assert.equal((await send('reviews/undo',{operation_id:'old-operation'})).status,200);
  assert.equal((await send('cards/progress')).data.due_at,null);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('large study queues report total remaining, and zero new-card allowance has no fictitious reset time',async t=>{
  const {addCard,send}=fixture(t);
  for(let i=0;i<240;i++) addCard('due-'+i,'deck',{due:1});
  addCard('new','second');
  await send('preferences',{new_cards_per_day:0});
  const queue=await send('study');assert.equal(queue.data.available_count,240);assert.equal(queue.data.cards.length,200);
  assert.equal(queue.data.cards.some(card=>card.id==='new'),false);
  const isolated=await send('decks/second/study');assert.equal(isolated.data.next_due_at,null);assert.equal(isolated.data.available_count,0);
  const today=await send('dashboard');assert.equal(today.data.next_new_at,null);assert.equal(today.data.next_due_at,null);
});

test('Ulang weekly activity counts real owner-only events across local DST days and reflects undo',async t=>{
  const now=Date.UTC(2026,2,30,10);t.mock.method(Date,'now',()=>now);
  const {sqlite,addCard,seedReview,send}=fixture(t);
  await send('preferences',{time_zone:'Europe/Berlin'});
  addCard('word');addCard('secret','private');
  // Seven learning days start March 24 at 00:00 in Berlin (23:00 UTC on March 23).
  const first=Date.UTC(2026,2,23,23);
  seedReview('too-old','word','deck',first-1);
  seedReview('first','word','deck',first);
  seedReview('before-dst','word','deck',Date.UTC(2026,2,28,23));
  seedReview('after-dst','word','deck',Date.UTC(2026,2,29,22));
  seedReview('private-event','secret','private',now-1);
  seedReview('future-event','word','deck',now+1000);
  sqlite.prepare("UPDATE review_log SET rating='hard' WHERE id='after-dst'").run();
  let data=(await send('dashboard?time_zone=Europe/Berlin')).data;
  assert.equal(data.activity.length,7);
  assert.equal(data.activity[0].start,first);
  assert.equal(data.activity[6].start-data.activity[5].start,23*3600000);
  assert.equal(data.activity.reduce((sum,day)=>sum+day.count,0),3);
  assert.equal(data.activity.at(-1).hard,1);
  assert.equal(data.activity.at(-1).unique_cards,1);
  assert.equal(data.activity.reduce((sum,day)=>sum+day.again+day.hard+day.good+day.easy,0),3);
  const operation_id=crypto.randomUUID();
  assert.equal((await send('cards/word/review',{rating:'again',operation_id,expected_revision:0})).status,200);
  data=(await send('dashboard')).data;assert.equal(data.activity.at(-1).again,1);
  await send('reviews/undo',{operation_id});
  data=(await send('dashboard')).data;assert.equal(data.activity.at(-1).again,0);
  assert.equal(data.activity.reduce((sum,day)=>sum+day.count,0),3);
});
