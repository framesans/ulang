// Exercises the real loopback watcher and APIs using a disposable database and synthetic identity.
import assert from 'node:assert/strict';
import { mkdtemp,cp,mkdir,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=await mkdtemp(join(tmpdir(),'ulang-dev-check-'));
let child,output='';
async function until(check){const deadline=Date.now()+15000;while(Date.now()<deadline){try{const result=await check();if(result)return result;}catch{}await delay(100);}throw new Error('Timed out waiting for isolated server. '+output);}
try {
  for(const name of ['src','scripts','drizzle','dev.mjs','build.mjs'])await cp(join(root,name),join(dir,name),{recursive:true});
  await mkdir(join(dir,'.openai'));await writeFile(join(dir,'.openai/hosting.json'),'{}');
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const origin='http://127.0.0.1:'+port;
  child=spawn(process.execPath,['dev.mjs'],{cwd:dir,env:{PATH:process.env.PATH,DEV_AUTH_USER:'synthetic',RECALL_PORT:String(port)},stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);
  async function get(path){const result=await fetch(origin+path);assert.equal(result.status,200,path);return result;}
  async function post(path,body){const result=await fetch(origin+'/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(result.ok,await result.clone().text());return result.json();}
  const before=await until(async()=>{const info=await (await get('/build-info.json')).json();return info.development&&info;});
  const deck=await post('decks',{name:'Synthetic dev test',source_lang:'de',target_lang:'en'});
  const generation=await fetch(origin+'/api/decks/'+deck.id+'/generate',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({mode:'topic',topic:'Synthetic topic',count:1,operation_id:crypto.randomUUID()})});
  assert.equal(generation.status,503);assert.equal((await generation.json()).error,'missing_api_key');
  const usage=await (await get('/api/ai/usage')).json();assert.equal(usage.operations,1);assert.equal(usage.upstream_requests,0);assert.equal(usage.failures,1);
  const card=await post('cards',{deckId:deck.id,front:'die Rechnung',back:'the bill',example:'Ich bezahle die Rechnung.',example_translation:'I pay the bill.',note:''});
  const queue=await (await get('/api/study?time_zone=UTC')).json();assert.equal(queue.cards[0].id,card.id);
  const operation_id=crypto.randomUUID();await post('cards/'+card.id+'/review',{rating:'good',operation_id,expected_revision:queue.cards[0].revision,time_zone:'UTC'});
  await post('reviews/undo',{operation_id});
  for(const mode of ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free']){
    const result=await (await get('/api/practice?mode='+mode+'&order=original')).json();assert.equal(result.cards.length,1,mode);
  }
  const practiceCard=(await (await get('/api/practice?mode=flashcards')).json()).cards[0];
  const practiceSession=await post('practice/sessions',{id:crypto.randomUUID(),mode:'flashcards',deck_ids:[deck.id],planned_count:1,options:{}});
  await post('practice/sessions/'+practiceSession.id+'/attempts',{operation_id:crypto.randomUUID(),card_id:card.id,card_revision:practiceCard.revision,question_no:1,outcome:'self_known',assessment:'self',category:'none',duration_ms:100,revealed:true,hint_used:false,overridden:false,automatic_outcome:null});
  await post('practice/sessions/'+practiceSession.id+'/finish',{status:'completed'});
  assert.equal((await (await get('/api/practice/history')).json()).items.length,1);
  const backup=await (await get('/api/data/v2/manifest')).json();assert.equal(backup.manifest.counts.attempts,1);
  await get('/api/data/v2/page?'+new URLSearchParams({entity:'attempts',revision:backup.revision}));
  await get('/api/data/export');await get('/api/data/template');
  const source=join(dir,'src/frontend/index.html');await writeFile(source,(await readFile(source,'utf8')).replace('Learn. Repeat. Remember.','Synthetic rebuild marker.'));
  const after=await until(async()=>{const info=await (await get('/build-info.json')).json();return info.build!==before.build&&info;});
  assert.match(await (await get('/')).text(),/Synthetic rebuild marker/);
  const backend=join(dir,'src/backend/lib/assets.mjs');await writeFile(backend,(await readFile(backend,'utf8')).replace("'Cache-Control': 'no-cache',","'Cache-Control': 'no-cache', 'X-Synthetic-Reload': 'yes',"));
  await until(async()=>(await get('/')).headers.get('X-Synthetic-Reload')==='yes');
  assert.notEqual((await (await get('/build-info.json')).json()).build,after.build);
  assert.equal((await (await get('/api/library')).json()).cards.length,1,'SQLite data survives both restarts');
  const starts=()=>output.split('Ulang is running at').length-1;
  const started=starts();await writeFile(join(dir,'dist/watch-ignore.txt'),'synthetic');await delay(1800);assert.equal(starts(),started,'generated output does not cause a rebuild loop');
  for(const path of ['/','/decks','/study','/practice','/settings','/insights','/?deck='+deck.id])await get(path);
  const badOrigin=await fetch(origin+'/api/decks',{method:'POST',headers:{Origin:'https://other.invalid','Content-Type':'application/json'},body:'{"name":"blocked"}'});assert.equal(badOrigin.status,403);
  const badHost=await new Promise((resolve,reject)=>{const request=httpRequest(origin+'/',{headers:{Host:'outside.invalid'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);request.end();});assert.equal(badHost,400);
  console.log('PASS: routes, AI configuration failure and zero-request usage, review/undo, nine practice selections, persisted practice, v2 backup pages, legacy exports, frontend/backend rebuilds, persistent synthetic data, no build loop, Origin and Host boundaries.');
} finally {
  if(child&&child.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await exited;}
  await rm(dir,{recursive:true,force:true});
}
