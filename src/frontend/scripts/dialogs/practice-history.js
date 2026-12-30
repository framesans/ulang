// Shows paginated metadata and an explicit practice-only deletion action.
import { api } from '../api.js';
import { downloadBackup } from './backup-transfer.js';
import { hasPendingPractice } from '../practice/tracking.js';
import { $ } from '../utils/dom.js';
import { element } from '../components/elements.js';
import { modeNames } from '../../../shared/practice.mjs';
export function connectPracticeHistoryPanel(action){
  let cursor=null,kind='history',loaded=0;
  const status=$('history-status'),items=$('history-items');
  async function load(reset=false){
    if(reset){cursor=null;loaded=0;items.replaceChildren();}
    const params=new URLSearchParams({limit:25});if(cursor)params.set('cursor',cursor);
    const page=await api('practice/'+kind+'?'+params);
    for(const row of page.items){
      const item=element('article',undefined,'history-item');
      if(kind==='sessions'){item.append(element('strong',modeNames[row.mode]+' · '+(row.interrupted?'interrupted':row.status)),element('p',new Date(row.started_at).toLocaleString()+' · '+row.planned_count+' planned questions','small'));items.append(item);continue;}
      item.append(element('strong',modeNames[row.mode]+' · '+row.outcome.replaceAll('_',' ')),element('p',new Date(row.recorded_at).toLocaleString()+' · question '+row.question_no+' · '+row.assessment+' assessment','small'));
      if(row.category!=='none')item.append(element('p','Category: '+row.category.replaceAll('_',' ')));
      if(row.overridden)item.append(element('p','Learner override · original automatic result: '+row.automatic_outcome.replaceAll('_',' '),'small'));
      if(!row.card_id)item.append(element('p','Vocabulary has been deleted.','small'));items.append(item);
    }
    cursor=page.next_cursor;loaded+=page.items.length;$('history-more').hidden=!cursor||loaded>=200;
    status.textContent=loaded?loaded+' '+(kind==='sessions'?'sessions':'attempts')+' shown. '+(loaded>=200?'Export history to inspect older records.':''):'No practice attempts yet.';
  }
  $('history-sessions').onclick=action(async()=>{kind='sessions';await load(true);});
  $('history-load').onclick=action(async()=>{kind='history';await load(true);});
  $('history-mistakes').onclick=action(async()=>{kind='mistakes';await load(true);});
  $('history-more').onclick=action(()=>load());
  $('history-export').onclick=action(async()=>{await downloadBackup('history',message=>status.textContent=message);status.textContent='Practice history downloaded.';});
  $('history-clear').onclick=action(async()=>{
    if(hasPendingPractice())throw new Error('Save or discard pending practice history before clearing history.');
    if($('history-confirm').value!=='CLEAR PRACTICE HISTORY')throw new Error('Type CLEAR PRACTICE HISTORY to confirm.');
    await api('practice/clear',{confirmation:'CLEAR PRACTICE HISTORY'});$('history-confirm').value='';items.replaceChildren();$('history-more').hidden=true;status.textContent='Practice history cleared. Vocabulary and review schedules are unchanged.';
  });
}
