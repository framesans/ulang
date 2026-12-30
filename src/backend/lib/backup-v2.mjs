// Defines the bounded JSON Lines backup contract and validates each portable record.
import { ImportError,rejectPollution,byteLength,deckFields,cardFields,reviewFields,validateBackup } from './backup-format.mjs';
import { validatePreferences,preferenceDefaults,practiceModes } from './preferences.mjs';
import { outcomes,categories,attemptInput } from './practice-history.mjs';
export const backupLimits={decks:1000,cards:10000,reviews:100000,sessions:20000,attempts:250000,preferences:1};
export const MAX_TRANSFER_BYTES=128*1024*1024,MAX_PART_BYTES=256*1024,MAX_PARTS=5000,PAGE_ROWS=100;
export const entities=Object.keys(backupLimits);
export const sessionFields=['id','mode','deck_scope','options','started_at','last_activity_at','completed_at','status','planned_count'];
export const attemptFields=['id','operation_id','session_id','card_id','deck_id','mode','recorded_at','question_no','outcome','assessment','category','duration_ms','revealed','hint_used','overridden','automatic_outcome','expected_article'];
const fail=message=>{throw new ImportError(message);};
const exact=(row,fields)=>{if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==fields.length||fields.some(key=>!Object.hasOwn(row,key)))fail('Unsupported backup fields.');};
const id=value=>typeof value==='string'&&value.length>0&&value.length<=100;
const time=value=>Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
export function validateManifest(data){
  rejectPollution(data);exact(data,['app','version','scope','exported_at','counts']);
  if(data.app!=='ulang'||data.version!==2||!['full','history'].includes(data.scope)||!time(data.exported_at))fail('Unsupported Ulang backup manifest.');
  exact(data.counts,entities);
  for(const key of entities)if(!Number.isSafeInteger(data.counts[key])||data.counts[key]<0||data.counts[key]>backupLimits[key])fail('Backup exceeds the supported '+key+' limit.');
  if(data.scope==='history'&&['decks','cards','reviews','preferences'].some(key=>data.counts[key]))fail('Invalid history manifest.');
  return data;
}
export function validateRows(entity,rows){
  if(!entities.includes(entity)||!Array.isArray(rows)||!rows.length||rows.length>PAGE_ROWS||byteLength(JSON.stringify(rows))>MAX_PART_BYTES-2048)fail('Invalid or oversized backup page.');
  rejectPollution(rows);
  const seen=new Set();
  for(const row of rows){
    const fields={decks:deckFields,cards:cardFields,reviews:reviewFields,sessions:sessionFields,attempts:attemptFields,preferences:Object.keys(preferenceDefaults)}[entity];exact(row,fields);
    if(entity!=='preferences'&&(!id(row.id)||seen.has(row.id)))fail('Invalid or repeated backup ID.');seen.add(row.id);
    // Reuse the strict legacy field validators on one small record at a time.
    if(['decks','cards','reviews'].includes(entity)){
      const deck={id:entity==='decks'?row.id:row.deck_id,name:'Validation',source_lang:'de',target_lang:'en'};
      const card={id:row.card_id??row.id,deck_id:deck.id,front:'Validation',back:'Validation',example:null,example_translation:null,note:null,created_at:0,due_at:null,interval_days:0,ease:2.5,reps:0,lapses:0,last_reviewed_at:null};
      validateBackup({app:'recall-flashcards',version:1,exported_at:0,decks:[entity==='decks'?row:deck],cards:entity==='decks'?[]:[entity==='cards'?row:card],reviews:entity==='reviews'?[row]:[]});
    }else if(entity==='preferences'){
      try{validatePreferences(row);}catch(error){fail(error.message);}
    }else if(entity==='sessions'){
      if(!practiceModes.includes(row.mode)||!['active','completed','abandoned'].includes(row.status)||!Number.isInteger(row.planned_count)||row.planned_count<1||row.planned_count>100||!Array.isArray(row.deck_scope)||row.deck_scope.length>100||row.deck_scope.some(value=>!id(value))||new Set(row.deck_scope).size!==row.deck_scope.length)fail('Invalid practice session.');
      exact(row.options,['listening','ignorePunctuation']);
      if(!['vocabulary','example'].includes(row.options.listening)||typeof row.options.ignorePunctuation!=='boolean'||!time(row.started_at)||!time(row.last_activity_at)||row.last_activity_at<row.started_at||!(row.completed_at===null||time(row.completed_at)&&row.completed_at>=row.started_at&&row.completed_at<=row.last_activity_at)||(row.status==='active')!==(row.completed_at===null))fail('Invalid session times or options.');
    }else{
      if(!id(row.operation_id)||!id(row.session_id)||!(row.card_id===null||id(row.card_id))||!(row.deck_id===null||id(row.deck_id))||!practiceModes.includes(row.mode)||!time(row.recorded_at)||!outcomes.includes(row.outcome)||!categories.includes(row.category)||![null,'der','die','das'].includes(row.expected_article)||row.mode!=='articles'&&row.expected_article!==null)fail('Invalid practice attempt.');
      for(const field of ['revealed','hint_used','overridden'])if(![0,1].includes(row[field]))fail('Invalid practice flag.');
      try{attemptInput({operation_id:'00000000-0000-4000-8000-000000000000',card_id:row.card_id??'deleted',card_revision:0,question_no:row.question_no,outcome:row.outcome,assessment:row.assessment,category:row.category,duration_ms:row.duration_ms,revealed:Boolean(row.revealed),hint_used:Boolean(row.hint_used),overridden:Boolean(row.overridden),automatic_outcome:row.automatic_outcome},row.mode);}catch(error){fail(error.message);}
    }
  }
  return rows;
}
