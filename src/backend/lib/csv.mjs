// Parses quoted UTF-8 CSV and escapes spreadsheet formulas on export.
import { LANGUAGES, DEFAULT_SOURCE_LANG, DEFAULT_TARGET_LANG, STARTING_EASE } from '../config.mjs';
import { ImportError, LIMITS, MAX_BACKUP_BYTES, byteLength, deckKey } from './backup-format.mjs';

export const headers = ['deck','source_lang','target_lang','front','back','example','example_translation','note'];

export function parseCSV(text) {
  if (typeof text !== 'string' || byteLength(text) > MAX_BACKUP_BYTES) throw new ImportError('CSV exceeds the 512 KiB limit.');
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  function endField() {
    row.push(field); field = ''; closed = false;
  }
  function endRow() {
    endField();
    if (row.some(value => value !== '')) rows.push(row);
    if (rows.length > LIMITS.cards + 1) throw new ImportError('CSV has too many rows.');
    row = [];
  }
  text = text.replace(/^\uFEFF/,'');
  for (let i=0;i<text.length;i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i+1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === ',') endField();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i+1] === '\n') i++;
      endRow();
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === '"' || closed) throw new ImportError('Malformed CSV quoting.');
    else field += char;
  }
  if (quoted) throw new ImportError('CSV contains an unclosed quoted field.');
  if (field || row.length || closed) endRow();
  return rows;
}

function safeField(value) {
  const raw = String(value ?? '');
  const normalized = raw.normalize('NFKC').replace(/^[\p{White_Space}\p{Cc}\p{Cf}]+/u,'');
  const safe = /^[=+\-@−]/u.test(normalized) || /^[\p{White_Space}]*[\p{Cc}\p{Cf}]/u.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g,'""') + '"';
}

export function serializeCSVRows(rows){return rows.map(row=>row.map(safeField).join(',')).join('\r\n')+(rows.length?'\r\n':'');}
export function serializeCSV(rows) {
  return '\uFEFF' + [headers,...rows].map(row => row.map(safeField).join(',')).join('\r\n') + '\r\n';
}

export function csvBackup(text,target,now) {
  const rows = parseCSV(text);
  const names = (rows.shift() ?? []).map(name => name.trim().toLowerCase());
  if (!names.includes('front') || !names.includes('back') || (!target && !names.includes('deck')) ||
      new Set(names).size !== names.length || names.some(name => !headers.includes(name)))
    throw new ImportError('CSV requires front, back and a deck column unless a destination is chosen.');
  const errors = [];
  const decks = new Map();
  const cards = [];
  for (const [index,row] of rows.entries()) {
    const entry = Object.fromEntries(names.map((name,i) => [name,row[i] ?? '']));
    const deck = target ?? { name: entry.deck?.trim(), source_lang: entry.source_lang || DEFAULT_SOURCE_LANG, target_lang: entry.target_lang || DEFAULT_TARGET_LANG };
    const mismatchedLanguage = target && (
      (entry.source_lang && entry.source_lang !== (target.source_lang ?? DEFAULT_SOURCE_LANG)) ||
      (entry.target_lang && entry.target_lang !== (target.target_lang ?? DEFAULT_TARGET_LANG)));
    if (mismatchedLanguage || row.length !== names.length || !deck.name || deck.name.length > 80 ||
        !Object.hasOwn(LANGUAGES,deck.source_lang ?? DEFAULT_SOURCE_LANG) ||
        !Object.hasOwn(LANGUAGES,deck.target_lang ?? DEFAULT_TARGET_LANG) ||
        !entry.front?.trim() || !entry.back?.trim() || row.some(value => value.length > 4000)) {
      errors.push({ row:index+2, error:'Invalid fields, language or column count.' });
      continue;
    }
    const key = deckKey(deck);
    if (!decks.has(key)) decks.set(key,{...deck,id:target?.id ?? 'csv-deck-'+decks.size});
    cards.push({
      id:'csv-card-'+index, deck_id:decks.get(key).id, front:entry.front, back:entry.back,
      example:entry.example || null, example_translation:entry.example_translation || null,note:entry.note || null,
      created_at:now,due_at:null,interval_days:0,ease:STARTING_EASE,reps:0,lapses:0,last_reviewed_at:null,
    });
  }
  if (decks.size > LIMITS.decks) throw new ImportError('CSV has too many decks.');
  return { data:{ decks:[...decks.values()],cards,reviews:[] },errors };
}
