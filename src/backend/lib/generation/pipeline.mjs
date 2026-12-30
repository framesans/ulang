// Coordinates bounded generation, optional top-up and explicit semantic verification; it never saves cards.
import {GENERATION_LIMITS as limits} from '../../config.mjs';
import {generationVocabulary} from '../../db/generation-vocabulary.mjs';
import {beginRun,dispatchCall,finishCall,finishRun} from '../../db/generation.mjs';
import {digest} from '../backup-plan.mjs';
import {openAIConfigError,requestStructured} from '../openai.mjs';
import {readGeneration,GenerationError} from './input.mjs';
import {generationFormat,verificationFormat,reasons} from './schema.mjs';
import {textPrompt,topicPrompt,verificationPrompt,generationData} from './prompts.mjs';
import {selectCandidates,pairKey} from './quality.mjs';
export const enhancedEnabled=env=>String(env.AI_ENHANCED_ENABLED??'true').toLowerCase()!=='false';
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
export async function generatePreview(db,owner,body,{deckId,request,env}){
  const input=readGeneration(body),snapshot=await generationVocabulary(db,owner,deckId),deck=snapshot.deck;
  if(input.quality==='enhanced'&&!enhancedEnabled(env))throw new GenerationError('enhanced_disabled');
  const model=typeof env.OPENAI_MODEL==='string'?env.OPENAI_MODEL.trim():'';
  if(model.length>200)throw new GenerationError('invalid_model',500);
  const verificationModel=input.quality==='enhanced'?(typeof env.OPENAI_VERIFY_MODEL==='string'&&env.OPENAI_VERIFY_MODEL.trim()?env.OPENAI_VERIFY_MODEL.trim():model):null;
  if(verificationModel?.length>200)throw new GenerationError('invalid_verification_model',500);
  const configError=openAIConfigError(env),ip=request.headers.get('CF-Connecting-IP')||'local';
  const budget=configError?0:(input.mode==='topic'?2:1)+(input.quality==='enhanced'?1:0);
  const hash=await digest(JSON.stringify([owner,deckId,input]));
  const run=await beginRun(db,owner,input,{ip,ipKey:await digest(ip),hash,model,verificationModel,budget});
  let requests=0,generated=0,pool=[],verification='not_requested',warning=null,qualityDecisions=[];
  const stats={duplicates:0,rejected:0,reasons:{}};
  async function call(phase,system,data,format,selectedModel=model){
    if(new TextEncoder().encode(system+data).length>limits.inputBytes)throw new GenerationError('generation_input_budget',400);
    const id=await dispatchCall(db,run,phase,selectedModel);requests++;
    const result=await requestStructured(env,{system,data,format,model:selectedModel,deadline:run.deadline});
    await finishCall(db,run,id,result);if(result.error)throw new GenerationError(result.error,502);return result.data;
  }
  async function generate(count,topUp=false){
    const system=input.mode==='text'?textPrompt(input,deck,count):topicPrompt(input,deck,count,topUp);
    // Only this operation's accepted fronts are sent for a targeted top-up, never the existing collection.
    const extra=topUp?{ALREADY_ACCEPTED:pool.map(item=>item.card.front),REJECTION_CATEGORIES:stats.reasons}:{};
    const result=await call(topUp?'top_up':'generate',system,generationData(input,extra),generationFormat);
    if(!exact(result,['cards'])||!Array.isArray(result.cards)||result.cards.length>count||result.cards.length>limits.candidates)throw new GenerationError('openai_invalid',502);
    generated+=result.cards.length;pool=selectCandidates(result.cards,input,deck,snapshot,pool,stats);
  }
  try{
    if(configError)throw new GenerationError(configError,503);
    await generate(input.mode==='topic'?Math.min(limits.candidates,Math.ceil(input.count*1.2)):input.count);
    if(input.mode==='topic'&&pool.length<input.count&&Date.now()<run.deadline){
      try{await generate(Math.min(limits.candidates,Math.ceil((input.count-pool.length)*1.2)),true);}catch(error){if(!(error instanceof GenerationError))throw error;warning=error.code;}
    }
    if(input.quality==='enhanced'&&pool.length){
      try{
        const result=await call('verify',verificationPrompt(input,deck),generationData(input,{CANDIDATES:pool.map((item,index)=>({index,card:item.candidate}))}),verificationFormat,verificationModel);
        if(!exact(result,['decisions'])||!Array.isArray(result.decisions)||result.decisions.length!==pool.length)throw new GenerationError('verification_invalid',502);
        const seen=new Set(),reviewed=[],corrections=new Map();
        for(const decision of result.decisions){
          if(!exact(decision,['index','action','reason','card'])||!Number.isInteger(decision.index)||decision.index<0||decision.index>=pool.length||seen.has(decision.index)||!['keep','correct','remove'].includes(decision.action)||!reasons.includes(decision.reason)||decision.action!=='correct'&&decision.card!==null)throw new GenerationError('verification_invalid',502);
          seen.add(decision.index);
        }
        for(const decision of result.decisions.sort((a,b)=>a.index-b.index)){
          if(decision.action==='remove'){stats.rejected++;stats.reasons['ai_'+decision.reason]=(stats.reasons['ai_'+decision.reason]??0)+1;continue;}
          reviewed.push(decision.action==='correct'?decision.card:pool[decision.index].candidate);
          if(decision.action==='correct'&&typeof decision.card?.front==='string'&&typeof decision.card?.back==='string')corrections.set(pairKey(decision.card,deck),decision.reason);
        }
        qualityDecisions=result.decisions.map(({index,action,reason})=>({candidate_index:index,front:pool[index].card.front,action,reason}));
        pool=selectCandidates(reviewed,input,deck,snapshot,[],stats);
        for(const item of pool){const reason=corrections.get(pairKey(item.card,deck));if(reason)item.warnings.push('AI suggested a correction ('+reason+'); review the edited draft.');}
        verification='completed';
      }catch(error){if(!(error instanceof GenerationError))throw error;verification='failed';warning=error.code;}
    }else if(input.quality==='enhanced')verification='not_run_no_candidates';
    const latest=await generationVocabulary(db,owner,deckId);
    if(latest.stamp!==snapshot.stamp)throw new GenerationError('deck_changed',409);
    pool=pool.slice(0,input.count);
    const partial=pool.length<input.count||Boolean(warning),status=partial?'partial':'completed';
    await finishRun(db,run,pool.length,status,warning);
    return {deck,cards:pool.map(item=>item.card),warnings:pool.map(item=>item.warnings),quality_decisions:qualityDecisions,deck_stamp:latest.stamp,run_id:run.id,
      summary:{requested:input.count,generated_candidates:generated,accepted:pool.length,duplicates_removed:stats.duplicates,rejected:stats.rejected,surplus:Math.max(0,generated-stats.duplicates-stats.rejected-pool.length),rejection_reasons:stats.reasons,upstream_requests:requests,quality:input.quality,verification,status,warning,
        explanation:pool.length<input.count?(input.mode==='text'?'The source did not yield enough supported, valid new entries. No unrelated vocabulary was added.':'Not enough valid, distinct candidates survived the bounded generation and review steps.'):'Review every draft before saving.'}};
  }catch(error){await finishRun(db,run,0,'failed',error instanceof GenerationError?error.code:'internal_failure');throw error;}
}
