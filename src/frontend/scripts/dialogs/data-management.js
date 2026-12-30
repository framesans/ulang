// Exports portable files and displays a confirmed, non-destructive import preview.
import { downloadBackup,previewBackup,runRecovery } from './backup-transfer.js';
import { connectPracticeHistoryPanel } from './practice-history.js';
import { api,download } from '../api.js';
import { library,clearMoveSelection } from '../library-state.js';
import { $,announce } from '../utils/dom.js';

export function connectDataManagement(renderDecks) {
  const dialog=$('data-dialog');
  const format=$('data-format');
  const file=$('data-file');
  const target=$('data-target');
  let payload=null, revision=null, busy=false,transfer=null,pause=false;
  const status=$('data-status'), error=$('data-error');
  const controls=['export-json','template-csv','export-csv','export-deck','data-format','data-target','data-file','data-preview','data-confirm','data-restore','data-close','transfer-resume','transfer-cancel','history-sessions','history-load','history-mistakes','history-export','history-more','history-clear'];

  function setBusy(value) {
    busy=value;
    for (const id of controls) $(id).disabled=value;
    $('data-restore').disabled=value || !revision || !$('data-confirm').checked;
  }
  function invalidate() {
    payload=null; revision=null;
    $('data-review').hidden=true;
    $('data-confirm').checked=false;
    $('data-restore').disabled=true;
    status.textContent=error.textContent='';
  }
  function showResult(result) {
    const wrap=$('data-summary');
    wrap.replaceChildren();
    for (const [kind,counts] of Object.entries(result.summary)) {
      const row=document.createElement('p');
      row.textContent=kind[0].toUpperCase()+kind.slice(1)+': '+counts.total+' total · '+counts.new+' new · '+counts.duplicates+' duplicates · '+counts.conflicts+' conflicts · '+counts.invalid+' invalid · '+counts.skipped+' skipped';
      wrap.append(row);
    }
    const warning=document.createElement('p');
    warning.textContent=result.crossDeckWarnings+' matching fronts in other decks (allowed).';
    wrap.append(warning);
    $('data-errors').replaceChildren(...[
      ...result.details,...result.errors.map(item=>'Row '+item.row+': '+item.error),
    ].map(message=>{ const item=document.createElement('li');item.textContent=message;return item; }));
    $('data-review').hidden=false;
  }
  function action(handler) {
    return async () => {
      if (busy) return;
      setBusy(true);
      error.textContent='';
      try { await handler(); }
      catch(failure) { error.textContent=failure.message; status.textContent=''; }
      finally { setBusy(false); }
    };
  }
  connectPracticeHistoryPanel(action);
  async function showTransfer(){
    transfer=(await api('data/v2/status')).job;
    $('data-transfer').hidden=!transfer;
    if(transfer){$('transfer-status').textContent=transfer.status+' · '+transfer.sequence+' pages uploaded · recovery step '+transfer.cursor;
      $('transfer-resume').hidden=!['restoring','cancelling'].includes(transfer.status);
      $('transfer-cancel').textContent=transfer.status==='restoring'?'Cancel and remove partial recovery':'Cancel transfer';}
  }
  $('data-management').onclick=()=>{
    for (const [id,label] of [['export-deck','All decks'],['data-target','Use deck names from CSV']]) {
      $(id).replaceChildren(new Option(label,''),...library.decks.map(deck=>new Option(deck.name,deck.id)));
    }
    dialog.showModal();void showTransfer().catch(failure=>error.textContent=failure.message);
  };
  dialog.addEventListener('cancel',event=>{if(busy) event.preventDefault();});
  dialog.addEventListener('close',()=>{invalidate();file.value='';});
  format.onchange=()=>{
    invalidate();
    file.value='';
    file.accept=format.value==='v2'?'.jsonl,application/x-ndjson':format.value==='json'?'.json,application/json':'.csv,text/csv';
    $('import-deck-field').hidden=format.value!=='csv';
  };
  file.onchange=target.onchange=invalidate;
  $('data-confirm').onchange=()=>setBusy(busy);
  $('export-json').onclick=action(async()=>{status.textContent='Preparing backup…';await downloadBackup('full',message=>status.textContent=message);status.textContent='Backup downloaded.';});
  $('template-csv').onclick=action(async()=>{await download('data/template');status.textContent='Template downloaded.';});
  $('export-csv').onclick=action(async()=>{
    status.textContent='Preparing CSV…';
    await download('data/export?'+new URLSearchParams({format:'csv',deck:$('export-deck').value}));
    status.textContent='CSV downloaded.';
  });
  $('data-preview').onclick=action(async()=>{
    invalidate();
    const selected=file.files[0];
    if (!selected) throw new Error('Choose a file first.');
    if(format.value==='v2'){
      status.textContent='Validating and staging backup…';
      try{const result=await previewBackup(selected,message=>status.textContent=message);
        payload={format:'v2',job_id:result.id};revision=result.preview_token;
        $('data-summary').replaceChildren();
        for(const [entity,count] of Object.entries(result.summary)){const row=document.createElement('p');row.textContent=entity+': '+count;$('data-summary').append(row);}
        const notice=document.createElement('p');notice.textContent=result.notice;$('data-summary').append(notice);$('data-errors').replaceChildren();$('data-review').hidden=false;
        status.textContent='Preview ready. Confirm to begin recovery.';
      }finally{await showTransfer();}
      return;
    }
    if (selected.size>512*1024) throw new Error('Choose a file no larger than 512 KiB.');
    const text=await selected.text();
    let data=text;
    if(format.value==='json') {
      try {data=JSON.parse(text.replace(/^\uFEFF/,''));}
      catch {throw new Error('This file is not valid JSON.');}
    }
    payload={format:format.value,data,target_deck_id:format.value==='csv'?target.value:null};
    status.textContent='Validating import…';
    const result=await api('data/preview',payload);
    revision=result.revision;
    showResult(result);
    status.textContent='Preview ready. Review the counts before confirming.';
  });
  $('data-restore').onclick=action(async()=>{
    if(!revision || !$('data-confirm').checked) return;
    if(payload?.format==='v2'){
      let job=await api('data/v2/confirm',{job_id:payload.job_id,token:revision,confirmed:true});
      revision=null;payload=null;$('data-confirm').checked=false;
      await recover(job);return;
    }
    status.textContent='Merging records…';
    try {
      const result=await api('data/restore',{...payload,revision,confirmed:true});
      revision=null;payload=null;$('data-confirm').checked=false;
      showResult(result);
      status.textContent='Merge completed and imported relationships verified.';
      try {
        ({decks:library.decks,cards:library.cards}=await api('library'));
        clearMoveSelection();
        library.selected=library.decks.some(deck=>deck.id===library.selected)?library.selected:library.decks[0]?.id ?? null;
        renderDecks();
        announce('Library updated.');
      } catch { status.textContent+=' Reload to view the updated library.'; }
    } catch(failure) {
      if(failure.status===409){revision=null;$('data-confirm').checked=false;}
      throw failure;
    }
  });
  async function recover(job){
    pause=false;$('transfer-pause').hidden=false;
    try{job=await runRecovery(job,message=>status.textContent=message,()=>pause);status.textContent=['completed','cancelled'].includes(job.status)?'Recovery '+job.status+'. Reload to view your library.':'Recovery paused. Resume here when ready.';}
    finally{$('transfer-pause').hidden=true;await showTransfer();}
  }
  $('transfer-pause').onclick=()=>{pause=true;};
  $('transfer-resume').onclick=action(async()=>{await showTransfer();if(transfer)await recover(transfer);});
  $('transfer-cancel').onclick=action(async()=>{
    await showTransfer();if(!transfer)return;
    if(!window.confirm('Cancel this transfer? Any partial recovery from this transfer will be removed. Existing data remains unchanged.'))return;
    const job=await api('data/v2/cancel',{job_id:transfer.id,confirmed:true});await recover(job);invalidate();
  });

}
