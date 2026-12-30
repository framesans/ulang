// Calls a fixed server-side Responses endpoint with strict output, byte/token/time caps and no automatic retries.
import {GENERATION_LIMITS as limits} from '../config.mjs';
export function openAIConfigError(env){if(typeof env.OPENAI_API_KEY!=='string'||!env.OPENAI_API_KEY.trim())return 'missing_api_key';if(typeof env.OPENAI_MODEL!=='string'||!env.OPENAI_MODEL.trim())return 'missing_model';}
export async function requestStructured(env,{system,data,format,model=env.OPENAI_MODEL,deadline=Date.now()+limits.operationMs}){
  const remaining=Math.min(limits.requestMs,deadline-Date.now());
  if(remaining<=0)return {error:'openai_timeout'};
  if(new TextEncoder().encode(system+data).length>limits.inputBytes)return {error:'generation_input_budget'};
  const signal=AbortSignal.timeout(remaining);let usage;
  try{
    const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY.trim(),'Content-Type':'application/json'},body:JSON.stringify({model:model.trim(),store:false,max_output_tokens:limits.outputTokens,input:[{role:'system',content:system},{role:'user',content:data}],text:{format}}),signal});
    if(!response.ok){await response.body?.cancel();return {error:response.status===429?'openai_rate_limit':'openai_failure'};}
    const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>limits.responseBytes){await reader.cancel();return {error:'openai_oversized'};}text+=decoder.decode(value,{stream:true});}
    const result=JSON.parse(text+decoder.decode());
    if(Number.isSafeInteger(result.usage?.input_tokens)&&result.usage.input_tokens>=0&&Number.isSafeInteger(result.usage?.output_tokens)&&result.usage.output_tokens>=0)usage={input:result.usage.input_tokens,output:result.usage.output_tokens};
    if(result.status==='incomplete')return {error:'openai_incomplete',usage};
    if(result.status!=='completed'||!Array.isArray(result.output))return {error:'openai_failure',usage};
    const contents=result.output.filter(item=>item?.type==='message').flatMap(item=>Array.isArray(item.content)?item.content:[]);
    if(contents.some(item=>item?.type==='refusal'))return {error:'openai_refusal',usage};
    const parts=contents.filter(item=>item?.type==='output_text');if(parts.length!==1||typeof parts[0].text!=='string')return {error:'openai_invalid',usage};
    return {data:JSON.parse(parts[0].text),usage};
  }catch{return {error:signal.aborted?'openai_timeout':'openai_invalid',usage};}
}
