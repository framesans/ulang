// Runs scheduled reviews and a separate, unscheduled practice session.
import { api } from '../api.js';
import { currentCards, library } from '../library-state.js';
import { $, announce } from '../utils/dom.js';
import { studyDayQuery, studyTimezone } from '../utils/study-day.js';
import { speech } from '../audio/speech.js';
import { deviceSettings } from '../utils/device-settings.js';
import { element,link,button } from '../components/elements.js';
import { openCard } from './cards.js';
import { languagePair } from './home.js';
import { observedTiming } from './home.js';
import { pageUrl } from '../utils/urls.js';

const answerFields = [
  ['back', 'Translation'],
  ['example', 'Example'],
  ['example_translation', 'Example translation'],
  ['note', 'Note'],
];
const ratings = ['again', 'hard', 'good', 'easy'];
let queue = [];
let index = 0;
let nextDueAt = null;
let remainingCount=0;
let practicing = false;
let saving = false;
let pending = null;
let lastReview = null;
let stale = false;
let nextTimer;
let allDecks=false,sessionKey=null,events=[],shownAt=0,hiddenAt=0,go,loadVersion=0,editingCard=false;
const queuePath=()=>allDecks?'study':'decks/'+encodeURIComponent(sessionKey)+'/study';
export const hasPendingReview=()=>Boolean(pending)||saving;
export function leaveStudy(){loadVersion++;clearTimeout(nextTimer);speech().stop();}


export async function startStudy(deck,{all=false,newSession=false}={}) {
  const key=all?'all':deck?.id;
  if(pending||saving) return;
  const version=++loadVersion;
  if(key!==sessionKey||newSession) {events=[];lastReview=null;}
  allDecks=all;
  $('study-deck').textContent = all ? 'All decks' : deck?.name ?? '';
  library.selected = deck?.id ?? null;
  if (!deck && !all) {
    announce('This deck is unavailable.');
    return;
  }

  const session = await api((all?'study':'decks/'+encodeURIComponent(key)+'/study')+studyDayQuery());
  if(version!==loadVersion)return;
  sessionKey=key;
  queue = session.cards;
  remainingCount=session.available_count??queue.length;
  pending = null;
  stale = false;
  nextDueAt = session.next_due_at;
  index = 0;
  practicing = false;
  $('study-page').hidden = false;
  announce('');
  showStudyCard();
}

function showStudyCard() {
  clearTimeout(nextTimer);
  const card = queue[index];
  speech().stop();shownAt=Date.now();
  $('study-edit').hidden=$('study-audio').hidden=$('study-slow').hidden=$('study-stop').hidden=!card;
  $('study-language').textContent=card?languagePair(card):'';
  $('prompt').lang=card?.source_lang??'';
  $('study-edit').disabled=Boolean(pending)||saving;
  $('study-progress').max=Math.max(1,events.length+remainingCount);
  $('study-progress').value=events.length;
  if(card) $('study-deck').textContent=card.deck_name??library.decks.find(deck=>deck.id===card.deck_id)?.name??'';
  if (practicing) {
    $('position').textContent = card
      ? 'Card ' + (index + 1) + ' of ' + queue.length
      : 'Session complete. You reviewed ' + queue.length + ' cards.';
  } else {
    $('position').textContent = card ? remainingCount + ' left' : nextDueAt === null ? 'All done for today' : 'You’re caught up for now';
  }
  $('study-card').hidden = !card;
  $('retry-review').hidden = !pending;
  $('undo-review').hidden = !lastReview || practicing;
  $('refresh-study').hidden = !stale;
  $('study-complete').hidden = practicing || Boolean(card);
  if (!$('study-complete').hidden) {
    $('practice').hidden = !library.decks.some(deck=>(allDecks||deck.id===sessionKey)&&(deck.card_count??currentCards().length)>0);
    updateNextDue();
    renderSummary();

  }
  $('prompt').textContent = card?.front ?? '';
  $('answer').textContent = '';
  $('answer').hidden = $('next').hidden = $('study-ratings').hidden = true;
  $('reveal').hidden = !card;
  $('study-edit').disabled=Boolean(pending)||stale;
  for (const value of ratings) $('rate-'+value).disabled=Boolean(pending)||stale;
  $('shuffle').hidden = !practicing;
  $(card ? 'reveal' : practicing ? 'shuffle' : 'position').focus();
  if(card&&deviceSettings().autoSpeak) void playCard();
}

function updateNextDue() {
  const remaining = nextDueAt === null ? null : Math.max(0,Math.ceil((nextDueAt-Date.now())/60000));
  $('study-next-due').textContent = remaining === null ? '' : remaining === 0
    ? 'A review is available. Refresh reviews.'
    : 'Next review in '+remaining+' minutes ('+new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(nextDueAt)+').';
  if (remaining > 0) nextTimer=setTimeout(updateNextDue, Math.min(60000,nextDueAt-Date.now()));
}

