// Validates generation choices without accepting client-controlled models, owners or upstream URLs.
import {DEFAULT_COUNT,MAX_COUNT,DEFAULT_LEVEL,LEVELS,MAX_TEXT_CHARS,GENERATION_LIMITS,VOCABULARY_TYPES} from '../../config.mjs';
export class GenerationError extends Error{constructor(code,status=400){super(code);this.code=code;this.status=status;}}
export const normalized=value=>value.normalize('NFC').trim().replace(/\s+/gu,' ');
export const validText=value=>typeof value==='string'&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cs}]/u.test(value);
export const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
export function readGeneration(body){
  const allowed=['mode','text','topic','count','level','vocabulary_type','context','quality','operation_id','exclude_front'];
  if(Object.keys(body).some(key=>!allowed.includes(key)))throw new GenerationError('unsupported_fields');
  const mode=body.mode??'text',quality=body.quality??'standard',type=body.vocabulary_type??'mixed',level=body.level??DEFAULT_LEVEL;
  if(!['text','topic'].includes(mode))throw new GenerationError('unsupported_mode');
  if(!['standard','enhanced'].includes(quality)||!VOCABULARY_TYPES.includes(type))throw new GenerationError('invalid_options');
  if(!LEVELS.includes(level))throw new GenerationError('invalid_level');
  const raw=body[mode];if(typeof raw!=='string'||!raw.trim())throw new GenerationError('empty_'+mode);
  if(raw.length>(mode==='text'?MAX_TEXT_CHARS:GENERATION_LIMITS.topicChars))throw new GenerationError(mode+'_too_long');
  if(!validText(raw))throw new GenerationError('invalid_text');
  let count=body.count??DEFAULT_COUNT;if(!Number.isFinite(count))throw new GenerationError('invalid_count');
  if(mode==='topic'&&(!Number.isInteger(count)||count<1||count>MAX_COUNT))throw new GenerationError('invalid_count');
  count=Math.min(MAX_COUNT,Math.max(1,Math.trunc(count)));
  const context=body.context??'';if(!validText(context)||context.length>GENERATION_LIMITS.contextChars)throw new GenerationError('invalid_context');
  const exclude=body.exclude_front??'';if(!validText(exclude)||exclude.length>100||exclude&&count!==1)throw new GenerationError('invalid_regeneration');
  const operation_id=body.operation_id??crypto.randomUUID();if(!uuid(operation_id))throw new GenerationError('invalid_operation');
  return {mode,quality,type,level,count,content:raw.normalize('NFC').trim(),context:context.normalize('NFC').trim(),exclude:normalized(exclude),operation_id};
}
