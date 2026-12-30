// Tests deterministic validation independently of simulated AI semantic decisions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {card} from '../test-support/generation/fixtures.mjs';
import {validateCandidate,selectCandidates,pairKey} from '../src/backend/lib/generation/quality.mjs';
import {readGeneration} from '../src/backend/lib/generation/input.mjs';
const input={mode:'topic',type:'mixed',exclude:'',content:'football'},deck={source_lang:'de',target_lang:'en'};
test('quality checks required fields, types, lengths, categories, language metadata and German noun structure',()=>{
  assert.ok(validateCandidate(card(),input,deck).card);
  for(const candidate of [null,[],{...card(),owner:'forged'},card('', 'x'),card('x'.repeat(101)),card('die rechnung'),card('dem Schiedsrichter'),card('Rechnung'),card('die Rechnung','bill',{category:'invalid'}),card('die Rechnung','bill',{source_lang:'en'}),card('die Rechnung','bill',{example:12})])assert.ok(validateCandidate(candidate,input,deck).rejected);
  assert.ok(validateCandidate(card(),{...input,type:'verb'},deck).rejected);
  assert.ok(validateCandidate(card('gehen','go',{category:'verb',noun_form:'common'}),input,deck).rejected);
  assert.ok(validateCandidate(card('die Rechnung','bill',{note:'\ud800'}),input,deck).rejected);
});
test('German homographs, proper names, plural-only nouns and Unicode distinctions are handled conservatively',()=>{
  for(const candidate of [card('die Eltern','parents',{noun_form:'plural'}),card('Köln','Cologne',{category:'proper_noun',noun_form:'proper'}),card('Deutsch','German',{noun_form:'exception'}),card('aufhören','stop',{category:'verb',noun_form:'not_applicable'})])assert.ok(validateCandidate(candidate,input,deck).card);
  const existing={pairs:new Set(),fronts:new Set()},stats={duplicates:0,rejected:0,reasons:{}};
  const result=selectCandidates([card('das Band','ribbon'),card('das Band','bond'),card('die Straße','street'),card('die Strasse','street')],input,deck,existing,[],stats);assert.equal(result.length,4);assert.match(result[1].warnings.join(' '),/homograph/);
  assert.equal(pairKey(card('die A\u0308pfel','apples'),deck),pairKey(card('die Äpfel','apples'),deck));
  assert.notEqual(pairKey(card('essen','eat'),deck),pairKey(card('Essen','eat'),deck));
});
test('text requires actual source evidence and a literal dictionary term instead of unrelated filler',()=>{
  const text={...input,mode:'text',content:'Der Schiedsrichter pfeift.'};
  assert.ok(validateCandidate(card('der Schiedsrichter','referee',{evidence:'Der Schiedsrichter pfeift.'}),text,deck).card);
  assert.equal(validateCandidate(card('der Apfel','apple',{evidence:'Der Schiedsrichter pfeift.'}),text,deck).rejected,'unsupported_dictionary_form');
  assert.equal(validateCandidate(card('der Apfel','apple',{evidence:'Der Apfel'}),text,deck).rejected,'unsupported_source');
});
test('suspicious identical translations warn; request validation bounds options and preserves legacy count clamping',()=>{
  assert.ok(validateCandidate(card('Berlin','Berlin',{category:'proper_noun',noun_form:'proper',example:'Berlin!',example_translation:'Berlin!'}),input,deck).warnings.length>=2);
  assert.equal(readGeneration({mode:'text',text:'words',count:100}).count,30);
  assert.throws(()=>readGeneration({mode:'topic',topic:'bad\u0000input'}));
  assert.throws(()=>readGeneration({mode:'topic',topic:'bad\ud800input'}));
  for(const payload of [{mode:'topic',topic:'x',count:31},{mode:'topic',topic:'x',count:1.2},{mode:'topic',topic:' '.repeat(2)},{mode:'topic',topic:'x'.repeat(301)},{mode:'topic',topic:'x',context:'x'.repeat(801)},{mode:'topic',topic:'x',model:'injected'},{mode:'topic',topic:'x',quality:'expensive'},{mode:'topic',topic:'x',vocabulary_type:'unknown'}])assert.throws(()=>readGeneration(payload));
});