function revealAnswer() {
  const card = queue[index];
  if (!card || $('reveal').hidden) return;
  const answer = $('answer');
  answer.hidden = false;
  answer.textContent = '';
  for (const [field, title] of answerFields) {
    if (!card[field]?.trim()) continue;
    const detail = document.createElement('div');
    detail.className = 'study-answer-field';
    detail.dataset.field = field;
    const label = document.createElement('span');
    label.className = 'study-answer-label';
    label.textContent = title;
    const value = document.createElement('p');
    value.className = 'study-answer-value';
    value.textContent = card[field];
    value.lang=['back','example_translation'].includes(field)?card.target_lang:field==='example'?card.source_lang:'';
    detail.append(label, value);
    if(field!=='note') {
      detail.append(button(field==='back'?'Pronounce answer':'Play '+title.toLowerCase(),()=>playCard(field),'field-audio'));
    }
    answer.append(detail);
  }
  $('reveal').hidden = true;
  if (practicing) {
    $('next').hidden = false;
    $('next').focus();
  } else {
    for (const rating of ratings) $('interval-' + rating).textContent = card.previewIntervals[rating];
    $('study-ratings').hidden = false;
    $('rate-again').focus();
  }
}

async function refreshSession() {
  if (pending || saving) return;
  try { await startStudy(library.decks.find(deck=>deck.id===sessionKey),{all:allDecks}); }
  catch (error) { announce(error.message); }
}

async function sendRating(rating) {
  const card = queue[index];
  if (!card || practicing || saving || stale || $('study-ratings').hidden) return;
  if (!pending) pending = {
    operation_id:crypto.randomUUID(),expected_revision:card.revision,rating,time_zone:studyTimezone(),
  };
  if (pending.rating !== rating) return;
  saving=true;
  $('study-edit').disabled=true;
  for (const value of ratings) $('rate-'+value).disabled=true;
  $('retry-review').hidden=true;
  $('undo-review').hidden=true;
  announce('Saving review…');
  try {
    const updated=await api('cards/'+encodeURIComponent(card.id)+'/review',pending);
    lastReview=pending.operation_id;
    events.push({operation:lastReview,card:card.id,rating:pending.rating,newCard:card.due_at===null,seconds:Math.min(600,Math.max(0,(Date.now()-shownAt)/1000))});
    pending=null;
    queue.shift();
    remainingCount=Math.max(0,remainingCount-1);
    nextDueAt=Math.min(nextDueAt ?? Infinity,updated.due_at);
    if (!queue.length || (queue[0].due_at===null && nextDueAt<=Date.now())) {
      try {
        const session=await api(queuePath()+studyDayQuery());
        queue=session.cards;remainingCount=session.available_count??queue.length;nextDueAt=session.next_due_at;
      } catch { /* The saved review is confirmed; refresh remains available. */ }
    }
    announce('Review saved.');
    showStudyCard();
  } catch(error) {
    if (error.code!=='identity_changed' && [400,404,409].includes(error.status)) {
      pending=null; stale=true;
      $('refresh-study').hidden=false;
      announce(error.message);
    } else {
      $('retry-review').hidden=false;
      announce(error.message+' The rating is pending. Retry the same review.');
    }
  } finally {
    saving=false;
    $('study-edit').disabled=Boolean(pending)||stale;
    for (const value of ratings) $('rate-'+value).disabled=Boolean(pending)||stale;
    $('undo-review').hidden=!lastReview || Boolean(pending) || stale;
  }
}

async function undo() {
  if (!lastReview || saving || pending || practicing) return;
  saving=true;
  $('undo-review').disabled=true;
  try {
    const restored=await api('reviews/undo',{operation_id:lastReview});
    events=events.filter(event=>event.operation!==lastReview);
    lastReview=null;
    queue=queue.filter(card=>card.id!==restored.id);
    queue.unshift(restored);
    remainingCount++;
    announce('Review undone.');
    showStudyCard();
  } catch(error) {
    if(error.code==='already_undone') events=events.filter(event=>event.operation!==lastReview);
    if (error.code==='already_undone' || error.code==='stale_review') {
      lastReview=null; $('undo-review').hidden=true;
      $('refresh-study').hidden=false;
    }
    announce(error.message);
  } finally {
    saving=false; $('undo-review').disabled=false;
  }
}

