// Chooses eligible vocabulary and opens a separate, unscheduled skill session.
import { api } from '../api.js';
import { library } from '../library-state.js';
import { $,announce } from '../utils/dom.js';
import { element,button,link,icon } from '../components/elements.js';
import { modeNames } from '../../../shared/practice.mjs';
import { speech,voiceHelp } from '../audio/speech.js';
import { deviceSettings } from '../utils/device-settings.js';
import { startPractice } from '../practice/session.js';
const descriptions={flashcards:'Recognize a word, reveal its meaning.',reverse:'See the meaning. Recall the original word.',typing:'Write the word from its translation.',articles:'Find der, die or das for German nouns.',listening:'Hear a word or sentence before you see it.',dictation:'Listen closely. Write the whole sentence.',cloze:'Find the missing word in a real example.',shadowing:'Listen, repeat, and optionally record yourself.','hands-free':'Let your vocabulary play at your pace.'};
let session,unsubscribe,version=0;
export function pausePractice(){session?.pauseMedia();}
export function leavePractice(){document.body?.classList.remove('focused-session');version++;session?.dispose();session=null;unsubscribe?.();unsubscribe=null;}
export async function renderPractice(route={}) {
  leavePractice();
  const requestVersion=version;
  const root=$('practice-page'),prefs=await api('preferences');if(requestVersion!==version)return;root.replaceChildren();
  root.append(element('h1','Practice'),element('p','Choose a skill to practice without changing your review schedule.','intro'));
  root.append(link('Go to scheduled review (SRS) →',route.deck?'/study?deck='+encodeURIComponent(route.deck):'/study','text-link'));
  let mode=Object.hasOwn(modeNames,route.mode)?route.mode:prefs.practice_mode;
  const choices=new Map();
  const groups=[['Recall',['flashcards','reverse','typing']],['Grammar and context',['articles','cloze']],['Listening and speaking',['listening','dictation','shadowing','hands-free']]];
  const symbols={flashcards:'decks',reverse:'reverse',typing:'typing',articles:'context',cloze:'context',listening:'audio',dictation:'typing',shadowing:'microphone','hands-free':'audio'};
  const eligibility={flashcards:'Cards with a front and translation',reverse:'Cards with a front and translation',typing:'Cards with a front and translation',articles:'German article + a single noun',cloze:'Exact vocabulary in an example',listening:'Local voice required',dictation:'Example + local voice required',shadowing:'Example required · recording optional','hands-free':'Local voices for selected fields'};
  for(const [category,keys] of groups) {
    root.append(element('h2',category,'mode-category'));
    const modes=element('div',undefined,'mode-grid');modes.setAttribute('role','group');modes.setAttribute('aria-label',category+' practice modes');
    for(const key of keys) {
      const choice=button('',()=>{mode=key;void update();},'mode-choice');
      choice.append(icon(symbols[key]),element('strong',modeNames[key]),element('span',descriptions[key]),element('span',eligibility[key],'mode-eligibility'));
      choices.set(key,choice);modes.append(choice);
    }
    root.append(modes);
  }
  const config=element('section',undefined,'panel practice-config');config.append(element('h2','Session settings'));
  const scope=element('details'),summary=element('summary','Decks · all by default');scope.append(summary);
  const deckChecks=[];
  const all=button('Use all decks',()=>{deckChecks.forEach(input=>input.checked=false);void update();});scope.append(all);
  for(const deck of library.decks) {
    const label=element('label',undefined,'check-row'),input=element('input');input.type='checkbox';input.value=deck.id;input.checked=route.deck===deck.id;input.onchange=()=>void update();label.append(input,deck.name);deckChecks.push(input);scope.append(label);
  }
  const difficultLabel=element('label',undefined,'check-row'),difficult=element('input');difficult.type='checkbox';difficult.checked=Boolean(route.difficult);difficult.onchange=()=>void update();difficultLabel.append(difficult,'Focus on difficult words');
  const controls=element('div',undefined,'form-grid'),sizeLabel=element('label','Session size'),size=element('input');Object.assign(size,{type:'number',min:1,max:100,step:1,value:prefs.practice_size,required:true});size.onchange=()=>void update();sizeLabel.append(size);
  const orderLabel=element('label','Order'),order=element('select');order.append(new Option('Randomized','random'),new Option('Original order','original'));order.value=prefs.practice_order;order.onchange=()=>void update();orderLabel.append(order);controls.append(sizeLabel,orderLabel);
  const options=element('div',undefined,'practice-options');
  const listeningLabel=element('label','Listen to'),listening=element('select');listening.append(new Option('Vocabulary','vocabulary'),new Option('Example sentences','example'));listening.onchange=()=>void update();listeningLabel.append(listening);
  const punctuationLabel=element('label',undefined,'check-row'),punctuation=element('input');punctuation.type='checkbox';punctuationLabel.append(punctuation,'Ignore punctuation when comparing answers');
  const handsOptions=element('div',undefined,'form-grid'),hands={};
  for(const [key,label,value,min,max] of [['pause','Pause after vocabulary (seconds)',deviceSettings().pause,1,10],['repeat','Repeats per card',1,1,3]]) {
    const wrap=element('label',label),input=element('input');Object.assign(input,{type:'number',min,max,step:1,value,required:true});hands[key]=input;wrap.append(input);handsOptions.append(wrap);
  }
  const speedLabel=element('label','Speech speed'),speed=element('select');for(const value of [0.6,0.75,1,1.25])speed.append(new Option(value+'×',value));speed.value=deviceSettings().speed;hands.speed=speed;speedLabel.append(speed);handsOptions.append(speedLabel);
  for(const [key,label] of [['vocabulary','Play vocabulary'],['translation','Play translation'],['example','Play example when present']]) {
    const wrap=element('label',undefined,'check-row'),input=element('input');input.type='checkbox';input.checked=true;input.onchange=()=>void update();hands[key]=input;wrap.append(input,label);handsOptions.append(wrap);
  }
  options.append(listeningLabel,punctuationLabel,handsOptions);
  const status=element('p',undefined,'practice-eligibility');status.setAttribute('role','status');
  const guidance=element('p',undefined,'small'),start=button('Start practice',()=>{},'primary');start.disabled=true;
  config.append(scope,difficultLabel,controls,options,status,guidance,start);root.append(config);
  const collection=element('section',undefined,'section-block');root.append(collection);
  let updateId=0;
  async function update() {
    const id=++updateId;start.disabled=true;status.textContent='Checking eligible cards…';collection.replaceChildren();guidance.replaceChildren();
    for(const [key,choice] of choices) choice.setAttribute('aria-pressed',String(key===mode));
    listeningLabel.hidden=mode!=='listening';punctuationLabel.hidden=!['typing','dictation','cloze'].includes(mode);handsOptions.hidden=mode!=='hands-free';
    if(!size.checkValidity()){status.textContent='Choose a session size from 1 to 100.';return;}
    const params=new URLSearchParams({mode,size:size.value,order:order.value,difficult:String(difficult.checked),listening:listening.value});
    for(const input of deckChecks) if(input.checked)params.append('deck',input.value);
    const selected=deckChecks.filter(input=>input.checked).length;summary.textContent='Decks · '+(selected?selected+' selected':'all decks');
    if(mode==='hands-free') {
      if(!['vocabulary','translation','example'].some(key=>hands[key].checked)){status.textContent='Enable a playback field.';return;}
      for(const field of ['vocabulary','translation','example'])params.set('play_'+field,String(hands[field].checked));
    }
    const audioMode=['listening','dictation','hands-free'].includes(mode);
    if(mode==='shadowing')guidance.append(document.createTextNode('A local voice is needed for model pronunciation. You can still read and repeat aloud if unavailable. '+voiceHelp));
    if(audioMode) {
      const available=['de','en','id'].filter(code=>speech().voiceFor(code));
      for(const code of available.length?available:['none'])params.append('local_lang',code);
      guidance.append(document.createTextNode('Only cards with compatible local voices are included. '+voiceHelp+' '),link('Audio settings','/settings','text-link'));
    }
    try {
      const result=await api('practice?'+params);if(id!==updateId||version!==requestVersion)return;
      status.textContent=result.total+' eligible '+(result.total===1?'card':'cards')+' · '+result.cards.length+' in this session';
      if(!result.total) {
        status.textContent='No eligible cards for this selection.';
        guidance.append(document.createTextNode(' '+({articles:'Use German cards containing an article and one capitalized noun, such as “die Rechnung”.',cloze:'Add examples containing the exact vocabulary, including its original spelling and case.',dictation:'Add example sentences and enable a local voice.',shadowing:'Add example sentences and enable a local voice.'}[mode]??'Choose more decks or turn off the difficult words filter.')));
        return;
      }
      start.textContent='Start '+modeNames[mode];start.disabled=false;
      function begin(cards) {
        if(start.disabled)return;
        if(mode==='hands-free'&&(!hands.pause.checkValidity()||!hands.repeat.checkValidity()||!['vocabulary','translation','example'].some(key=>hands[key].checked))) {
          status.textContent='Choose a pause of 1–10 seconds, 1–3 repeats and at least one playback field.';return;
        }
        unsubscribe?.();unsubscribe=null;version++;start.disabled=true;
        document.body.classList.add('focused-session');
        const playbackOptions=Object.fromEntries(Object.entries(hands).map(([key,input])=>[key,input.type==='checkbox'?input.checked:Number(input.value)]));
        session=startPractice(root,cards,{mode,listening:listening.value,ignorePunctuation:punctuation.checked,...playbackOptions},()=>void renderPractice({...route,mode}));
      }
      start.onclick=()=>begin(result.cards);
      if(difficult.checked) {
        collection.append(element('h2','Words to revisit'),element('p','Last five scheduled reviews within 30 days: Again counts 3, Hard counts 1. Two latest Good/Easy ratings clear a word from this collection.','section-copy'));
        const list=element('ul',undefined,'difficult-list');
        for(const card of result.cards) {
          const item=element('li');item.append(element('strong',card.front),element('p',card.back+' · '+card.deck_name),element('span',card.again_count+' Again · '+card.hard_count+' Hard in recent reviews','small'),button('Practice this word',()=>begin([card])));list.append(item);
        }
        collection.append(list);
      }
    } catch(error) {if(id===updateId){status.textContent=error.message;guidance.append(button('Retry',()=>void update()));}}
  }
  unsubscribe=speech().subscribe(()=>void update());await update();announce('');
}
