// Serves private dashboard, settings, search and unscheduled practice selections.
import { dashboard, vocabularyPage } from '../db/learning.mjs';
import { getPreferences, savePreferences, initializePreferences } from '../db/preferences.mjs';
import { calendar } from './study.mjs';
import { validatePreferences, practiceModes } from '../lib/preferences.mjs';
import { eligible } from '../../shared/practice.mjs';
import { json } from '../lib/responses.mjs';

export async function learningPreferences(db,owner,body) {
  if (body === undefined) return json(await getPreferences(db,owner));
  let values;
  try { values=validatePreferences(body); } catch(error) {return json({error:error.message},400);}
  return json(await savePreferences(db,owner,values));
}
export async function initializeLearning(db,owner,body) {
  try {
    if(Object.keys(body).length!==1||!Object.hasOwn(body,'time_zone'))throw new Error('Provide a learning timezone.');
    validatePreferences(body);
  } catch(error) {return json({error:error.message},400);}
  return json(await initializePreferences(db,owner,body.time_zone));
}
export async function todayDashboard(db,owner,params) {
  const now=Date.now(), day=await calendar(db,owner,params.get('time_zone'),now);
  if (!day) return json({error:'Choose a valid timezone.'},400);
  return json(await dashboard(db,owner,day,now,await getPreferences(db,owner)));
}
class InputError extends Error {}
function filters(params) {
  const decks=params.getAll('deck');
  if (decks.length>100 || decks.some(id=>!id || id.length>36)) throw new InputError('Choose valid decks.');
  const query=(params.get('q')??'').trim();
  if(query.length>200) throw new InputError('Search must be 200 characters or fewer.');
  return {decks,query,difficult:params.get('difficult')==='true'};
}
export async function searchVocabulary(db,owner,params) {
  try {
    const offset=Number(params.get('offset')??0);
    if (!Number.isSafeInteger(offset)||offset<0||offset>1000000) throw new InputError('Invalid page.');
    const options=filters(params);
    if(!options.query) {
      const cards=await vocabularyPage(db,owner,{...options,offset,limit:101});
      return json({cards:cards.slice(0,100),next_offset:cards.length>100?offset+100:null});
    }
    // SQLite's lower() only folds ASCII; compare Unicode text in bounded pages.
    const query=options.query.normalize('NFC').toLowerCase(),cards=[];
    let scanned=0,matched=0;
    while(cards.length<101) {
      const page=await vocabularyPage(db,owner,{...options,query:'',offset:scanned,limit:250});
      for(const card of page) {
        if(![card.front,card.back].some(text=>text.normalize('NFC').toLowerCase().includes(query)))continue;
        if(matched++>=offset)cards.push(card);
        if(cards.length===101)break;
      }
      if(page.length<250)break;
      scanned+=250;
    }
    return json({cards:cards.slice(0,100),next_offset:cards.length>100?offset+100:null});
  } catch(error) {if(error instanceof InputError)return json({error:error.message},400);throw error;}
}
export async function practiceSelection(db,owner,params) {
  try {
    const mode=params.get('mode')??'flashcards', listening=params.get('listening')??'vocabulary';
    const size=Number(params.get('size')??10), order=params.get('order')??'random';
    if(!practiceModes.includes(mode)||!['vocabulary','example'].includes(listening)||!['random','original'].includes(order)||!Number.isInteger(size)||size<1||size>100)
      throw new InputError('Choose a valid practice mode, order and size (1–100).');
    const options=filters(params), cards=[];
    const audioLanguages=params.has('local_lang')?params.getAll('local_lang'):null;
    if(audioLanguages?.some(language=>!['de','en','id','none'].includes(language)))throw new InputError('Choose supported local voice languages.');
    const playFields={vocabulary:params.get('play_vocabulary')!=='false',translation:params.get('play_translation')!=='false',example:params.get('play_example')!=='false'};
    if(mode==='hands-free'&&!Object.values(playFields).some(Boolean))throw new InputError('Enable a playback field.');
    let total=0,offset=0;
    // Scan bounded pages for exact eligibility; reservoir sampling keeps memory bounded.
    while(true) {
      const page=await vocabularyPage(db,owner,{...options,offset,limit:250});
      for(const card of page) {
        if(!eligible(card,mode,listening)) continue;
        if(mode==='hands-free') {
          const source=playFields.vocabulary||(playFields.example&&card.example?.trim());
          const translation=playFields.translation&&card.back?.trim();
          if(!source&&!translation)continue;
          if(audioLanguages&&((source&&!audioLanguages.includes(card.source_lang))||(translation&&!audioLanguages.includes(card.target_lang))))continue;
        } else if(audioLanguages&&!audioLanguages.includes(card.source_lang))continue;
        total++;
        if(cards.length<size) cards.push(card);
        else if(order==='random') {
          const slot=Math.floor(Math.random()*total);
          if(slot<size) cards[slot]=card;
        }
      }
      if(page.length<250) break;
      offset+=250;
    }
    if(order==='random') for(let i=cards.length-1;i>0;i--) {
      const j=Math.floor(Math.random()*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];
    }
    return json({cards,total,mode});
  } catch(error) {if(error instanceof InputError)return json({error:error.message},400);throw error;}
}
