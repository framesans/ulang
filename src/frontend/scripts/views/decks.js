// Displays searchable deck summaries and connects the existing create and rename dialogs.
import { api,getConfig } from '../api.js';
import { connectForm } from '../dialogs/forms.js';
import { library,clearMoveSelection } from '../library-state.js';
import { $,announce } from '../utils/dom.js';
import { studyDayQuery } from '../utils/study-day.js';
import { renderCards,renderStudyButton,loadCards } from './cards.js';
import { navigate } from '../navigation.js';
import { element,link } from '../components/elements.js';
import { languagePair } from './home.js';
let latest=0;
export async function refreshDecks() {
  const request=++latest;
  const {decks}=await api('decks'+studyDayQuery());
  if(request!==latest) return;
  library.decks=decks;library.studyCounts=new Map(decks.map(deck=>[deck.id,deck]));
}
export function selectDeck(id) {
  if(library.selected!==id) clearMoveSelection();
  library.selected=id;library.searchAll=false;$('search').value='';
}
function renderDeckList() {
  const query=$('deck-search').value.trim().toLocaleLowerCase(),sort=$('deck-sort').value;
  const decks=library.decks.filter(deck=>deck.name.toLocaleLowerCase().includes(query)).sort((a,b)=>
    sort==='recent'?(b.last_studied_at??0)-(a.last_studied_at??0)||a.name.localeCompare(b.name):
    sort==='due'?b.due_count-a.due_count||a.name.localeCompare(b.name):a.name.localeCompare(b.name));
  $('no-decks').hidden=Boolean(decks.length);
  $('no-decks').textContent=library.decks.length?'No decks match this search.':'Create a deck to start adding cards.';
  $('decks').replaceChildren(...decks.map(deck=>{
    const row=element('li'),choice=link('', '/decks?deck='+encodeURIComponent(deck.id),'deck-choice');
    choice.setAttribute('aria-current',deck.id===library.selected?'page':'false');
    choice.append(element('strong',deck.name),element('span',languagePair(deck)+' · '+(deck.card_count??0)+' cards','small'));
    if(deck.due_count+deck.new_count+deck.later_count>0) choice.append(element('span',deck.due_count+' due · '+deck.new_count+' new'+(deck.later_count?' · '+deck.later_count+' later':''),'due-badge'));
    row.append(choice);return row;
  }));
}
export function renderDecks() {
  renderDeckList();renderCards();
  void refreshDecks().then(()=>{renderDeckList();renderStudyButton();if(!$('library').hidden)void loadCards();}).catch(error=>announce(error.message));
  $('library').classList.toggle('has-deck',Boolean(library.selected)||$('library').classList.contains('global-only'));
}
export async function showDecks(id,globalOnly=false) {
  const deck=library.decks.find(item=>item.id===id);
  selectDeck(deck?.id??null);
  library.cards=[];
  $('library').classList.toggle('has-deck',Boolean(deck)||globalOnly);
  $('library').classList.toggle('global-only',globalOnly);
  renderDeckList();renderCards();
  if(!deck)library.searchAll=true;
  await loadCards();
  if(!deck&&id)announce('This deck is unavailable.');
}
export function connectDecks() {
  $('deck-search').oninput=$('deck-sort').onchange=renderDeckList;
  connectForm('deck-form',async fields=>{
    const deck=await api('decks',fields);library.decks.push(deck);selectDeck(deck.id);
    await navigate('/decks?deck='+encodeURIComponent(deck.id));announce('Deck created.');
  },renderDecks);
  connectForm('rename-form',async({name})=>{
    const deck=await api('decks/'+encodeURIComponent(library.selected),{name},'PATCH');
    library.decks=library.decks.map(item=>item.id===deck.id?{...item,...deck}:item);announce('Deck renamed.');
  },renderDecks,'rename-deck');
  $('rename-deck').onclick=()=>{
    const deck=library.decks.find(item=>item.id===library.selected);if(!deck)return;
    const form=$('rename-form');form.elements.name.value=deck.name;form.querySelector('.error').textContent='';
    $('rename-dialog').showModal();form.elements.name.select();
  };
  $('new-deck').onclick=async()=>{
    $('new-deck').disabled=true;
    try {
      const config=await getConfig(),form=$('deck-form');form.reset();
      for(const [field,initial] of [['source_lang',config.defaultSourceLang],['target_lang',config.defaultTargetLang]]) {
        form.elements[field].replaceChildren(...Object.entries(config.languages).map(([code,name])=>new Option(name,code)));
        form.elements[field].value=initial;
      }
      form.querySelector('.error').textContent='';$('deck-dialog').showModal();
    } catch(error){announce(error.message);}finally{$('new-deck').disabled=false;}
  };
}
