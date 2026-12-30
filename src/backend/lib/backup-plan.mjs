// Builds a non-destructive merge plan without writing to the database.
import { deckKey, cardKey, sameVocabulary, LIMITS, ImportError, MAX_BACKUP_BYTES, byteLength } from './backup-format.mjs';

export async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
}

async function mappedId(owner,type,id) {
  const hash = await digest(JSON.stringify([owner,type,id]));
  return hash.slice(0,8)+'-'+hash.slice(8,12)+'-'+hash.slice(12,16)+'-'+hash.slice(16,20)+'-'+hash.slice(20,32);
}

export async function planImport(owner, incoming, current, {csv = false, errors = []} = {}) {
  const changes = { decks:[],cards:[],reviews:[] };
  const summary = Object.fromEntries(Object.keys(changes).map(key => [key,{
    total:incoming[key].length,new:0,duplicates:0,conflicts:0,invalid:0,skipped:0,
  }]));
  summary.cards.invalid = errors.length;
  summary.cards.total += errors.length;
  let crossDeckWarnings = 0;
  let details = [];
  const count = (kind,status) => {
    summary[kind][status]++;
    if (status !== 'new') summary[kind].skipped++;
  };
  summary.cards.skipped += errors.length;
  const ids = {};
  for (const type of Object.keys(changes)) {
    ids[type] = new Map(await Promise.all(incoming[type].map(async row =>
      [row.id,csv ? crypto.randomUUID() : await mappedId(owner,type,row.id)])));
  }
  const decksById = new Map(current.decks.map(row=>[row.id,row]));
  const claimed = new Set();
  const deckMap = new Map();
  for (const deck of incoming.decks) {
    const mapped = ids.decks.get(deck.id);
    const known = decksById.get(mapped);
    const original = decksById.get(deck.id);
    const match = known ?? (original && deckKey(original) === deckKey(deck) ? original : undefined) ??
      current.decks.find(row=>!claimed.has(row.id) && deckKey(row)===deckKey(deck));
    if (match) {
      if (deckKey(match)!==deckKey(deck)) { count('decks','conflicts'); details.push('A previously imported deck was renamed or changed. Its incoming records were skipped.'); continue; }
      count('decks','duplicates');
      deckMap.set(deck.id,match.id);
      claimed.add(match.id);
    } else {
      count('decks','new');
      changes.decks.push({...deck,id:mapped});
      deckMap.set(deck.id,mapped);
    }
  }
  const byId = new Map(current.cards.map(row=>[row.id,row]));
  const fronts = new Map();
  const locations = new Map();
  function add(card) {
    const front = cardKey(card);
    const key = JSON.stringify([card.deck_id,front]);
    if (!fronts.has(key)) fronts.set(key,[]);
    fronts.get(key).push(card);
    if (!locations.has(front)) locations.set(front,new Set());
    locations.get(front).add(card.deck_id);
  }
  current.cards.forEach(add);
  const cardMap = new Map();
  for (const card of incoming.cards) {
    const deckId = deckMap.get(card.deck_id);
    if (!deckId) { count('cards','conflicts'); continue; }
    const front = cardKey(card);
    if ([...(locations.get(front) ?? [])].some(id=>id!==deckId)) crossDeckWarnings++;
    const matches = fronts.get(JSON.stringify([deckId,front])) ?? [];
    const known = byId.get(ids.cards.get(card.id));
    const exact = matches.find(row=>sameVocabulary(row,card));
    const match = known ?? exact;
    if (match && match.deck_id===deckId && sameVocabulary(match,card)) {
      count('cards','duplicates');
      cardMap.set(card.id,{ id:match.id,deckId,created:false });
    } else if (match || matches.length) {
      count('cards','conflicts');
      if (details.length < 50) details.push('Card conflict: '+card.front.slice(0,100));
    } else {
      const row = {...card,id:ids.cards.get(card.id),deck_id:deckId};
      count('cards','new');
      changes.cards.push(row);
      add(row);
      cardMap.set(card.id,{id:row.id,deckId,created:true});
    }
  }
  const existingReviews = new Map(current.reviews.map(row=>[row.id,row]));
  for (const review of incoming.reviews) {
    const card = cardMap.get(review.card_id);
    const mapped = ids.reviews.get(review.id);
    if (card?.created) {
      count('reviews','new');
      changes.reviews.push({...review,id:mapped,card_id:card.id,deck_id:card.deckId});
    } else if (card && [mapped,review.id].some(id=> {
      const existing = existingReviews.get(id);
      return existing?.card_id===card.id && existing.reviewed_at===review.reviewed_at && existing.rating===review.rating;
    })) count('reviews','duplicates');
    else count('reviews','conflicts');
  }
  if (Object.keys(changes).some(key=>current[key].length+changes[key].length>LIMITS[key]) ||
      byteLength(JSON.stringify(Object.fromEntries(Object.keys(changes).map(key=>[key,[...current[key],...changes[key]]])))) > MAX_BACKUP_BYTES)
    throw new ImportError('The merged library would exceed the supported backup limits.',413);
  return {changes,summary,crossDeckWarnings,details,errors};
}
