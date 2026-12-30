// Generates a preview and saves reviewed cards through a separate request.
import {MAX_BULK_CARDS,CARD_FIELD_LIMITS} from '../config.mjs';
import { getFrontSnapshot, insertImportedCards } from '../db/cards.mjs';
import { findDeck } from '../db/decks.mjs';
import { generatePreview } from '../lib/generation/pipeline.mjs';
import { GenerationError } from '../lib/generation/input.mjs';
import { saveGeneratedCards,recheckPreview,validateEditedCards } from '../db/generation-save.mjs';
import { cleanImportCards } from '../lib/import-cards.mjs';
import { json } from '../lib/responses.mjs';

export async function generateCards(db,owner,body,context){
  try{return json(await generatePreview(db,owner,body,context));}
  catch(error){if(error instanceof GenerationError)return json({error:error.code,code:error.code},error.status);throw error;}
}

export async function saveBulkCards(db, owner, body, { deckId }) {
  if(body.deck_stamp!==undefined||body.operation_id!==undefined){try{return json(await saveGeneratedCards(db,owner,deckId,body),201);}catch(error){if(error instanceof GenerationError)return json({error:error.code,code:error.code},error.status);throw error;}}
  if (!Array.isArray(body.cards) || !body.cards.length || body.cards.length > MAX_BULK_CARDS) {
    return json({ error: 'invalid_batch' }, 400);
  }
  if (!await findDeck(db, owner, deckId)) return json({ error: 'deck_not_found' }, 404);

  // Older clients may omit optional fields; invalid edits still fail instead of being silently truncated.
  let edited;
  try{edited=validateEditedCards(body.cards.map(raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new GenerationError('invalid_batch');
    return Object.fromEntries(Object.keys(CARD_FIELD_LIMITS).map(field=>[field,raw[field]??'']));
  }));}catch(error){if(error instanceof GenerationError)return json({error:error.code},error.status);throw error;}

  const frontSnapshot = await getFrontSnapshot(db, deckId);
  const cards = cleanImportCards(edited, JSON.parse(frontSnapshot));
  if (!cards.length) return json({ cards: [] });
  const saved = await insertImportedCards(db, owner, deckId, cards, frontSnapshot);
  if (!saved.length) return json({ error: 'deck_changed' }, 409);
  return json({ cards: saved }, 201);
}

export async function recheckGeneratedCards(db,owner,body,{deckId}){
  try{return json(await recheckPreview(db,owner,deckId,body));}catch(error){if(error instanceof GenerationError)return json({error:error.code,code:error.code},error.status);throw error;}
}
