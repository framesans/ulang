// Builds deterministic language exercises shared by the browser and practice API.
export const modeNames = Object.freeze({flashcards:'Flashcards',reverse:'Reverse Recall',typing:'Typing Practice',articles:'Artikel Trainer',listening:'Listening Practice',dictation:'Dictation',cloze:'Fill in the Blanks',shadowing:'Shadowing','hands-free':'Hands-Free Learning'});
export const normalize = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/gu,' ');

export function germanNoun(card) {
  if ((card.source_lang ?? 'de') !== 'de') return null;
  const match = /^(der|die|das)\s+([\p{Lu}][\p{L}\p{M}-]*)$/iu.exec(normalize(card.front));
  // Only a single capitalized noun is reliable; sentences and noun phrases are excluded.
  if (!match || !/^\p{Lu}/u.test(match[2]) || ['Der','Die','Das'].includes(match[2])) return null;
  return {article:match[1].toLowerCase(),noun:match[2]};
}

export function cloze(card) {
  let term = normalize(card.front);
  const sentence = normalize(card.example);
  if ((card.source_lang ?? 'de') === 'de') term = term.replace(/^(der|die|das)\s+/iu,'');
  if (!term || !sentence) return null;
  // Literal search avoids constructing a regular expression from vocabulary.
  let from = 0, last = 0, prompt = '', matches = 0;
  while (from < sentence.length) {
    const index = sentence.indexOf(term,from);
    if (index < 0) break;
    const before = [...sentence.slice(0,index)].at(-1) ?? '';
    const after = [...sentence.slice(index+term.length)][0] ?? '';
    if (!/[\p{L}\p{M}\p{N}]/u.test(before) && !/[\p{L}\p{M}\p{N}]/u.test(after)) {
      prompt += sentence.slice(last,index)+'______';
      last=index+term.length;
      matches++;
    }
    from = index+term.length;
  }
  return matches ? {prompt:prompt+sentence.slice(last),answer:term} : null;
}

export function eligible(card, mode, listening = 'vocabulary') {
  if (!normalize(card.front)) return false;
  if (['reverse','typing','hands-free'].includes(mode)) return Boolean(normalize(card.back));
  if (mode === 'articles') return Boolean(germanNoun(card));
  if (mode === 'cloze') return Boolean(cloze(card));
  if (['dictation','shadowing'].includes(mode) || (mode === 'listening' && listening === 'example')) return Boolean(normalize(card.example));
  return ['flashcards','listening'].includes(mode);
}
