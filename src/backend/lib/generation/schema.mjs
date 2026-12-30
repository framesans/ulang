// Defines strict generation metadata and bounded verification decisions independently of stored card fields.
import {CARD_FIELD_LIMITS,LANGUAGES,GENERATION_LIMITS} from '../../config.mjs';
export const categories=['noun','verb','adjective','phrase','other','proper_noun'];
export const nounForms=['common','plural','proper','exception','not_applicable'];
export const cardProperties={...Object.fromEntries(Object.keys(CARD_FIELD_LIMITS).map(key=>[key,{type:'string'}])),category:{type:'string',enum:categories},noun_form:{type:'string',enum:nounForms},source_lang:{type:'string',enum:Object.keys(LANGUAGES)},target_lang:{type:'string',enum:Object.keys(LANGUAGES)},evidence:{type:'string'}};
export const candidateSchema={type:'object',properties:cardProperties,required:Object.keys(cardProperties),additionalProperties:false};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const generationFormat={type:'json_schema',name:'vocabulary_candidates',strict:true,schema:object({cards:{type:'array',maxItems:GENERATION_LIMITS.candidates,items:candidateSchema}})};
export const reasons=['none','relevance','translation','grammar','example','difficulty','language'];
export const verificationFormat={type:'json_schema',name:'vocabulary_verification',strict:true,schema:object({decisions:{type:'array',maxItems:GENERATION_LIMITS.candidates,items:object({index:{type:'integer'},action:{type:'string',enum:['keep','correct','remove']},reason:{type:'string',enum:reasons},card:{anyOf:[candidateSchema,{type:'null'}]}})}})};
