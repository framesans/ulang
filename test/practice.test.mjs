// Checks language eligibility and answer feedback using only synthetic text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eligible,germanNoun,cloze,normalize } from '../src/shared/practice.mjs';
import { evaluateAnswer,wordDiff,characterDiff } from '../src/frontend/scripts/practice/answers.js';
const noun={front:'die Rechnung',back:'bill',source_lang:'de',example:'Kann ich bitte die Rechnung haben?'};
test('all nine modes require the right information and language direction',()=>{
 for(const mode of ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free'])assert.equal(eligible(noun,mode),true,mode);
 for(const mode of ['reverse','typing','hands-free'])assert.equal(eligible({...noun,back:''},mode),false);
 for(const mode of ['dictation','shadowing','cloze'])assert.equal(eligible({...noun,example:''},mode),false);
 assert.equal(eligible({...noun,example:''},'listening','example'),false);
 assert.equal(eligible({...noun,source_lang:'en'},'articles'),false);
 assert.equal(eligible({front:'',back:'word'},'flashcards'),false);
});
test('German articles require a capitalized single noun, never an arbitrary sentence',()=>{
 assert.deepEqual(germanNoun({...noun,front:'  DIE   Rechnung  '}),{article:'die',noun:'Rechnung'});
 for(const front of ['die Rechnung ist bezahlt','das ist gut','die rote Rechnung','Rechnung','der/die See','die rechnung'])assert.equal(germanNoun({...noun,front}),null,front);
 assert.ok(germanNoun({...noun,front:'das Mädchen'}));assert.ok(germanNoun({...noun,front:'die Krankenversicherung'}));
});
test('cloze uses literal Unicode boundaries, retains articles and blanks repeated exact occurrences',()=>{
 assert.deepEqual(cloze(noun),{prompt:'Kann ich bitte die ______ haben?',answer:'Rechnung'});
 assert.equal(cloze({front:'schön',example:'Das ist schön, sehr schön.'}).prompt,'Das ist ______, sehr ______.');
 assert.equal(cloze({front:'in Betracht ziehen',example:'Wir müssen das in Betracht ziehen.'}).answer,'in Betracht ziehen');
 assert.equal(cloze({front:'Haus',example:'Das Haustier ist müde.'}),null);
 assert.equal(cloze({front:'aufstehen',example:'Ich stehe früh auf.'}),null);
 assert.equal(cloze({front:'Straße',example:'Die Straße ist leer.'}).answer,'Straße');
 assert.equal(cloze({front:'die Rechnung',example:'DIE RECHNUNG IST DA.'}),null);
 assert.equal(cloze({front:'a.*(x)',example:'Das a.*(x) passt.'}).answer,'a.*(x)');
});
test('typing preserves umlauts, articles, sharp s, capitalization and meaningful spelling',()=>{
 assert.equal(normalize('  scho\u0308n  leben '),'schön leben');
 assert.equal(evaluateAnswer(' scho\u0308n ','schön').correct,true);
 assert.equal(evaluateAnswer('der Rechnung','die Rechnung').label,'Incorrect article');
 assert.equal(evaluateAnswer('Rechnung','die Rechnung').label,'Incorrect article');
 assert.equal(evaluateAnswer('rechnung','Rechnung').label,'Check capitalization');
 for(const [a,b] of [['schon','schön'],['Masse','Maße'],['Strasse','Straße']])assert.equal(evaluateAnswer(a,b).correct,false);
 assert.equal(evaluateAnswer('Hello','Hello!').correct,false);
 assert.equal(evaluateAnswer('Hello','Hello!',{ignorePunctuation:true}).correct,true);
 assert.equal(evaluateAnswer('Termin machen','Termin vereinbaren').label,'Does not match the stored answer');
});
test('dictation reports inserted, missing and different words plus character differences',()=>{
 assert.equal(wordDiff('Ich möchte Termin','Ich möchte einen Termin')[0].kind,'Missing word');
 assert.equal(wordDiff('Ich möchte einen neuen Termin','Ich möchte einen Termin')[0].kind,'Extra word');
 const difference=wordDiff('Ich möchte ein Termin vereinbaren.','Ich möchte einen Termin vereinbaren.')[0];
 assert.equal(difference.kind,'Different word');assert.equal(difference.characters.expected,'en');
 assert.deepEqual(characterDiff('schon','schön'),{prefix:'sch',actual:'o',expected:'ö',suffix:'n'});
});
