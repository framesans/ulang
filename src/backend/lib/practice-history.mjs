// Validates compact practice metadata; typed answers and personal content are never accepted.
import { practiceModes } from './preferences.mjs';
export const outcomes=['correct','incorrect','near_match','self_known','self_missed','skipped','revealed_no_assessment','completed_exposure'];
export const categories=['none','article','spelling','diacritic','capitalization','missing_word','extra_word','word_order','vocabulary','near_match','self_reported','unclassified'];
export const automaticModes=['typing','dictation','articles','cloze'];
export const SESSION_TTL=7*86400000;
export class PracticeError extends Error {
  constructor(message,status=400,code='invalid_practice'){super(message);this.status=status;this.code=code;}
}
export function requireValue(condition,message){if(!condition)throw new PracticeError(message);}
export const identifier=value=>typeof value==='string'&&value.length>0&&value.length<=100;
export const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function fields(body,keys){requireValue(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).every(key=>keys.includes(key)),'Unsupported practice fields.');}
export function sessionInput(body){
  fields(body,['id','mode','deck_ids','planned_count','options']);
  requireValue(uuid(body.id)&&practiceModes.includes(body.mode),'Choose a valid session ID and practice mode.');
  requireValue(Array.isArray(body.deck_ids)&&body.deck_ids.length>0&&body.deck_ids.length<=100&&body.deck_ids.every(identifier)&&new Set(body.deck_ids).size===body.deck_ids.length,'Choose 1–100 different decks.');
  requireValue(Number.isInteger(body.planned_count)&&body.planned_count>=1&&body.planned_count<=100,'Choose 1–100 questions.');
  const options=body.options??{};fields(options,['listening','ignorePunctuation']);
  requireValue(options.listening===undefined||['vocabulary','example'].includes(options.listening),'Invalid listening option.');
  requireValue(options.ignorePunctuation===undefined||typeof options.ignorePunctuation==='boolean','Invalid comparison option.');
  return {id:body.id,mode:body.mode,deck_ids:[...body.deck_ids].sort(),planned_count:body.planned_count,options:{listening:options.listening??'vocabulary',ignorePunctuation:options.ignorePunctuation??false}};
}
export function attemptInput(body,mode){
  const keys=['operation_id','card_id','card_revision','question_no','outcome','assessment','category','duration_ms','revealed','hint_used','overridden','automatic_outcome'];fields(body,keys);
  requireValue(uuid(body.operation_id)&&identifier(body.card_id)&&Number.isInteger(body.question_no)&&body.question_no>=1&&body.question_no<=2000,'Invalid attempt reference.');
  requireValue(Number.isSafeInteger(body.card_revision)&&body.card_revision>=0,'Invalid card revision.');
  requireValue(outcomes.includes(body.outcome)&&['automatic','self','none'].includes(body.assessment)&&categories.includes(body.category),'Invalid assessment.');
  for(const key of ['revealed','hint_used','overridden'])requireValue(typeof body[key]==='boolean','Expected a boolean for '+key+'.');
  requireValue(body.duration_ms===null||Number.isInteger(body.duration_ms)&&body.duration_ms>=0&&body.duration_ms<=3600000,'Duration must be null or 0–3600000 ms.');
  const automatic=body.automatic_outcome??null,objective=['correct','incorrect','near_match'];
  requireValue(automatic===null||automaticModes.includes(mode)&&objective.includes(automatic),'Invalid original assessment.');
  requireValue(!body.hint_used||mode==='cloze','Hints are supported only in Fill in the Blanks.');
  if(body.assessment==='automatic')requireValue(automaticModes.includes(mode)&&objective.includes(body.outcome)&&automatic===body.outcome&&!body.overridden,'Invalid automatic assessment.');
  if(body.assessment==='self')requireValue(!['shadowing','hands-free'].includes(mode)&&['self_known','self_missed'].includes(body.outcome)&&body.overridden===(automatic!==null),'Invalid self assessment.');
  if(body.assessment==='none')requireValue(['skipped','revealed_no_assessment','completed_exposure'].includes(body.outcome)&&!body.overridden,'Invalid ungraded outcome.');
  if(body.outcome==='revealed_no_assessment')requireValue(body.revealed,'The answer was not revealed.');
  if(body.outcome==='completed_exposure')requireValue(['listening','shadowing','hands-free'].includes(mode),'This mode requires an assessment or a skip.');
  if(automatic===null)requireValue(body.category===(body.outcome==='self_missed'?'self_reported':'none'),'Unassessed attempts cannot claim an automatic mistake category.');
  else requireValue(automatic==='correct'?body.category==='none':body.category!=='none'&&body.category!=='self_reported','Category must describe the original automatic assessment.');
  if(body.category==='article')requireValue(['typing','dictation','articles','cloze'].includes(mode),'Invalid article classification.');
  return Object.fromEntries(keys.map(key=>[key,key==='automatic_outcome'?automatic:body[key]]));
}
