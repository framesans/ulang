// Exercises local-only speech, cancellation, hands-free playback, and recording cleanup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeech } from '../src/frontend/scripts/audio/speech.js';
import { createHandsFree } from '../src/frontend/scripts/audio/hands-free.js';
import { createRecording } from '../src/frontend/scripts/audio/recording.js';
function audioFixture() {
 const listeners=new Map(),spoken=[];let voices=[];
 const synthesis={getVoices:()=>voices,speak:u=>spoken.push(u),cancel(){},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
 class Utterance{constructor(text){this.text=text;}}
 const audio=createSpeech({synthesis,Utterance});
 return {audio,spoken,synthesis,setVoices(value){voices=value;listeners.get('voiceschanged')?.();}};
}
const local=code=>({name:'Local '+code,voiceURI:'local-'+code,lang:{de:'de-DE',en:'en-GB',id:'id-ID'}[code],localService:true});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('German automatic selection uses a standard local voice and respects explicit language-matched choices',async()=>{
 const {audio,setVoices,spoken}=audioFixture();
 const anna={...local('de'),voiceURI:'anna',name:'Anna',lang:'de_DE'};
 const other={...local('de'),name:'Eddy',voiceURI:'eddy'};
 setVoices([local('en'),other,anna]);
 assert.equal(audio.voiceFor('de'),anna);
 assert.equal(audio.voiceFor('de','eddy'),other);
 assert.equal(audio.voiceFor('de','local-en'),anna);
 assert.equal(audio.voiceFor('en','anna').lang,'en-GB');
 const playing=audio.speak('der Schiedsrichter','de');
 assert.equal(spoken[0].lang,'de-DE');spoken[0].onend();await playing;
 setVoices([local('en'),{...anna,localService:false}]);
 assert.equal((await audio.speak('der Schiedsrichter','de')).status,'unavailable');
 assert.equal(spoken.length,1);audio.dispose();
});
test('speech accepts local German, English and Indonesian voices with explicit speed and language',async()=>{
 const {audio,setVoices,spoken}=audioFixture();setVoices(['de','en','id'].map(local));
 for(const code of ['de','en','id'])for(const speed of [0.6,0.75,1,1.25]) {
  const result=audio.speak('Synthetic text',code,{speed});const utterance=spoken.at(-1);
  assert.equal(utterance.voice.localService,true);assert.equal(utterance.lang,local(code).lang);assert.equal(utterance.rate,speed);utterance.onend();assert.equal((await result).status,'ended');
 }
 const replay=audio.replay();spoken.at(-1).onend();assert.equal((await replay).status,'ended');audio.dispose();
});
test('speech refuses remote/default voices and handles delayed voice discovery and unsupported browsers',async()=>{
 const {audio,setVoices,spoken}=audioFixture();let changed=0;audio.subscribe(()=>changed++);
 assert.equal((await audio.speak('Private text','de')).status,'unavailable');
 setVoices([{...local('de'),localService:false}]);assert.equal((await audio.speak('Private text','de')).status,'unavailable');assert.equal(spoken.length,0);
 setVoices([local('de')]);assert.ok(changed>0);const promise=audio.speak('Synthetic','de');spoken.at(-1).onend();assert.equal((await promise).status,'ended');audio.dispose();
 const missing=createSpeech({synthesis:null,Utterance:null});assert.equal(missing.available,false);assert.equal((await missing.speak('text','de')).status,'unavailable');
});
test('new playback and route/card cancellation settle old requests; stale events cannot complete new audio',async()=>{
 const {audio,setVoices,spoken}=audioFixture();setVoices([local('de')]);
 const first=audio.speak('first','de'),old=spoken[0],second=audio.speak('second','de');assert.equal((await first).status,'cancelled');
 old.onend();old.onerror();let finished=false;second.then(()=>finished=true);await tick();assert.equal(finished,false);
 spoken[1].onend();assert.equal((await second).status,'ended');
 const third=audio.speak('third','de');audio.stop();assert.equal((await third).status,'cancelled');
 const error=audio.speak('error','de');spoken.at(-1).onerror();assert.equal((await error).status,'error');audio.dispose();
});
test('speech exceptions and suspension timeouts return recoverable states',async()=>{
 const timerCallbacks=[];const synthesis={getVoices:()=>[local('de')],cancel(){},speak(){throw new Error('device');}};
 const audio=createSpeech({synthesis,Utterance:class {},setTimer:fn=>{timerCallbacks.push(fn);return fn;},clearTimer(){}});
 assert.equal((await audio.speak('test','de')).status,'error');synthesis.speak=()=>{};
 const pending=audio.speak('test','de');timerCallbacks.at(-1)();assert.equal((await pending).status,'error');audio.dispose();
});
test('hands-free coordinates completion, pauses, resume, language pairs and stale sessions',async()=>{
 const pending=[],changes=[],timers=new Map();let sequence=0;
 const audio={speak(text,language){return new Promise(resolve=>pending.push({text,language,resolve}));},stop(){pending.at(-1)?.resolve({status:'cancelled'});}};
 const hands=createHandsFree({audio,setTimer:fn=>{timers.set(++sequence,fn);return sequence;},clearTimer:id=>timers.delete(id),onChange:value=>changes.push(value)});
 const cards=[{front:'Wort',back:'word',example:'Ein Wort.',source_lang:'de',target_lang:'en'},{front:'Danke',back:'thanks',source_lang:'de',target_lang:'en'}];
 hands.next();hands.previous();hands.start(cards,{repeat:1,pause:3});assert.equal(pending[0].language,'de');pending[0].resolve({status:'ended'});await tick();assert.equal(timers.size,1);
 const stale=[...timers.values()][0];hands.pause();assert.equal(timers.size,0);hands.resume();assert.equal(pending.at(-1).text,'Wort');stale();await tick();assert.equal(pending.length,2);
 pending.at(-1).resolve({status:'ended'});await tick();const fn=[...timers.values()][0];timers.clear();fn();await tick();assert.equal(pending.at(-1).language,'en');
 hands.next();assert.equal(hands.position,1);hands.replay();assert.equal(pending.at(-1).text,'Danke');hands.dispose();await tick();assert.equal(timers.size,0);assert.notEqual(changes.at(-1).state,'complete');
});
test('hands-free unavailable speech pauses without automatic progression',async()=>{
 const changes=[];const hands=createHandsFree({audio:{speak:async()=>({status:'unavailable',message:'No local voice'}),stop(){}},onChange:value=>changes.push(value)});
 hands.start([{front:'Test',back:'test',source_lang:'de',target_lang:'en'}]);await tick();assert.equal(changes.at(-1).state,'paused');assert.equal(hands.position,0);hands.dispose();
});
test('recording handles denied access, stops tracks, revokes URLs and cancels late permission results',async()=>{
 const changes=[],revoked=[];let stopped=0,last;
 class Recorder {
  static isTypeSupported(type){return type==='audio/mp4';}
  constructor(stream,options){this.mimeType=options.mimeType;this.state='inactive';last=this;}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable({data:new Blob(['synthetic'])});this.onstop();}
 }
 const stream={getTracks:()=>[{stop(){stopped++;}}]};
 const recording=createRecording({Recorder,mediaDevices:{getUserMedia:async()=>stream},urls:{createObjectURL:()=> 'blob:synthetic',revokeObjectURL:url=>revoked.push(url)},onChange:value=>changes.push(value)});
 assert.equal(stopped,0);await recording.start();assert.equal(recording.recording,true);assert.equal(last.mimeType,'audio/mp4');recording.stop();assert.equal(stopped,1);assert.equal(changes.at(-1).state,'ready');recording.dispose();assert.deepEqual(revoked,['blob:synthetic']);
 const denied=createRecording({Recorder,mediaDevices:{getUserMedia:async()=>{throw new Error('denied');}},onChange:value=>changes.push(value)});await denied.start();assert.match(changes.at(-1).message,/denied/);
 let allow;const late=createRecording({Recorder,mediaDevices:{getUserMedia:()=>new Promise(resolve=>allow=resolve)}});const permission=late.start();late.dispose();allow(stream);await permission;assert.equal(stopped,2);
});
test('recording is optional, bounded to 30 seconds, and all audio modules make no network calls',async t=>{
 t.mock.method(globalThis,'fetch',()=>{throw new Error('No external requests permitted');});
 const updates=[];const unavailable=createRecording({Recorder:null,mediaDevices:null,onChange:state=>updates.push(state)});await unavailable.start();assert.equal(updates.at(-1).state,'unavailable');
 let max;class Recorder{static isTypeSupported(){return false;}start(){this.state='recording';}stop(){this.state='inactive';this.onstop();}}
 let closed=0;const recording=createRecording({Recorder,mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>closed++}]})},setTimer:(fn,delay)=>{max=delay;return setTimeout(fn,delay);}});
 await recording.start();assert.equal(max,30000);recording.dispose();assert.equal(closed,1);
});

