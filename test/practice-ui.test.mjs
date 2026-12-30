// Exercises actual practice rendering and keyboard behavior with a small text-safe DOM fixture.
import test from 'node:test';
import assert from 'node:assert/strict';

class Element {
  constructor(tag='div',text=''){this.tagName=tag.toUpperCase();this.value='';this.children=[];this.dataset={};this.hidden=false;this.disabled=false;this.attributes={};this.text=text;}
  get textContent(){return this.text+this.children.map(child=>child.textContent).join('');}
  set textContent(value){this.text=String(value);this.children=[];}
  set innerHTML(_){throw new Error('Untrusted HTML must not be used.');}
  get firstChild(){return this.children[0];}
  append(...children){this.children.push(...children.map(child=>typeof child==='string'?new Element('#text',child):child));}
  replaceChildren(...children){this.text='';this.children=[];this.append(...children);}
  setAttribute(name,value){this.attributes[name]=String(value);}
  removeAttribute(name){delete this.attributes[name];}
  focus(){} pause(){}
  closest(selectors){return selectors.split(',').some(selector=>selector.trim().toUpperCase()===this.tagName)?this:null;}
  requestSubmit(){this.onsubmit?.({preventDefault(){}});}
}
function nodes(root,match,visible=true){if(visible&&root.hidden)return [];return [...(match(root)?[root]:[]),...root.children.flatMap(child=>nodes(child,match,visible))];}
const button=(root,text)=>nodes(root,node=>node.tagName==='BUTTON'&&node.textContent===text)[0];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const card={id:'synthetic',deck_id:'deck',revision:0,front:'die Rechnung',back:'the bill',example:'Kann ich bitte die Rechnung haben?',example_translation:'May I have the bill?',note:'<img src=x onerror=alert(1)>',source_lang:'de',target_lang:'en',deck_name:'Test deck'};

