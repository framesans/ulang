// Connects practice metadata saving to the authenticated API and a visible retry status.
import { api,sessionIdentity } from '../api.js';
import { createPracticeOutbox } from './outbox.js';
import { element,button } from '../components/elements.js';
let outbox,account;
const listeners=new Set(),pendingAnswers=new Set();
const notify=()=>listeners.forEach(listener=>listener());
export function connectPracticeHistory(){
  const identity=sessionIdentity();if(!identity)return;
  if(account===identity)return;
  account=identity;
  let storage;try{storage=sessionStorage;}catch{}
  outbox=createPracticeOutbox({send:api,storage,identity,onChange:notify});
  void outbox.flush();
}
export function hasPendingPractice(){return Boolean(outbox?.state().pending||pendingAnswers.size);}
export function practiceSaveStatus(){
  const wrap=element('div',undefined,'practice-save-status'),message=element('p');message.setAttribute('role','status');
  const retry=button('Retry saving',()=>void outbox?.flush());
  const discard=button('Discard pending history',()=>{
    if(window.confirm('Discard pending practice history? Some events may already be saved. Vocabulary and review schedules will not change.'))outbox?.discard();
  });
  wrap.append(message,retry,discard);
  function render(){
    const state=outbox?.state();
    message.textContent=!state?'History will connect when your session is verified.':state.error?'History not saved: '+state.error:state.pending?'Saving practice history… '+state.pending+' pending.':state.warning?'No practice saves pending.':'Practice history saved.';
    if(pendingAnswers.size)message.textContent='This answer is not saved yet. Choose Next, Retry this question, or Exit practice to save it. '+(state?.pending?state.pending+' earlier events are pending. ':'')+(state?.error?'Save failed: '+state.error:'');
    wrap.dataset.active=String(Boolean(state?.pending||state?.warning||pendingAnswers.size));
    if(state?.warning)message.textContent+=' '+state.warning;
    retry.hidden=!state?.pending||state.running;discard.hidden=!state?.pending||state.running;
  }
  listeners.add(render);render();return {element:wrap,dispose:()=>listeners.delete(render)};
}
export function createPracticeTracker(cards,options){
  connectPracticeHistory();
  const id=crypto.randomUUID();let closed=false;
  const enqueue=(suffix,body)=>outbox?.enqueue('practice/sessions'+suffix,body)??false;
  let started=false,discardVersion=outbox?.state().discardVersion;
  const ensureStarted=()=>{if(discardVersion!==outbox?.state().discardVersion){started=false;discardVersion=outbox?.state().discardVersion;}return started||(started=enqueue('',{id,mode:options.mode,deck_ids:[...new Set(cards.map(card=>card.deck_id))],planned_count:cards.length,options:{listening:options.listening??'vocabulary',ignorePunctuation:Boolean(options.ignorePunctuation)}}));};
  ensureStarted();
  return {
    pending(value){if(value)pendingAnswers.add(id);else pendingAnswers.delete(id);notify();},
    record(body){if(closed||!ensureStarted())return false;const saved=enqueue('/'+id+'/attempts',{operation_id:crypto.randomUUID(),...body});if(saved){pendingAnswers.delete(id);notify();}return saved;},
    finish(status='completed'){if(closed)return true;if(!ensureStarted())return false;const queued=enqueue('/'+id+'/finish',{status});if(queued)closed=true;return queued;},
  };
}

if(typeof window!=='undefined')window.addEventListener('online',()=>void outbox?.flush());
