// Keeps the former text-prompt helper compatible; duplicate checks now stay in the local database.
import {textPrompt} from './generation/prompts.mjs';
export function flashcardPrompt({sourceLang,targetLang,level,count}){return textPrompt({level,type:'mixed'},{source_lang:sourceLang,target_lang:targetLang},count);}
