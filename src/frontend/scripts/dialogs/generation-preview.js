// Renders editable, text-safe drafts and local pronunciation without submitting generated cards automatically.
import {element,button} from '../components/elements.js';
import {speech} from '../audio/speech.js';
import {deviceSettings} from '../utils/device-settings.js';
export function draftRow(card,warnings,limits,{deck,onChange,onRemove,onRegenerate,onStatus}){
  const row=element('li'),fieldset=element('fieldset'),legend=element('legend'),label=element('label'),checkbox=element('input');checkbox.type='checkbox';checkbox.checked=true;
  label.append(checkbox,'Select draft');legend.append(label);const fields=element('div',undefined,'import-review-fields'),inputs={},notices=element('ul',undefined,'quality-warnings');
  for(const [key,name] of Object.entries({front:'Front',back:'Translation',example:'Example',example_translation:'Example translation',note:'Note'})){
    const wrap=element('label',name),input=element('textarea');input.rows=2;input.maxLength=limits[key];input.value=card[key];input.required=['front','back'].includes(key);input.oninput=onChange;inputs[key]=input;wrap.append(input);fields.append(wrap);
  }
  checkbox.onchange=onChange;
  const actions=element('div',undefined,'actions');
  async function pronounce(field,language){const settings=deviceSettings(),result=await speech().speak(inputs[field].value,language,{speed:settings.speed,preferred:settings.voices[language]});onStatus(result.status==='ended'?'Local pronunciation complete.':result.message??'Playback stopped.');}
  actions.append(button('Play source',()=>void pronounce('front',deck.source_lang)),button('Play translation',()=>void pronounce('back',deck.target_lang)),button('Regenerate (uses API credits)',onRegenerate),button('Remove draft',onRemove));
  fieldset.append(legend,fields,notices,actions);row.append(fieldset);
  const draft={row,fieldset,checkbox,inputs,warnings:[...warnings],notices,read:()=>Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]))};
  return draft;
}
export function refreshDraftWarnings(rows,sourceLang,targetLang){
  const norm=(value,lang)=>{const normalized=value.normalize('NFC').trim().replace(/\s+/gu,' ');return lang==='de'?normalized:normalized.toLowerCase();};
  const seen=new Set(),fronts=new Set();
  for(const row of rows){const card=row.read(),front=norm(card.front,sourceLang),key=JSON.stringify([front,norm(card.back,targetLang)]),messages=[...row.warnings];
    if(seen.has(key))messages.push('Duplicate within these drafts; only one copy will be saved.');else if(fronts.has(front))messages.push('Same front, different translation: review this possible homograph.');
    seen.add(key);fronts.add(front);row.notices.replaceChildren(...messages.map(text=>element('li',text)));
  }
}
