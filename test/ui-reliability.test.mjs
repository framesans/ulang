// Exercises browser-side review recovery and text rendering with a minimal DOM fixture.
import assert from 'node:assert/strict';
import test from 'node:test';

class Element {
  constructor() { this.hidden=false;this.disabled=false;this.children=[];this.dataset={}; }
  set textContent(value) {this.text=value;this.children=[];}
  get textContent() {return this.text;}
  set innerHTML(_) {throw new Error('Untrusted HTML must not be inserted');}
  append(...children) {this.children.push(...children);}
  replaceChildren(...children) {this.children=children;}
  focus() {}
  addEventListener() {}
  showModal() {this.open=true;}
}

test('study retries the identical pending operation, renders text and keeps practice unscheduled',async t=>{
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id)) nodes.set(id,new Element());return nodes.get(id);};
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(path==='/api/session')return Response.json({identity:'owner-marker'});
    assert.equal(options.headers['X-Recall-Session'],'owner-marker');
    if(path.startsWith('/api/decks/deck/study'))return Response.json({cards:saved?[]:[card],next_due_at:null});
    if(path==='/api/cards/card/review'){
      const body=JSON.parse(options.body);requests.push(body);
      if(requests.length===1)throw new TypeError('network');
      saved=true;
      return Response.json({...card,due_at:Date.now()+600000,revision:1});
    }
    throw new Error('unexpected request');
  });
  const doc={getElementById:get,createElement:()=>new Element(),querySelectorAll:()=>[],addEventListener(){}};
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
  t.after(()=>delete globalThis.document);
  const spoken=[];
  globalThis.speechSynthesis={getVoices:()=>['de-DE','en-US'].map(lang=>({lang,voiceURI:lang,localService:true})),cancel(){},speak(u){spoken.push([u.text,u.lang]);u.onend();}};
  globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  t.after(()=>{delete globalThis.speechSynthesis;delete globalThis.SpeechSynthesisUtterance;});
  const card={id:'card',deck_id:'deck',source_lang:'de',target_lang:'en',front:'<img onerror=alert(1)>',back:'<script>bad</script>',example:'Der Schiedsrichter pfeift.',example_translation:'The referee whistles.',revision:0,previewIntervals:{again:'10m',hard:'1d',good:'1d',easy:'4d'}};
  const requests=[];
  let saved=false;
  const {library}=await import('../src/frontend/scripts/library-state.js');
  const {startStudy,connectStudy}=await import('../src/frontend/scripts/views/study.js');
  library.decks=[{id:'deck',name:'Deck'}];library.cards=[card];
  connectStudy();
  await startStudy(library.decks[0]);
  assert.equal(get('prompt').textContent,card.front);
  get('reveal').onclick();
  assert.equal(get('answer').children[0].children[1].textContent,card.back);
  await get('study-audio').onclick({type:'click'});
  await get('answer').children[0].children[2].onclick();
  await get('answer').children[1].children[2].onclick();
  await get('answer').children[2].children[2].onclick();
  assert.deepEqual(spoken,[[card.front,'de-DE'],[card.back,'en-US'],[card.example,'de-DE'],[card.example_translation,'en-US']]);
  assert.equal(requests.length,0);
  await get('rate-again').onclick();
  assert.equal(get('retry-review').hidden,false);
  assert.match(get('notice').textContent,/pending/);
  assert.equal(get('rate-good').disabled,true);
  get('retry-review').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests[0],requests[1]);
  assert.equal(get('retry-review').hidden,true);
  assert.equal(get('study-complete').hidden,false);
  get('practice').onclick();
  get('reveal').onclick();
  get('next').onclick();
  assert.equal(requests.length,2);
});

test('HTML login and malformed JSON responses expose recoverable messages',async t=>{
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id)) nodes.set(id,new Element());return nodes.get(id);};
  Object.defineProperty(globalThis,'document',{value:{getElementById:get,querySelectorAll:()=>[]},configurable:true});
  t.after(()=>delete globalThis.document);
  const {api}=await import('../src/frontend/scripts/api.js');
  const fetchMock=t.mock.method(globalThis,'fetch',async()=>new Response('<html>Login</html>',{headers:{'Content-Type':'text/html'}}));
  await assert.rejects(api('library'),error=>error.status===401 && /Sign in again/.test(error.message));
  assert.equal(get('sign-in-again').hidden,false);
  fetchMock.mock.mockImplementation(async()=>new Response('{bad',{headers:{'Content-Type':'application/json'}}));
  await assert.rejects(api('library'),error=>error.code==='malformed_response');
});
