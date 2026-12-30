// Applies conservative structural checks; language meaning and grammatical gender remain semantic judgments.
import {CARD_FIELD_LIMITS} from '../../config.mjs';
import {normalized,validText} from './input.mjs';
import {cardProperties,categories,nounForms} from './schema.mjs';
export const vocabularyKey=(value,language)=>language==='de'?normalized(value):normalized(value).toLowerCase();
export const pairKey=(card,deck)=>JSON.stringify([vocabularyKey(card.front,deck.source_lang),vocabularyKey(card.back,deck.target_lang)]);
export function validateCandidate(raw,input,deck){
  const reject=reason=>({rejected:reason});
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==Object.keys(cardProperties).length||Object.keys(raw).some(key=>!Object.hasOwn(cardProperties,key)))return reject('invalid_fields');
  const card={};
  for(const [key,max] of Object.entries(CARD_FIELD_LIMITS)){
    if(!validText(raw[key])||raw[key].length>max)return reject('field_length_or_type');
    card[key]=normalized(raw[key]);if(key!=='note'&&!card[key])return reject('empty_field');
  }
  if(!categories.includes(raw.category)||!nounForms.includes(raw.noun_form)||input.type!=='mixed'&&raw.category!==input.type&&!(input.type==='noun'&&raw.category==='proper_noun'))return reject('category');
  if(!['noun','proper_noun'].includes(raw.category)&&raw.noun_form!=='not_applicable'||raw.category==='proper_noun'&&!['proper','exception'].includes(raw.noun_form))return reject('noun_form');
  if(raw.source_lang!==deck.source_lang||raw.target_lang!==deck.target_lang)return reject('language_metadata');
  if(!validText(raw.evidence)||raw.evidence.length>300)return reject('evidence');
  if(input.mode==='text'&&(!normalized(raw.evidence)||!normalized(input.content).includes(normalized(raw.evidence))))return reject('unsupported_source');
  if(input.mode==='text'){const term=normalized(card.front).replace(deck.source_lang==='de'?/^(der|die|das)\s+/iu:/^$/u,'').toLowerCase(),quote=normalized(raw.evidence).toLowerCase();
    let at=quote.indexOf(term),supported=false;while(at>=0){const before=[...quote.slice(0,at)].at(-1)??'',after=[...quote.slice(at+term.length)][0]??'';if(!/[\p{L}\p{M}\p{N}]/u.test(before)&&!/[\p{L}\p{M}\p{N}]/u.test(after)){supported=true;break;}at=quote.indexOf(term,at+1);}if(!supported)return reject('unsupported_dictionary_form');}
  if(input.mode==='topic'&&raw.evidence!=='')return reject('evidence');
  if(input.exclude&&vocabularyKey(card.front,deck.source_lang)===vocabularyKey(input.exclude,deck.source_lang))return reject('excluded_front');
  const warnings=[];
  if(deck.source_lang==='de'&&raw.category==='noun'){
    if(raw.noun_form==='common'||raw.noun_form==='plural'){
      const match=/^(der|die|das)\s+(.+)$/u.exec(card.front);
      if(!match||!/^\p{Lu}/u.test(match[2])||raw.noun_form==='plural'&&match[1]!=='die')return reject('german_noun_structure');
      warnings.push('Article format checked; grammatical gender still needs review.');
    }else if(['proper','exception'].includes(raw.noun_form))warnings.push('Declared noun exception: verify article usage manually.');
    else return reject('noun_form');
  }
  if(raw.category==='proper_noun')warnings.push('Proper name: check that it serves your learning goal.');
  if(deck.source_lang!==deck.target_lang&&card.example===card.example_translation)warnings.push('Example and translation are identical; verify the translation.');
  if(deck.source_lang!==deck.target_lang&&card.front===card.back)warnings.push('Identical front and translation may be a valid loanword or name; review it.');
  return {candidate:{...raw,...card,evidence:normalized(raw.evidence)},card,warnings};
}
export function selectCandidates(raws,input,deck,existing,accepted=[],stats={duplicates:0,rejected:0,reasons:{}}){
  const seen=new Set([...existing.pairs,...accepted.map(item=>pairKey(item.card,deck))]);
  const fronts=new Set([...existing.fronts,...accepted.map(item=>vocabularyKey(item.card.front,deck.source_lang))]);
  const result=[...accepted];
  for(const raw of raws){
    const checked=validateCandidate(raw,input,deck);
    if(checked.rejected){stats.rejected++;stats.reasons[checked.rejected]=(stats.reasons[checked.rejected]??0)+1;continue;}
    const key=pairKey(checked.card,deck),front=vocabularyKey(checked.card.front,deck.source_lang);
    if(seen.has(key)){stats.duplicates++;continue;}
    if(fronts.has(front))checked.warnings.push('This front has another translation. It may be a valid homograph; review before saving.');
    seen.add(key);fronts.add(front);result.push(checked);
  }
  return result;
}
