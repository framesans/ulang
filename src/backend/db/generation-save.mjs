// Saves a reviewed preview atomically with a content stamp and metadata-only idempotency receipt.
import {CARD_FIELD_LIMITS,MAX_BULK_CARDS,GENERATION_LIMITS as limits} from '../config.mjs';
import {GenerationError,normalized,uuid,validText} from '../lib/generation/input.mjs';
import {pairKey} from '../lib/generation/quality.mjs';
import {digest} from '../lib/backup-plan.mjs';
import {generationVocabulary} from './generation-vocabulary.mjs';
const first=async stmt=>(await stmt.all()).results[0];
const recentSaves=(db,owner,cutoff)=>first(db.prepare('SELECT COUNT(*) AS count FROM ai_save_receipts WHERE owner=? AND created_at>?').bind(owner,cutoff));
async function receipt(db,owner,operation,hash){
  const row=await first(db.prepare('SELECT * FROM ai_save_receipts WHERE owner=? AND operation_id=?').bind(owner,operation));if(!row)return null;
  if(row.request_hash!==hash)throw new GenerationError('save_conflict',409);
  const {results}=await db.prepare('SELECT c.id,c.deck_id,c.front,c.back,c.example,c.example_translation,c.note FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner=? AND c.id IN (SELECT value FROM json_each(?))').bind(owner,row.card_ids).all();
  return {cards:results,saved_count:JSON.parse(row.card_ids).length,replayed:true};
}
export async function saveGeneratedCards(db,owner,deckId,body){
  if(Object.keys(body).some(key=>!['cards','deck_stamp','operation_id'].includes(key))||!uuid(body.operation_id)||typeof body.deck_stamp!=='string'||body.deck_stamp.length!==64||!Array.isArray(body.cards)||!body.cards.length||body.cards.length>MAX_BULK_CARDS)throw new GenerationError('invalid_batch');
  const cards=validateEditedCards(body.cards);
  const hash=await digest(JSON.stringify([owner,deckId,body])),previous=await receipt(db,owner,body.operation_id,hash);if(previous)return previous;
  const now=Date.now(),cutoff=now-3600000;
  if((await recentSaves(db,owner,cutoff)).count>=limits.savesPerHour)throw new GenerationError('save_rate_limit',429);
  const snapshot=await generationVocabulary(db,owner,deckId);if(snapshot.stamp!==body.deck_stamp)throw new GenerationError('deck_changed',409);
  const seen=new Set(snapshot.pairs),rows=[];
  for(const card of cards){const key=pairKey(card,snapshot.deck);if(seen.has(key))continue;seen.add(key);rows.push({...card,id:crypto.randomUUID(),deck_id:deckId,created_at:Date.now()});}
  const guard=crypto.randomUUID(),fields=['id','deck_id',...Object.keys(CARD_FIELD_LIMITS),'created_at'];
  try{await db.batch([
    db.prepare('DELETE FROM ai_save_receipts WHERE rowid IN (SELECT rowid FROM ai_save_receipts WHERE created_at<? ORDER BY created_at LIMIT 500)').bind(now-limits.retentionDays*86400000),
    db.prepare('INSERT INTO import_guard(id,valid) VALUES (?,COALESCE((SELECT version FROM library_versions WHERE owner=?),0)=? AND EXISTS(SELECT 1 FROM decks WHERE owner=? AND id=?) AND (SELECT COUNT(*) FROM ai_save_receipts WHERE owner=? AND created_at>?)<?)').bind(guard,owner,snapshot.version,owner,deckId,owner,cutoff,limits.savesPerHour),
    db.prepare(`INSERT INTO cards(${fields.join(',')}) SELECT ${fields.map(field=>"json_extract(value,'$."+field+"')").join(',')} FROM json_each(?)`).bind(JSON.stringify(rows)),
    db.prepare('INSERT INTO ai_save_receipts(owner,operation_id,request_hash,card_ids,created_at) VALUES (?,?,?,?,?)').bind(owner,body.operation_id,hash,JSON.stringify(rows.map(card=>card.id)),Date.now()),
    db.prepare('DELETE FROM import_guard WHERE id=?').bind(guard),
  ]);}catch{const saved=await receipt(db,owner,body.operation_id,hash);if(saved)return saved;if((await recentSaves(db,owner,cutoff)).count>=limits.savesPerHour)throw new GenerationError('save_rate_limit',429);throw new GenerationError('deck_changed',409);}
  return {cards:rows,saved_count:rows.length,replayed:false};
}

export function validateEditedCards(values){
  if(!Array.isArray(values)||values.length>MAX_BULK_CARDS)throw new GenerationError('invalid_batch');
  return values.map(raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==5||Object.keys(raw).some(key=>!Object.hasOwn(CARD_FIELD_LIMITS,key)))throw new GenerationError('invalid_batch');
    const card={};for(const [field,max] of Object.entries(CARD_FIELD_LIMITS)){if(!validText(raw[field])||raw[field].length>max)throw new GenerationError('invalid_batch');card[field]=normalized(raw[field]);}
    if(!card.front||!card.back)throw new GenerationError('invalid_batch');return card;
  });
}

export async function recheckPreview(db,owner,deckId,body){
  if(Object.keys(body).some(key=>!['cards','source_lang','target_lang'].includes(key)))throw new GenerationError('invalid_batch');
  const cards=validateEditedCards(body.cards),snapshot=await generationVocabulary(db,owner,deckId);
  if(body.source_lang!==snapshot.deck.source_lang||body.target_lang!==snapshot.deck.target_lang)throw new GenerationError('deck_languages_changed',409);
  const seen=new Set(snapshot.pairs),duplicates=[];
  cards.forEach((card,index)=>{const key=pairKey(card,snapshot.deck);if(seen.has(key))duplicates.push(index);seen.add(key);});
  return {deck:snapshot.deck,deck_stamp:snapshot.stamp,duplicate_indices:duplicates};
}
