// Runs unscheduled exercises and saves metadata independently of scheduled reviews.
import { createPracticeTracker,practiceSaveStatus } from './tracking.js';
import { element,button,link } from '../components/elements.js';
import { speech } from '../audio/speech.js';
import { createRecording } from '../audio/recording.js';
import { createHandsFree } from '../audio/hands-free.js';
import { deviceSettings } from '../utils/device-settings.js';
import { evaluateAnswer } from './answers.js';
import { modeNames,germanNoun,cloze } from '../../../shared/practice.mjs';

const details=[['back','Translation'],['example','Example'],['example_translation','Example translation'],['note','Note']];
export function renderDetails(card,root,{front=false,play}={}) {
  if(front) root.append(element('h2',card.front,'card-text'));
  for(const [key,title] of details) if(card[key]?.trim()) {
    const field=element('div',undefined,'study-answer-field');field.dataset.field=key;
    const value=element('p',card[key],'study-answer-value card-text');value.lang=['back','example_translation'].includes(key)?card.target_lang:card.source_lang;
    field.append(element('span',title,'study-answer-label'),value);
    if(play&&key!=='note')field.append(button('Play '+title.toLowerCase(),()=>play(false,key),'field-audio'));
    root.append(field);
  }
}
export function startPractice(root,selection,options,onExit) {
  let cards=[...selection],index=0,revealed=false,heard=false,submitted=false,stopped=false,token=0;
  let tracker=createPracticeTracker(selection,options),questionNo=0,questionStarted=Date.now(),recorded=false,hintUsed=false,automatic=null,saveStatus;
  const completedExposure=new Set();
  let results=[],missed=[],input,feedback,reveal,check,next,status,answer,recorder,handsFree,recordPlayer;
  const started=Date.now(),mode=options.mode;
  function cleanup() {token++;speech().stop();recorder?.dispose();recorder=null;if(recordPlayer){recordPlayer.pause();recordPlayer.removeAttribute('src');}handsFree?.dispose();handsFree=null;}
  const sentence=['dictation','shadowing'].includes(mode)||(mode==='listening'&&options.listening==='example');
  const promptField=sentence?'example':'front';
  const answerField=mode==='flashcards'?'back':mode==='listening'?(sentence?'example_translation':'back'):promptField;
  async function play(slow=false,field=promptField) {
    const card=cards[index];if(!card||stopped||recorder?.recording)return;
    recordPlayer?.pause();
    const current=token,settings=deviceSettings();
    const language=['back','example_translation'].includes(field)?card.target_lang:card.source_lang;
    const text=card[field];
    if(mode==='hands-free'){handsFree?.replay();return;}
    status.textContent='Playing…';
    const result=await speech().speak(text,language,{speed:slow?settings.slowSpeed:settings.speed,preferred:settings.voices[language]});
    if(current!==token||stopped||result.status==='cancelled')return;
    heard=result.status==='ended'||heard;
    status.textContent=result.status==='ended'?'Listen again, or continue when ready.':result.message??'Playback stopped.';
    if(reveal&&['listening','dictation'].includes(mode)) reveal.disabled=!heard;
    if(check&&mode==='dictation') check.disabled=!heard;
  }
  function saveQuestion(outcome,assessment,overridden=false,card=cards[index]) {
    if(recorded||!card)return true;
    const saved=tracker.record({card_id:card.id,card_revision:card.revision,question_no:questionNo,outcome,assessment,
      category:automatic?.category??(outcome==='self_missed'?'self_reported':'none'),
      automatic_outcome:automatic?.automatic_outcome??null,duration_ms:Math.min(3600000,Math.max(0,Date.now()-questionStarted)),
      revealed,hint_used:hintUsed,overridden});
    if(saved)recorded=true;
    return saved;
  }
  function recordCurrent() {
    if(mode==='hands-free'||recorded||index>=cards.length)return true;
    if(automatic)return saveQuestion(automatic.automatic_outcome,'automatic');
    return saveQuestion(revealed?'revealed_no_assessment':'skipped','none');
  }
  function advance(known,options){const question=questionNo,visit=token;return ()=>{if(!stopped&&question===questionNo&&visit===token)mark(known,options);};}
  function mark(known,{skip=false,exposure=false}={}) {
    if(exposure&&mode==='listening'&&!heard){status.textContent='Complete playback before marking this as exposure.';return;}
    let outcome=known?'self_known':'self_missed',assessment='self',overridden=false;
    if(skip){outcome='skipped';assessment='none';}
    else if(mode==='shadowing'||exposure){outcome='completed_exposure';assessment='none';}
    else if(automatic){
      overridden=known!==automatic.correct;
      if(!overridden){outcome=automatic.automatic_outcome;assessment='automatic';}
    }
    if(!saveQuestion(outcome,assessment,overridden))return;
    results.push({card:cards[index].id,known,exposure:mode==='shadowing'||exposure,automatic:automatic?.automatic_outcome,overridden});if(!known&&!skip)missed.push(cards[index]);
    index++;render();
  }
  function exit(){
    if(stopped)return;
    if(!recordCurrent()||!tracker.finish('abandoned'))return;
    dispose();onExit();
  }
  function solution() {
    if(revealed)return;
    tracker.pending(true);revealed=true;reveal&&(reveal.hidden=true);answer.hidden=false;
    if(cards[index][answerField]?.trim()) answer.append(button('Pronounce answer',()=>play(false,answerField)));
    renderDetails(cards[index],answer,{front:['reverse','typing','articles','listening','dictation','cloze'].includes(mode),play});
    if(next) next.hidden=false;
  }
  function evaluate(value,expected) {
    submitted=true;
    const result=evaluateAnswer(value,expected,{ignorePunctuation:options.ignorePunctuation,language:cards[index].source_lang});
    automatic=result;
    feedback.replaceChildren(element('strong',result.label));
    feedback.className='answer-feedback '+(result.correct?'success':'');
    for(const change of result.changes) {
      const row=element('p');row.append(element('span',change.kind+': '));
      if(change.actual) {const removed=element('del',change.actual);row.append(removed,document.createTextNode(' → '));}
      if(change.characters) {
        row.append(document.createTextNode(change.characters.prefix),element('mark',change.characters.expected),document.createTextNode(change.characters.suffix));
      } else row.append(element('mark',change.expected||'(remove this word)'));
      feedback.append(row);
    }
    feedback.append(element('p','Stored answer: '+expected));
    if(!result.correct) feedback.append(element('p','A valid alternative may not be stored on this card. Use your own assessment.','small'));
    solution();
    const actions=element('div',undefined,'actions');
    actions.append(button(result.correct?'Next · correct':'Count as known',advance(true),'primary'),button('Practice again later',advance(false)),button('Retry this question',()=>{if(recordCurrent())render();}));
    feedback.append(actions);check&&(check.disabled=true);next.hidden=true;
    feedback.focus();
  }
  function audioControls(container) {
    const actions=element('div',undefined,'actions');
    actions.append(button('Play / replay (A)',()=>play()),button('Slow',()=>play(true)),button('Stop audio',()=>speech().stop()));container.append(actions);
  }
  function recordControls(container) {
    const section=element('section',undefined,'recording-controls');section.append(element('h3','Listen to yourself'),element('p','Optional · up to 30 seconds · kept only in this tab.','small'));
    const state=element('p');state.setAttribute('role','status');
    const start=button('Record',()=>{speech().stop();recordPlayer.pause();void recorder.start();}),stop=button('Stop recording',()=>recorder.stop()),remove=button('Delete recording',()=>{recordPlayer.pause();recordPlayer.removeAttribute('src');recorder.dispose();});
    recordPlayer=element('audio');recordPlayer.controls=true;recordPlayer.hidden=true;recordPlayer.setAttribute('aria-label','Play your temporary recording');recordPlayer.onplay=()=>speech().stop();
    stop.hidden=remove.hidden=true;
    recorder=createRecording({onChange:update=>{
      state.textContent=update.message??(update.state==='ready'?'Recording ready. Play it back, or delete it.':'');
      start.disabled=['recording','requesting'].includes(update.state);stop.hidden=update.state!=='recording';
      remove.hidden=update.state!=='ready';recordPlayer.hidden=update.state!=='ready';
      if(update.url)recordPlayer.src=update.url;
    }});
    const actions=element('div',undefined,'actions');actions.append(start,stop,remove);section.append(actions,state,recordPlayer);container.append(section);
  }
  function renderHandsFree() {
    const cardBox=element('div',undefined,'study-card'),position=element('p');
    const controls=element('div',undefined,'actions');
    status=element('p');status.setAttribute('role','status');
    handsFree=createHandsFree({audio:speech(),onCardComplete:(card)=>{
      if(completedExposure.has(card.id))return true;
      questionNo++;recorded=false;
      if(!saveQuestion('completed_exposure','none',false,card))return false;completedExposure.add(card.id);return true;
    },onChange:update=>{
      if(update.state==='complete')tracker.finish();
      const card=cards[Math.min(update.index,cards.length-1)];
      cardBox.replaceChildren(element('p',card.deck_name,'eyebrow'),element('h2',card.front,'card-text'),element('p',card.back,'card-text'));
      position.textContent=(Math.min(update.index+1,cards.length))+' / '+cards.length;
      status.textContent=update.message??({playing:'Playing locally',paused:'Paused. Resume repeats this card.',stopped:'Stopped. Start when ready.',complete:'Session complete. No schedules changed.'}[update.state]);
    }});
    for(const [label,action] of [['Start',()=>handsFree.start(cards,{...deviceSettings(),...options})],['Pause',()=>handsFree.pause()],['Resume',()=>handsFree.resume()],['Previous',()=>handsFree.previous()],['Next',()=>handsFree.next()],['Replay',()=>handsFree.replay()],['Stop',()=>handsFree.stop()]]) controls.append(button(label,action));
    root.append(position,cardBox,controls,status,element('p','Keep Ulang visible. iOS may suspend audio when the screen locks or the app goes into the background. Use Resume to continue.','small'));
    cardBox.append(element('h2','Your words, at your pace.'),element('p','Press Start to begin local playback.'));
  }
  function render() {
    cleanup();saveStatus?.dispose();revealed=false;heard=false;submitted=false;recorded=false;hintUsed=false;automatic=null;questionStarted=Date.now();input=feedback=reveal=check=next=null;
    root.replaceChildren();
    const heading=element('div',undefined,'bar');heading.append(element('div',undefined),button('Exit practice',exit));
    heading.firstChild.append(element('p','UNSCHEDULED PRACTICE','eyebrow'),element('h1',modeNames[mode]));root.append(heading);saveStatus=practiceSaveStatus();root.append(saveStatus.element);
    if(index>=cards.length) {summary();return;}
    if(mode==='hands-free') {renderHandsFree();return;}
    questionNo++;
    const card=cards[index],current=element('p',card.deck_name+' · '+(index+1)+' / '+cards.length,'practice-position');root.append(current);
    const progress=element('progress');progress.max=cards.length;progress.value=index;progress.setAttribute('aria-label','Practice session progress');root.append(progress);
    const prompt=element('section',undefined,'study-card');
    let text=card.front;
    if(['reverse','typing'].includes(mode))text=card.back;
    if(mode==='articles')text='___ '+germanNoun(card).noun;
    if(['listening','dictation'].includes(mode))text=mode==='dictation'?'Listen. Then write what you hear.':'Listen first. Let the words come to you.';
    if(mode==='cloze')text=cloze(card).prompt;
    if(mode==='shadowing')text=card.example;
    const vocabulary=element('h2',text,'card-text');vocabulary.lang=['reverse','typing'].includes(mode)?card.target_lang:card.source_lang;
    prompt.append(vocabulary);root.append(prompt);
    status=element('p',undefined,'small');status.setAttribute('role','status');root.append(status);
    answer=element('section',undefined,'practice-answer');answer.hidden=true;
    feedback=element('div',undefined,'answer-feedback');feedback.setAttribute('role','status');feedback.tabIndex=-1;
    next=element('div',undefined,'actions');next.hidden=true;next.append(button('Got it · next (Enter)',advance(true),'primary'),button('Missed · repeat later',advance(false)));
    if(mode==='shadowing')next.replaceChildren(button('Completed practice · next (Enter)',advance(true),'primary'));
    reveal=button('Show answer',solution,'primary');
    if(['listening','dictation'].includes(mode))reveal.disabled=true;
    if(['listening','dictation','shadowing','flashcards'].includes(mode)) audioControls(root);
    if(['typing','dictation','cloze'].includes(mode)) {
      const form=element('form'),label=element('label',mode==='dictation'?'What did you hear?':'Your answer');
      input=element(mode==='dictation'?'textarea':'input');input.autocomplete='off';input.spellcheck=false;input.setAttribute('autocapitalize','none');input.maxLength=4000;label.append(input);
      check=element('button','Check answer','primary');check.type='submit';if(mode==='dictation')check.disabled=true;
      form.onsubmit=event=>{event.preventDefault();if(!submitted&&!check.disabled)evaluate(input.value,mode==='dictation'?card.example:mode==='cloze'?cloze(card).answer:card.front);};
      input.onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();form.requestSubmit();}};
      const actions=element('div',undefined,'actions');actions.append(check,reveal,button('Skip',advance(false,{skip:true})));
      form.append(label,actions);
      if(mode==='cloze') form.append(button('Hint',()=>{hintUsed=true;status.textContent='Starts with “'+[...cloze(card).answer][0]+'” · '+cloze(card).answer.split(' ').length+' word(s).';}));
      root.append(form);input.focus();
    } else if(mode==='articles') {
      const actions=element('div',undefined,'article-options');
      for(const article of ['der','die','das'])actions.append(button(article,()=>{if(!submitted){const noun=germanNoun(card);evaluate(article+' '+noun.noun,noun.article+' '+noun.noun);}}));
      root.append(actions);
    } else {
      if(mode==='listening') {
        const label=element('label','Optional: type the meaning'),translation=element('input');translation.autocomplete='off';label.append(translation);root.append(label);
      }
      if(mode==='shadowing') {root.append(element('p',card.example_translation??'','section-copy'));recordControls(root);}
      root.append(reveal);
      if(mode==='listening')root.append(button('Skip question',advance(false,{skip:true})),button('Listened only · next',advance(true,{exposure:true})));
    }
    root.append(feedback,answer,next);
    if(!['listening','dictation','typing','reverse','cloze','articles'].includes(mode)&&deviceSettings().autoSpeak) void play();
  }
  function restart(){tracker=createPracticeTracker(cards,options);questionNo=0;index=0;results=[];missed=[];completedExposure.clear();render();}
  function summary() {
    tracker.finish();
    const unique=new Set(results.map(result=>result.card)).size,known=results.filter(result=>result.known).length;
    const panel=element('section',undefined,'panel');panel.append(element('h2','Practice complete.'),element('p',unique+' unique cards · '+results.length+' attempts'+(mode==='shadowing'?' · completed exposures': ' · '+known+' marked known · '+missed.length+' to revisit')),element('p','Practice time: '+Math.max(1,Math.round((Date.now()-started)/60000))+' min. Your review schedule has not changed.'));
    if(['typing','dictation','articles','cloze'].includes(mode))panel.append(element('p','Final automatic checks: '+results.filter(item=>item.automatic==='correct').length+' matched · '+results.filter(item=>item.automatic&&item.automatic!=='correct').length+' need attention · '+results.filter(item=>item.overridden).length+' learner overrides. Retries are available separately in practice history.','small'));
    if(missed.length) {
      const list=element('ul');for(const card of missed)list.append(element('li',card.front+' — '+card.back));panel.append(list,button('Repeat missed cards',()=>{cards=[...new Map(missed.map(card=>[card.id,card])).values()];restart();},'primary'));
    }
    const actions=element('div',undefined,'actions');actions.append(button('Restart session',restart),button('Shuffle and restart',()=>{for(let i=cards.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];}restart();}),button('Choose another mode',exit),link('Return home','/','button-link'));panel.append(actions);root.append(panel);
  }
  function keydown(event) {
    if(stopped||event.repeat||event.ctrlKey||event.metaKey||event.altKey||document.querySelector('dialog[open]')||event.target.closest('input,textarea,select,[contenteditable],button,a'))return;
    if(event.key.toLowerCase()==='a'&&mode==='hands-free') {event.preventDefault();handsFree?.replay();}
    else if(event.key.toLowerCase()==='a'&&(revealed||['flashcards','listening','dictation','shadowing'].includes(mode))) {event.preventDefault();void play();}
    else if(event.key===' '&&reveal&&!reveal.hidden&&!reveal.disabled){event.preventDefault();solution();}
    else if(event.key==='Enter'&&revealed&&next&&!next.hidden){event.preventDefault();mark(true);}
  }
  function pauseMedia(){speech().stop();recorder?.dispose();recordPlayer?.pause();recordPlayer?.removeAttribute('src');handsFree?.pause();}
  function visibility() {if(document.hidden)pauseMedia();}
  function dispose() {if(stopped)return;recordCurrent();tracker.finish('abandoned');stopped=true;saveStatus?.dispose();cleanup();document.removeEventListener('keydown',keydown);document.removeEventListener('visibilitychange',visibility);}
  document.addEventListener('keydown',keydown);document.addEventListener('visibilitychange',visibility);
  render();return {dispose,pauseMedia};
}
