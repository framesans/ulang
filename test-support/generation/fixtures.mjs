// Supplies hand-written synthetic language examples; these fixtures are not a benchmark of any live model.
export const card=(front='der Schiedsrichter',back='referee',extra={})=>({front,back,example:'Der Schiedsrichter pfeift.',example_translation:'The referee whistles.',note:'Plural: Schiedsrichter',category:'noun',noun_form:'common',source_lang:'de',target_lang:'en',evidence:'',...extra});
export const cases=[
  {name:'German football A2',topic:'Football and refereeing',level:'A2',cards:[card(),card('das Tor','goal',{example:'Das Tor zählt.',example_translation:'The goal counts.'})]},
  {name:'Grocery shopping A1',topic:'Grocery shopping in Germany',level:'A1',cards:[card('der Apfel','apple',{example:'Ich kaufe einen Apfel.',example_translation:'I buy an apple.'})]},
  {name:'Apartment rental B1',topic:'Apartment rental',level:'B1',cards:[card('die Kaution','deposit',{example:'Die Kaution ist hoch.',example_translation:'The deposit is high.'})]},
  {name:'Cybersecurity B2',topic:'Cybersecurity vocabulary',level:'B2',cards:[card('die Sicherheitslücke','vulnerability',{example:'Wir schließen die Sicherheitslücke.',example_translation:'We close the vulnerability.'})]},
  {name:'Separable infinitive',topic:'Everyday life in Cologne',level:'A2',cards:[card('aufstehen','get up',{category:'verb',noun_form:'not_applicable',example:'Ich muss früh aufstehen.',example_translation:'I have to get up early.',note:''})]},
  {name:'Indonesian translation',topic:'Grocery shopping',level:'A1',target:'id',cards:[card('der Apfel','apel',{target_lang:'id',example:'Ich kaufe einen Apfel.',example_translation:'Saya membeli apel.',note:''})]},
];
export function output(data,extra={}){return {status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(data)}]}],usage:{input_tokens:100,output_tokens:50},...extra};}
export const bindings={OPENAI_API_KEY:'synthetic-not-a-real-key',OPENAI_MODEL:'fixture-generation-model'};
