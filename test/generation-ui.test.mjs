// Checks the actual generation dialog with a text-safe DOM and mocked local API responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicConfig} from '../src/backend/config.mjs';
class Element{
  constructor(tag='div',text=''){this.tagName=tag.toUpperCase();this.text=text;this.children=[];this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.dataset={};this.classList={toggle(){},add(){},remove(){}};this.handlers={};}
  get textContent(){return this.text+this.children.map(node=>node.textContent).join('');}set textContent(value){this.text=String(value);this.children=[];}
  set innerHTML(_){throw new Error('Untrusted HTML must not be used.');}
  get valueAsNumber(){return Number(this.value);}get options(){return this.children;}get firstChild(){return this.children[0];}
  append(...nodes){this.children.push(...nodes.map(node=>typeof node==='string'?new Element('#text',node):node));}
  replaceChildren(...nodes){this.children=[];this.text='';this.append(...nodes);if(this.tagName==='SELECT'&&nodes[0])this.value=nodes[0].value;}
  setAttribute(){}focus(){}reset(){}addEventListener(key,handler){this.handlers[key]=handler;}showModal(){this.open=true;}close(){this.open=false;this.handlers.close?.();}requestSubmit(){return this.onsubmit?.({preventDefault(){}});}
}
const walk=(root,match)=>[...(match(root)?[root]:[]),...root.children.flatMap(child=>walk(child,match))];
const findButton=(root,text)=>walk(root,node=>node.tagName==='BUTTON'&&node.textContent===text)[0];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('AI dialog separates modes, prevents duplicate submissions, preserves drafts and retries the same save',async t=>{
  const html=readFileSync(new URL('../src/frontend/index.html',import.meta.url),'utf8'),nodes=new Map([...html.matchAll(/<([\w-]+)[^>]*\bid="([^"]+)"/g)].map(([,tag,id])=>[id,new Element(tag)]));
  const get=id=>nodes.get(id),properties={document:{createElement:tag=>new Element(tag),createTextNode:text=>new Element('#text',text),getElementById:get,querySelectorAll:()=>[],querySelector:()=>null},Option:class extends Element{constructor(text,value){super('option',text);this.value=value;}}};
  for(const [key,value]of Object.entries(properties)){Object.defineProperty(globalThis,key,{value,configurable:true});t.after(()=>delete globalThis[key]);}
  get('import-mode').value='text';get('import-quality').value='standard';get('import-quality').append(new Element('option'),new Element('option'));
  const {library}=await import('../src/frontend/scripts/library-state.js');library.decks=[{id:'deck',name:'German',source_lang:'de',target_lang:'en'}];library.selected='deck';library.cards=[];
  const card={front:'der Schiedsrichter',back:'referee',example:'Der Schiedsrichter pfeift.',example_translation:'The referee whistles.',note:'<img src=x onerror=alert(1)>'};
  const summary={requested:2,generated_candidates:2,accepted:2,duplicates_removed:0,rejected:0,upstream_requests:1,quality:'standard',verification:'not_requested',status:'completed',explanation:'Review every draft.'};
  const calls=[];let release,generations=0,saveAttempts=0;
  t.mock.method(globalThis,'fetch',async(path,options={})=>{
    const body=options.body?JSON.parse(options.body):null;calls.push({path,body});assert.ok(path.startsWith('/api/'));
    if(path==='/api/session')return Response.json({identity:'synthetic-ui'});
    if(path==='/api/config')return Response.json({...publicConfig,enhancedEnabled:true});
    if(path.endsWith('/generate')){generations++;if(generations===1)return new Promise(resolve=>release=()=>resolve(Response.json({cards:[card,{...card,front:'das Tor',back:'goal'}],warnings:[['Verify this article.'],[]],deck:library.decks[0],deck_stamp:'a'.repeat(64),summary})));if(generations===3)return Response.json({cards:[],deck:library.decks[0],summary});return Response.json({error:'openai_timeout'},{status:502});}
    if(path.endsWith('/cards/bulk')){if(++saveAttempts===1)throw new Error('Synthetic connection loss after save');return Response.json({cards:[{...card,id:'saved'}],saved_count:1,replayed:true},{status:201});}
    if(path==='/api/library')return Response.json({decks:library.decks,cards:[]});
    throw new Error('Unexpected mocked route: '+path);
  });
  const {connectImport}=await import('../src/frontend/scripts/dialogs/import-cards.js');connectImport(()=>{});
  await get('import-cards').onclick();assert.equal(get('import-quality').value,'standard');
  get('import-mode').value='topic';get('import-topic').value='Football and refereeing';get('import-mode').oninput();
  assert.equal(get('import-text').required,false);assert.equal(get('import-topic').required,true);assert.match(get('import-mode-description').textContent,/subject/);
  const pending=get('import-generate-form').requestSubmit();while(!release)await tick();await get('import-generate-form').requestSubmit();assert.equal(generations,1);assert.equal(get('import-generate').disabled,true);release();await pending;
  assert.equal(get('import-review').children.length,2);assert.match(get('import-selected-count').textContent,/2 selected/);assert.match(get('import-summary').textContent,/Candidates: 2/);
  get('import-deselect').onclick();assert.equal(get('import-save').disabled,true);get('import-toggle').onclick();assert.equal(get('import-save').disabled,false);
  findButton(get('import-review').children[0],'Regenerate (uses API credits)').onclick();await tick();assert.equal(get('import-review').children.length,2);assert.match(get('import-error').textContent,/timed out/);
  assert.equal(calls.filter(call=>call.path.endsWith('/generate')).at(-1).body.exclude_front,card.front);
  findButton(get('import-review').children[0],'Regenerate (uses API credits)').onclick();await tick();assert.match(get('import-status').textContent,/original draft is preserved/);assert.equal(get('import-review').children.length,2);
  findButton(get('import-review').children[1],'Remove draft').onclick();assert.match(get('import-selected-count').textContent,/1 drafts/);
  const before=get('import-review').children[0];get('import-back').onclick();await get('import-generate-form').requestSubmit();assert.equal(get('import-review').children[0],before,'recoverable failure preserves drafts');
  get('import-return').onclick();await get('import-review-form').requestSubmit();assert.equal(get('import-dialog').open,true);assert.equal(get('import-review').children.length,1);
  await get('import-review-form').requestSubmit();assert.equal(get('import-dialog').open,false);
  const saves=calls.filter(call=>call.path.endsWith('/cards/bulk'));assert.equal(saves.length,2);assert.deepEqual(saves[0].body,saves[1].body);
});
