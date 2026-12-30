// Coordinates separate text/topic generation, recoverable previews and explicit idempotent saves.
import {api,getConfig} from '../api.js';
import {library} from '../library-state.js';
import {$,announce} from '../utils/dom.js';
import {button} from '../components/elements.js';
import {speech} from '../audio/speech.js';
import {draftRow,refreshDraftWarnings} from './generation-preview.js';
const messages={save_rate_limit:'Too many preview saves this hour. Your drafts are preserved; try again later.',invalid_text:'Remove invalid control characters from the source or topic.',openai_oversized:'The AI response exceeded the size limit. Try fewer cards.',generation_input_budget:'This request is too large for the AI input budget. Try fewer cards or less context.',generation_budget:'The request or time budget was reached. Review any available drafts.',verification_invalid:'The additional AI review returned an invalid response.',missing_api_key:'Configure OPENAI_API_KEY on the server first.',missing_model:'Configure OPENAI_MODEL on the server first.',rate_limit:'The hourly AI request budget or active-operation limit is reached. Try later.',openai_timeout:'The AI request timed out. Existing drafts are preserved.',openai_invalid:'The AI response did not match the required format.',openai_failure:'The AI provider could not complete this request.',openai_refusal:'The provider declined this input. Try a different learning topic or passage.',openai_incomplete:'The provider returned an incomplete response. Try fewer cards.',openai_rate_limit:'The provider is rate limiting requests. Try later.',generation_in_progress:'This operation is already running. A retry will not start another paid request.',generation_already_ran:'This operation already ran. Results are not stored on the server. Check AI Usage; only start a new paid request deliberately.',generation_conflict:'The operation identifier belongs to different input.',deck_changed:'The destination changed. Your drafts are preserved; recheck the destination before saving.',deck_languages_changed:'The deck languages changed. Generate a new preview for the new language pair.',enhanced_disabled:'Enhanced review is disabled by the server configuration.',invalid_batch:'Each selected draft needs a front and translation, with all fields within their limits.',save_conflict:'This save identifier already belongs to different cards.',generation_deck_limit:'AI duplicate checks support up to 10000 cards in a destination deck.'};
export function connectImport(renderDecks){
  const dialog=$('import-dialog'),source=$('import-generate-form'),review=$('import-review-form'),status=$('import-status'),error=$('import-error');
  let config,busy=false,rows=[],draftDeck,stamp,lastInput,pendingGeneration,pendingSave,timer;
  const editable=['import-text','import-topic','import-context','import-mode','import-quality','import-type','import-count','import-level','import-destination','import-back','import-cancel','import-recheck','import-new-request','import-return','import-deselect','import-toggle'];
  const fail=failure=>{error.textContent=messages[failure.message]??failure.message;};
  function mode(){return $('import-mode').value;}
  function controls(){
    const isText=mode()==='text',input=$(isText?'import-text':'import-topic'),max=isText?config?.maxTextChars:config?.maxTopicChars;
    $('import-text-field').hidden=!isText;$('import-topic-field').hidden=isText;$('import-topic-examples').hidden=isText;
    $('import-text').required=isText;$('import-topic').required=!isText;
    $('import-mode-description').textContent=isText?'Extract useful vocabulary from an article, textbook, conversation or other supplied text.':'Generate vocabulary for a subject, situation or specific learning goal.';
    $('import-counter').textContent=max?input.value.length+' / '+max+' characters':'';
    const deck=library.decks.find(item=>item.id===$('import-destination').value);
    $('import-languages').textContent=deck&&config?'Source: '+config.languages[deck.source_lang??'de']+' → Translation: '+config.languages[deck.target_lang??'en']:'';
    $('import-generate').disabled=busy||!config||!deck||!input.value.trim()||input.value.length>max;
    $('import-return').hidden=!rows.length;$('import-return').disabled=busy;
    $('import-quality-help').textContent=$('import-quality').value==='enhanced'?'Enhanced adds a separate AI review and may use additional API credits: at most 3 requests for topics, 2 for text.':'Standard: deterministic checks, up to 2 requests for topics and 1 for text. No separate AI verification call.';
    updateSelection();
  }
  function updateSelection(){
    for(const row of rows){row.inputs.front.required=row.checkbox.checked;row.inputs.back.required=row.checkbox.checked;}
    const count=rows.filter(row=>row.checkbox.checked).length;$('import-selected-count').textContent=rows.length+' drafts · '+count+' selected';
    $('import-save').textContent='Save selected cards ('+count+')';$('import-save').disabled=busy||!count;
    if(draftDeck)refreshDraftWarnings(rows,draftDeck.source_lang,draftDeck.target_lang);
  }
  function setBusy(message=''){
    busy=Boolean(message);clearInterval(timer);status.textContent=message;
    for(const id of editable)$(id).disabled=busy;
    for(const row of rows){row.fieldset.disabled=busy;row.checkbox.disabled=busy;}
    if(busy){const start=Date.now();timer=setInterval(()=>status.textContent=message+' '+Math.floor((Date.now()-start)/1000)+'s elapsed.',1000);}
    controls();
  }
  function showSource(){source.hidden=false;review.hidden=true;controls();}
  function showPreview(){source.hidden=true;review.hidden=false;updateSelection();}
  function renderRows(){ $('import-review').replaceChildren(...rows.map(row=>row.row));updateSelection();}
  function makeRow(card,warnings=[]){
    let row;
    row=draftRow(card,warnings,config.cardFieldLimits,{deck:draftDeck,onStatus:text=>status.textContent=text,onChange:updateSelection,onRemove:()=>{if(busy)return;rows=rows.filter(item=>item!==row);renderRows();},onRegenerate:()=>void regenerate(row)});return row;
  }
  function describe(result){
    const s=result.summary,decisions=result.quality_decisions??[];
    const review=s.verification==='completed'?' AI review: '+decisions.filter(item=>item.action==='correct').length+' corrections suggested, '+decisions.filter(item=>item.action==='remove').length+' removals.':'';
    return 'Requested: '+s.requested+' · Candidates: '+s.generated_candidates+' · Accepted: '+s.accepted+' · Duplicates removed: '+s.duplicates_removed+' · Rejected: '+s.rejected+' · Upstream requests: '+s.upstream_requests+'. '+s.explanation+review+(s.verification==='failed'?' Enhanced review failed; these drafts are not AI-verified.':'')+(s.warning?' Additional step did not complete: '+(messages[s.warning]??s.warning)+'.':'');
  }
  async function generate(payload,deckId){return api('decks/'+encodeURIComponent(deckId)+'/generate',payload,'POST',{timeoutMs:100000});}
  async function recheck(){
    const result=await api('decks/'+encodeURIComponent(draftDeck.id)+'/cards/preview',{cards:rows.map(row=>row.read()),source_lang:draftDeck.source_lang,target_lang:draftDeck.target_lang});stamp=result.deck_stamp;draftDeck=result.deck;
    for(const [index,row] of rows.entries()){row.warnings=row.warnings.filter(item=>!item.startsWith('Destination duplicate'));if(result.duplicate_indices.includes(index))row.warnings.push('Destination duplicate: this exact vocabulary will be skipped.');}renderRows();
  }
  async function regenerate(row){
    if(busy||!lastInput)return;error.textContent='';setBusy('Regenerating one draft with API credits…');let notice='';
    try{
      const result=await generate({...lastInput,count:1,exclude_front:row.inputs.front.value,operation_id:crypto.randomUUID()},draftDeck.id);
      if(result.deck.source_lang!==draftDeck.source_lang||result.deck.target_lang!==draftDeck.target_lang)throw new Error('deck_languages_changed');
      if(!result.cards.length){notice='No valid replacement. The original draft is preserved.';return;}
      rows[rows.indexOf(row)]=makeRow(result.cards[0],result.warnings[0]);await recheck();$('import-summary').textContent=describe(result);
    }catch(failure){fail(failure);}finally{setBusy();renderRows();if(notice)status.textContent=notice;}
  }
  $('import-cards').onclick=async()=>{
    dialog.showModal();if(config&&rows.length){showPreview();return;}
    source.reset();showSource();setBusy('Loading generation settings…');
    try{
      config=await getConfig();$('import-destination').replaceChildren(...library.decks.map(deck=>new Option(deck.name,deck.id)));$('import-destination').value=library.selected??library.decks[0]?.id??'';
      $('import-count').max=config.maxCount;$('import-count').value=config.defaultCount;$('import-level').replaceChildren(...config.levels.map(value=>new Option(value,value)));$('import-level').value=config.defaultLevel;
      const types={mixed:'Mixed vocabulary',noun:'Nouns',verb:'Verbs',adjective:'Adjectives',phrase:'Useful phrases'};$('import-type').replaceChildren(...config.vocabularyTypes.map(value=>new Option(types[value],value)));
      $('import-quality').options[1].disabled=!config.enhancedEnabled;
      $('import-topic-examples').replaceChildren(...['Football and refereeing','Grocery shopping in Germany','Apartment rental','University lectures','Public transportation','Job interviews','Everyday life in Cologne','Cybersecurity vocabulary'].map(topic=>button(topic,()=>{if(busy)return;$('import-topic').value=topic;controls();})));
    }catch(failure){fail(failure);}finally{setBusy();}
  };
  dialog.oncancel=event=>{if(busy)event.preventDefault();};dialog.addEventListener('close',()=>{speech().stop();clearInterval(timer);});
  for(const id of ['import-text','import-topic','import-mode','import-destination','import-quality'])$(id).oninput=controls;
  $('import-back').onclick=showSource;$('import-return').onclick=showPreview;
  $('import-toggle').onclick=()=>{rows.forEach(row=>row.checkbox.checked=true);updateSelection();};$('import-deselect').onclick=()=>{rows.forEach(row=>row.checkbox.checked=false);updateSelection();};
  $('import-recheck').onclick=async()=>{if(busy)return;error.textContent='';setBusy('Checking the destination without AI…');try{await recheck();}catch(failure){fail(failure);}finally{setBusy();}};
  $('import-new-request').onclick=()=>{if(busy)return;pendingGeneration=null;source.requestSubmit();};
  source.onsubmit=async event=>{
    event.preventDefault();if(busy||$('import-generate').disabled)return;
    const payload={mode:mode(),[mode()]:$(mode()==='text'?'import-text':'import-topic').value,count:$('import-count').valueAsNumber,level:$('import-level').value,vocabulary_type:$('import-type').value,context:$('import-context').value,quality:$('import-quality').value},deckId=$('import-destination').value;
    const key=JSON.stringify([deckId,payload]);if(pendingGeneration?.key!==key)pendingGeneration={key,id:crypto.randomUUID()};
    error.textContent='';setBusy('Generating a preview. Nothing will be saved automatically…');let notice='';
    try{
      const result=await generate({...payload,operation_id:pendingGeneration.id},deckId);draftDeck=result.deck;stamp=result.deck_stamp;lastInput=payload;pendingGeneration=null;pendingSave=null;
      rows=result.cards.map((card,index)=>makeRow(card,result.warnings[index]));renderRows();$('import-summary').textContent=describe(result);showPreview();notice=result.summary.status==='partial'?'Partial result: review the available drafts.':'Preview ready. Review before saving.';$('import-new-request').hidden=true;
    }catch(failure){fail(failure);$('import-new-request').hidden=false;}finally{setBusy();if(notice)status.textContent=notice;}
  };
  review.onsubmit=async event=>{
    event.preventDefault();if(busy||$('import-save').disabled)return;
    const cards=rows.filter(row=>row.checkbox.checked).map(row=>row.read()),body={cards,deck_stamp:stamp},key=JSON.stringify([draftDeck.id,body]);
    if(pendingSave?.key!==key)pendingSave={key,id:crypto.randomUUID()};error.textContent='';setBusy('Saving selected drafts…');
    try{
      const saved=await api('decks/'+encodeURIComponent(draftDeck.id)+'/cards/bulk',{...body,operation_id:pendingSave.id});
      const notice='Saved '+saved.saved_count+' cards. '+(cards.length-saved.saved_count)+' duplicate selections skipped.';
      try{({decks:library.decks,cards:library.cards}=await api('library'));}catch{announce(notice+' Reload to refresh the library.');}
      rows=[];stamp=null;pendingSave=null;dialog.close();renderDecks();announce(notice);
    }catch(failure){fail(failure);}finally{setBusy();}
  };
}