test('a stale recorder stop event cannot stop the next microphone stream or replace its clip',async()=>{
 const streams=[],instances=[],updates=[];
 class Recorder {
   constructor(){instances.push(this);this.state='inactive';this.mimeType='audio/mp4';}
   start(){this.state='recording';}
   stop(){this.state='inactive';}
 }
 const recording=createRecording({Recorder,mediaDevices:{getUserMedia:async()=>{
   const stream={stops:0,getTracks(){return [{stop:()=>stream.stops++}];}};streams.push(stream);return stream;
 }},urls:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},onChange:update=>updates.push(update)});
 await recording.start();recording.stop();await recording.start();
 instances[0].onstop();assert.equal(streams[1].stops,0);assert.equal(recording.recording,true);
 assert.equal(updates.at(-1).state,'recording');recording.dispose();assert.equal(streams[1].stops,1);
});

test('hands-free completion emits exposure only after every field and pauses when history cannot queue',async()=>{
  const pending=[],changes=[],completed=[];
  const audio={speak:(text)=>new Promise(resolve=>pending.push({text,resolve})),stop(){}};
  let accept=false;
  const hands=createHandsFree({audio,setTimer:fn=>{queueMicrotask(fn);return 1;},clearTimer(){},onChange:update=>changes.push(update),onCardComplete:card=>{if(!accept)return false;completed.push(card.id);return true;}});
  const card={id:'synthetic',front:'Hallo',back:'Hello',source_lang:'de',target_lang:'en'};
  hands.start([card],{repeat:2});assert.equal(completed.length,0);
  for(let i=0;i<4;i++){pending.at(-1).resolve({status:'ended'});await tick();if(i<3)assert.equal(completed.length,0);}
  assert.equal(changes.at(-1).state,'paused');assert.match(changes.at(-1).message,/History queue/);assert.equal(hands.position,0);
  accept=true;hands.resume();for(let i=0;i<4;i++){pending.at(-1).resolve({status:'ended'});await tick();}
  assert.deepEqual(completed,['synthetic']);assert.equal(changes.at(-1).state,'complete');hands.dispose();
});