test('all nine practice modes render real exercises, keep hidden answers hidden, and never write reviews',async t=>{
  const handlers=new Map(),spoken=[],requests=[];
  const synth={getVoices:()=>[{localService:true,voiceURI:'de',lang:'de-DE'},{localService:true,voiceURI:'en',lang:'en-US'}],speak(utterance){spoken.push(utterance);},cancel(){},addEventListener(){}};
  const properties={document:{createElement:tag=>new Element(tag),createTextNode:text=>new Element('#text',text),querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>new Element(),addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:name=>handlers.delete(name)},speechSynthesis:synth,SpeechSynthesisUtterance:class{constructor(text){this.text=text;}}};
  for(const [key,value] of Object.entries(properties)){Object.defineProperty(globalThis,key,{value,configurable:true});t.after(()=>delete globalThis[key]);}
  t.mock.method(globalThis,'fetch',async(path,options)=>{assert.doesNotMatch(path,/\/reviews?(?:\/|$)/);requests.push({path,body:options?.body?JSON.parse(options.body):null});return Response.json(path==='/api/session'?{identity:'practice-test-account'}:{saved:true});});
  const {connectSession}=await import('../src/frontend/scripts/api.js');await connectSession();
  const {startPractice}=await import('../src/frontend/scripts/practice/session.js');
  async function checkSpeech(root,label,text,language){
    const count=spoken.length;
    const pending=button(root,label).onclick();
    assert.equal(spoken.length,count+1);
    const utterance=spoken.at(-1);
    assert.equal(utterance.text,text);
    assert.equal(utterance.lang,language);
    assert.equal(utterance.voice.lang,language);
    utterance.onend();await pending;
  }
  const sport={...card,front:'der Schiedsrichter',back:'referee',example:'Der Schiedsrichter pfeift das Spiel an.',example_translation:'The referee starts the match.'};
  for(const [item,from,to] of [[sport,'de-DE','en-US'],[{...sport,front:'referee',back:'der Schiedsrichter',source_lang:'en',target_lang:'de'},'en-US','de-DE']]){
    const root=new Element(),session=startPractice(root,[item],{mode:'flashcards'},()=>{});
    assert.equal(button(root,'Pronounce answer'),undefined);
    await checkSpeech(root,'Play / replay (A)',item.front,from);
    button(root,'Show answer').onclick();
    await checkSpeech(root,'Pronounce answer',item.back,to);
    await checkSpeech(root,'Slow',item.front,from);
    await checkSpeech(root,'Play example',item.example,from);
    await checkSpeech(root,'Play example translation',item.example_translation,to);
    session.dispose();
  }
  {
    const root=new Element(),session=startPractice(root,[sport],{mode:'listening',listening:'example'},()=>{});
    await checkSpeech(root,'Play / replay (A)',sport.example,'de-DE');
    button(root,'Show answer').onclick();
    await checkSpeech(root,'Pronounce answer',sport.example_translation,'en-US');
    session.dispose();
  }
  for(const mode of ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free']){
    const root=new Element(),session=startPractice(root,[card],{mode,listening:'vocabulary'},()=>{});
    const prompt=nodes(root,node=>node.className==='study-card')[0];assert.ok(prompt,mode);
    assert.doesNotMatch(root.textContent,/undefined/);
    if(mode==='hands-free'){
      button(root,'Start').onclick();assert.equal(spoken.at(-1).text,card.front);
      button(root,'Pause').onclick();button(root,'Resume').onclick();button(root,'Stop').onclick();session.dispose();continue;
    }
    if(['reverse','typing','articles','cloze'].includes(mode)){
      const previous=spoken.length;
      handlers.get('keydown')({key:'a',target:new Element(),preventDefault(){}});
      assert.equal(spoken.length,previous,'hidden answer must not play in '+mode);
      assert.ok(!prompt.textContent.includes(card.front));
    }
    if(['listening','dictation'].includes(mode)){
      assert.ok(!prompt.textContent.includes(card.front));assert.equal(button(root,'Show answer').disabled,true);
      const playing=button(root,'Play / replay (A)').onclick();
      assert.equal(spoken.at(-1).text,mode==='dictation'?card.example:card.front);spoken.at(-1).onend();await playing;await tick();
      assert.equal(button(root,'Show answer').disabled,false);
    }
    if(mode==='articles')button(root,'die').onclick();
    else if(['typing','dictation','cloze'].includes(mode)){
      const form=nodes(root,node=>node.tagName==='FORM')[0];
      const input=nodes(form,node=>['INPUT','TEXTAREA'].includes(node.tagName))[0];
      input.value=mode==='dictation'?card.example:mode==='cloze'?'Rechnung':card.front;form.requestSubmit();
    } else button(root,'Show answer').onclick();
    assert.match(root.textContent,/the bill/);assert.match(root.textContent,/<img src=x onerror=alert\(1\)>/);
    const translation=['flashcards','listening'].includes(mode);
    await checkSpeech(root,'Pronounce answer',translation?card.back:['shadowing','dictation'].includes(mode)?card.example:card.front,translation?'en-US':'de-DE');
    const advance=button(root,'Next · correct')??button(root,'Got it · next (Enter)')??button(root,'Completed practice · next (Enter)');assert.ok(advance,mode);advance.onclick();
    assert.match(root.textContent,/Practice complete/);
    session.dispose();assert.equal(handlers.has('keydown'),false);await tick();
  }
  {
    const root=new Element(),session=startPractice(root,[card,{...card,id:'second',front:'zweite Frage'}],{mode:'flashcards'},()=>{});
    button(root,'Show answer').onclick();
    const {hasPendingPractice}=await import('../src/frontend/scripts/practice/tracking.js');assert.equal(hasPendingPractice(),true);
    const next=button(root,'Got it · next (Enter)');next.onclick();next.onclick();
    assert.match(root.textContent,/zweite Frage/);assert.doesNotMatch(root.textContent,/Practice complete/);
    await tick();assert.equal(hasPendingPractice(),false);session.dispose();
  }
  await tick();const attempts=requests.filter(item=>item.path.endsWith('/attempts'));assert.ok(attempts.length>=8);assert.ok(attempts.some(item=>item.body.outcome==='completed_exposure'));assert.ok(attempts.every(item=>!Object.hasOwn(item.body,'typed_answer')));
});
