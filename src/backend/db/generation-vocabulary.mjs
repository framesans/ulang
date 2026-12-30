// Reads vocabulary in bounded pages for local duplicate checks and detects changed destination content.
import {GENERATION_LIMITS as limits,DEFAULT_SOURCE_LANG,DEFAULT_TARGET_LANG} from '../config.mjs';
import {GenerationError} from '../lib/generation/input.mjs';
import {pairKey,vocabularyKey} from '../lib/generation/quality.mjs';
import {digest} from '../lib/backup-plan.mjs';
export async function generationVocabulary(db,owner,id){
  const [decks,version]=await db.batch([
    db.prepare('SELECT id,name,COALESCE(source_lang,?) AS source_lang,COALESCE(target_lang,?) AS target_lang FROM decks WHERE owner=? AND id=?').bind(DEFAULT_SOURCE_LANG,DEFAULT_TARGET_LANG,owner,id),
    db.prepare('SELECT COALESCE((SELECT version FROM library_versions WHERE owner=?),0) AS version').bind(owner),
  ]);
  const deck=decks.results[0];if(!deck)throw new GenerationError('deck_not_found',404);
  const pairs=new Set(),fronts=new Set(),stamps=[];let cursor='';
  for(;;){
    const {results}=await db.prepare('SELECT id,front,back,revision FROM cards WHERE deck_id=? AND id>? ORDER BY id LIMIT ?').bind(id,cursor,limits.pageSize).all();
    for(const card of results){if(stamps.length>=limits.deckCards)throw new GenerationError('generation_deck_limit',413);stamps.push([card.id,card.revision]);if(card.front.length<=4000&&card.back.length<=4000){const key=pairKey(card,deck),front=vocabularyKey(card.front,deck.source_lang);if(key.length<=500)pairs.add(key);if(front.length<=100)fronts.add(front);}}
    if(results.length<limits.pageSize)break;cursor=results.at(-1).id;
  }
  const {results:[last]}=await db.prepare('SELECT COALESCE((SELECT version FROM library_versions WHERE owner=?),0) AS version').bind(owner).all();
  if(last.version!==version.results[0].version)throw new GenerationError('deck_changed',409);
  return {deck,pairs,fronts,version:last.version,stamp:await digest(JSON.stringify([owner,deck,stamps]))};
}