export function connectStudy({navigate}={}) {
  go=navigate;
  $('study').onclick = () => {
    if(go) void go(pageUrl('study',library.selected));
    else location.assign(pageUrl('study', library.selected));
  };
  $('reveal').onclick = revealAnswer;
  $('resume-study').onclick = refreshSession;
  $('refresh-study').onclick = refreshSession;
  $('retry-review').onclick = () => { if (pending) void sendRating(pending.rating); };
  $('undo-review').onclick = undo;
  for (const rating of ratings) $('rate-' + rating).onclick = () => sendRating(rating);
  $('practice').onclick = () => {
    if(go) {void go('/practice?mode=flashcards'+(!allDecks&&sessionKey?'&deck='+encodeURIComponent(sessionKey):''));return;}
    queue = currentCards();
    index = 0;
    practicing = true;
    showStudyCard();
  };
  $('next').onclick = () => {
    index += 1;
    showStudyCard();
  };
  $('shuffle').onclick = () => {
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    index = 0;
    showStudyCard();
  };

  $('study-audio').onclick=()=>playCard();
  $('study-slow').onclick=()=>playCard('front',true);
  $('study-stop').onclick=()=>speech().stop();
  $('study-card').onclick=event=>{if(!event.target.closest?.('button,a,input')) revealAnswer();};
  $('study-edit').onclick=()=>{
    const card=queue[index];if(!card||pending||saving)return;
    editingCard=true;
    speech().stop();
    openCard(card);
  };
  $('card-dialog').addEventListener('close',async()=>{
    const current=queue[index];
    if(!editingCard)return;
    editingCard=false;
    if($('study-page').hidden||!current||pending||saving) return;
    saving=true;
    for(const value of ratings) $('rate-'+value).disabled=true;
    $('study-edit').disabled=true;
    try {
      const session=await api(queuePath()+studyDayQuery());
      queue=session.cards;remainingCount=session.available_count??queue.length;nextDueAt=session.next_due_at;
      showStudyCard();
    } catch(error) {
      if(error.status===404){queue=[];remainingCount=0;showStudyCard();}
      else {stale=true;$('refresh-study').hidden=false;for(const value of ratings) $('rate-'+value).disabled=true;announce(error.message);}
    } finally {saving=false;$('study-edit').disabled=stale;for(const value of ratings) $('rate-'+value).disabled=stale;}
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){hiddenAt=Date.now();speech().stop();}
    else if(hiddenAt){shownAt+=Date.now()-hiddenAt;hiddenAt=0;}
  });
  document.addEventListener('keydown', event => {
    if ($('study-page').hidden || event.repeat || event.altKey || event.ctrlKey ||
        document.querySelectorAll('dialog[open]').length || event.metaKey || event.shiftKey || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if(event.key.toLowerCase()==='a') {event.preventDefault();void playCard();}
    else if (event.key === ' ' && !$('reveal').hidden && (!event.target.closest?.('button,a')||event.target===$('reveal'))) {
      event.preventDefault();
      revealAnswer();
    } else if (event.key.toLowerCase() === 'u' && !$('undo-review').hidden) {
      event.preventDefault(); void undo();
    } else if (['1', '2', '3', '4'].includes(event.key) && !$('study-ratings').hidden) {
      event.preventDefault();
      void sendRating(ratings[Number(event.key) - 1]);
    }
  });
}

async function playCard(field='front',slow=false) {
  const card=queue[index];if(!card||!card[field]?.trim())return;
  if(field!=='front'&&$('answer').hidden)return;
  const key=['back','example_translation'].includes(field)?'target_lang':'source_lang';
  const settings=deviceSettings(),language=card[key]??library.decks.find(deck=>deck.id===card.deck_id)?.[key];
  const result=await speech().speak(card[field],language,{speed:slow?settings.slowSpeed:settings.speed,preferred:settings.voices[language]});
  if(result.message) announce(result.message);
}
function renderSummary() {
  const root=$('session-summary');root.replaceChildren();
  if(!events.length) return;
  const unique=new Set(events.map(event=>event.card)).size,seconds=events.reduce((sum,event)=>sum+event.seconds,0);
  observedTiming(seconds,events.length);
  root.append(element('h2','Session summary'),element('p',unique+' unique cards · '+events.length+' review events · '+events.filter(event=>event.newCard).length+' new cards introduced'));
  if(seconds>1) root.append(element('p','Active review time: '+Math.max(1,Math.round(seconds/60))+' min'));
  const counts=element('div',undefined,'summary-ratings');
  for(const rating of ratings) counts.append(element('span',rating[0].toUpperCase()+rating.slice(1)+': '+events.filter(event=>event.rating===rating).length));
  root.append(counts,element('p','These ratings reflect your own recall, not a measure of language proficiency.','small'));
  root.append(link('Explore practice modes →','/practice','text-link'));
  const key=sessionKey;
  void api('dashboard'+studyDayQuery()).then(data=>{
    if(key!==sessionKey||queue.length||$('study-page').hidden)return;
    root.append(element('p',data.due_count+' reviews due now · '+data.new_count+' new available across your library.'));
    if(data.due_count+data.new_count>0)root.append(link('Continue scheduled reviews','/study','button-link'));
  }).catch(()=>{ /* The confirmed session summary remains available when the dashboard cannot refresh. */ });
}
