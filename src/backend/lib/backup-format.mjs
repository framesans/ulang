// Defines portable backup fields, limits and deterministic vocabulary comparison.
import { LANGUAGES, DEFAULT_SOURCE_LANG, DEFAULT_TARGET_LANG, MAX_INTERVAL_DAYS, MIN_EASE } from '../config.mjs';

export const MAX_BACKUP_BYTES = 512 * 1024;
export const LIMITS = { decks: 100, cards: 1000, reviews: 4000 };
export const deckFields = ['id','name','source_lang','target_lang'];
export const cardFields = ['id','deck_id','front','back','example','example_translation','note','created_at','due_at','interval_days','ease','reps','lapses','last_reviewed_at'];
export const reviewFields = ['id','card_id','deck_id','rating','reviewed_at','interval_before','interval_after','ease_after'];
const normalizedText = value => value.normalize('NFC').trim().replace(/\s+/gu,' ');
export const normalize = value => normalizedText(value).toLowerCase();
export const pick = (record, fields) => Object.fromEntries(fields.map(field => [field, record[field]]));
export const byteLength = value => new TextEncoder().encode(value).length;

export class ImportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const invalid = message => { throw new ImportError(message); };
const text = (value, max, required = false) => typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
const identifier = value => text(value, 100, true);
const timestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
const nullableTime = value => value === null || timestamp(value);
const number = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const lang = value => value === null || typeof value === 'string' && Object.hasOwn(LANGUAGES,value);

function requireFields(record, fields) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).length !== fields.length || fields.some(key => !Object.hasOwn(record,key)))
    invalid('The backup contains unsupported or missing fields.');
}

export function rejectPollution(value, depth = 0) {
  if (depth > 20) invalid('The file is nested too deeply.');
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (['__proto__','constructor','prototype'].includes(key)) invalid('The file contains an unsupported property.');
    rejectPollution(value[key],depth+1);
  }
}

function collection(data, key, fields, validate) {
  const values = data[key];
  if (!Array.isArray(values) || values.length > LIMITS[key]) invalid('Unsupported number of ' + key + '.');
  const ids = new Set();
  for (const row of values) {
    requireFields(row,fields);
    if (!identifier(row.id) || ids.has(row.id) || !validate(row)) invalid('Invalid or repeated record in ' + key + '.');
    ids.add(row.id);
  }
  return ids;
}

export function validateBackup(data) {
  rejectPollution(data);
  requireFields(data,['app','version','exported_at','decks','cards','reviews']);
  if (data.app !== 'recall-flashcards' || data.version !== 1) invalid('Unsupported Recall backup version.');
  if (!timestamp(data.exported_at)) invalid('Invalid export timestamp.');
  if (byteLength(JSON.stringify(data)) > MAX_BACKUP_BYTES) invalid('Backup exceeds the 512 KiB limit.');
  const decks = collection(data,'decks',deckFields,d => text(d.name,80,true) && lang(d.source_lang) && lang(d.target_lang));
  const cardDecks = new Map();
  collection(data,'cards',cardFields,c => {
    cardDecks.set(c.id,c.deck_id);
    return decks.has(c.deck_id) && text(c.front,4000,true) && text(c.back,4000,true) &&
      ['example','example_translation','note'].every(field => c[field] === null || text(c[field],4000)) &&
      timestamp(c.created_at) && nullableTime(c.due_at) && nullableTime(c.last_reviewed_at) &&
      number(c.interval_days,0,MAX_INTERVAL_DAYS) && number(c.ease,MIN_EASE,10000) &&
      integer(c.reps) && integer(c.lapses);
  });
  collection(data,'reviews',reviewFields,r => cardDecks.has(r.card_id) && cardDecks.get(r.card_id) === r.deck_id &&
    ['again','hard','good','easy'].includes(r.rating) && timestamp(r.reviewed_at) &&
    number(r.interval_before,0,MAX_INTERVAL_DAYS) && number(r.interval_after,0,MAX_INTERVAL_DAYS) &&
    number(r.ease_after,MIN_EASE,10000));
  return data;
}

export const deckKey = d => JSON.stringify([normalize(d.name),d.source_lang ?? DEFAULT_SOURCE_LANG,d.target_lang ?? DEFAULT_TARGET_LANG]);
export const cardKey = c => normalize(c.front);
export const sameVocabulary = (a,b) => cardKey(a) === cardKey(b) && ['back','example','example_translation','note'].every(field =>
  normalizedText(a[field] ?? '') === normalizedText(b[field] ?? ''));
