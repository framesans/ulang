// Displays and searches cards, tracks selected cards, and opens the card editor.
import { api } from '../api.js';
import { connectForm } from '../dialogs/forms.js';
import { currentCards, library, moveSelection, selectedCardCopies,clearMoveSelection } from '../library-state.js';
import { speech } from '../audio/speech.js';
import { deviceSettings } from '../utils/device-settings.js';
import { button,icon } from '../components/elements.js';
import { languagePair } from './home.js';
import { $, announce } from '../utils/dom.js';

export function renderStudyButton() {
  const counts = library.studyCounts.get(library.selected);
  const button = $('study');
  button.disabled = !library.selected || !(counts?.card_count ?? library.cards.filter(card=>card.deck_id===library.selected).length);
  button.textContent = counts ? 'SRS review (' + (counts.due_count + counts.new_count) + ')' : 'SRS review';
}

export function renderCards() {
  const list = library.searchAll ? library.cards : currentCards();
  const query = $('search').value.trim().toLocaleLowerCase();
  const matches = list;
  const deck = library.decks.find(item => item.id === library.selected);
  $('deck-title').textContent = library.searchAll ? 'All vocabulary' : deck?.name ?? 'Your vocabulary';
  $('deck-languages').textContent = deck && !library.searchAll ? languagePair(deck) : 'Search across your library or open a deck.';
  $('add').disabled = !deck;
  $('import-cards').disabled = !deck;
  $('rename-deck').hidden = $('delete-deck').hidden = $('deck-options').hidden = !deck || library.searchAll;
  $('deck-options').open=false;
  $('deck-practice').href='/practice'+(deck?'?deck='+encodeURIComponent(deck.id):'');
  $('deck-practice').hidden=!deck||library.searchAll;
  renderSelection(matches);
  renderStudyButton();
  $('search').hidden = false;
  $('empty').textContent = !list.length ? (query ? 'No matching cards.' : deck && !library.searchAll ? 'Add your first card to this deck.' : 'Search all vocabulary or open a deck.') : '';
  $('global-search').hidden=!deck;
  $('global-search').textContent=library.searchAll?'Search this deck':'Search all decks';
  $('cards').replaceChildren(...matches.map(card => {
    const row = document.createElement('li');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = moveSelection.has(card.id);
    check.hidden=library.searchAll;
    check.setAttribute('aria-label', 'Select card: ' + card.front.slice(0, 80));
    check.onchange = () => {
      if(check.checked&&moveSelection.size>=100){check.checked=false;announce('Select up to 100 cards per move.');return;}
      if (check.checked) {moveSelection.add(card.id);selectedCardCopies.set(card.id,card);}
      else {moveSelection.delete(card.id);selectedCardCopies.delete(card.id);}
      renderSelection(matches);
    };
    const selection=document.createElement('label');
    selection.className='card-selection';selection.hidden=library.searchAll;selection.append(check);
    const copy = document.createElement('div');
    copy.className = 'card-copy';
    const front = document.createElement('strong');
    const back = document.createElement('p');
    front.className = back.className = 'card-text';
    front.textContent = card.front;
    back.textContent = card.back;
    copy.append(front, back);
    if(library.searchAll) {const deckLabel=document.createElement('p');deckLabel.className='small';deckLabel.textContent=card.deck_name??library.decks.find(deck=>deck.id===card.deck_id)?.name??'';copy.append(deckLabel);}
    const edit = document.createElement('button');
    edit.textContent = 'Edit';
    edit.setAttribute('aria-label', 'Edit card: ' + card.front.slice(0, 80));
    edit.onclick = () => openCard(card);
    const play=button('',async()=>{
      const settings=deviceSettings(),lang=card.source_lang??deck?.source_lang??'de';
      const result=await speech().speak(card.front,lang,{speed:settings.speed,preferred:settings.voices[lang]});
      if(result.message) announce(result.message);
    },'deck-icon');
    play.append(icon('audio'));play.setAttribute('aria-label','Pronounce '+card.front.slice(0,80));play.title='Play pronunciation';
    const actions=document.createElement('div');actions.className='card-actions';actions.append(play,edit);
    row.append(selection, copy, actions);
    return row;
  }));
}

function renderSelection(matches) {
  const hidden = moveSelection.size - matches.filter(card => moveSelection.has(card.id)).length;
  const hasDestination = library.decks.some(deck => deck.id !== library.selected);
  $('selection').hidden = moveSelection.size === 0;
  $('selection-count').textContent = moveSelection.size + ' selected' + (hidden ? ' · ' + hidden + ' hidden by search' : '');
  $('move').disabled = !hasDestination;
  $('move-help').textContent = hasDestination ? '' : 'Create another deck to move cards.';
}

export function openCard(card) {
  library.editing = card;
  $('delete-card').hidden = !card;
  const form = $('card-form');
  form.reset();
  const deckSelect = form.elements.target_deck_id;
  $('card-deck-field').hidden = deckSelect.disabled = false;
  deckSelect.replaceChildren(...library.decks.map(deck => new Option(deck.name, deck.id)));
  deckSelect.value = card?.deck_id ?? library.selected ?? library.decks[0]?.id ?? '';
  for (const field of ['front', 'back', 'example', 'example_translation', 'note']) {
    form.elements[field].value = card?.[field] ?? '';
  }
  $('card-dialog-title').textContent = library.editing ? 'Edit card' : 'Add card';
  form.querySelector('.error').textContent = '';
  $('card-dialog').showModal();
}

export function connectCards(renderDecks) {
  connectForm('card-form', async fields => {
    const source = library.editing?.deck_id ?? fields.target_deck_id ?? library.selected;
    const card = await api('cards', {id:library.editing?.id, deckId:source, ...fields});
    const moved = card.deck_id !== source;
    if (moved) moveSelection.delete(card.id);
    library.cards = library.editing ? library.cards.map(item => item.id === library.editing.id ? card : item) : [...library.cards, card];
    $('search').value = '';
    const destination = library.decks.find(deck => deck.id === card.deck_id);
    announce(moved ? 'Moved 1 card' + (destination ? ' to “' + destination.name + '”.' : '.') : 'Card saved.');
  }, renderDecks);
  $('clear-selection').onclick = () => {
    clearMoveSelection();
    renderCards();
    $('cards').querySelector('input')?.focus();
  };
  $('search').oninput = () => {clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadCards(),200);};
  $('global-search').onclick=()=>{library.searchAll=!library.searchAll;clearMoveSelection();$('global-search').textContent=library.searchAll&&library.selected?'Search this deck':'Search all decks';void loadCards();};
  $('more-cards').onclick=()=>loadCards(true);
  $('add').onclick = () => openCard();
  $('deck-export').onclick=()=>{$('data-management').click();$('export-deck').value=library.selected??'';};
}

let searchTimer,searchVersion=0;
export function cancelCardsLoad(){searchVersion++;clearTimeout(searchTimer);}
export async function loadCards(more=false) {
  const version=++searchVersion,params=new URLSearchParams({q:$('search').value.trim(),offset:String(more?library.nextOffset??0:0)});
  if(!library.searchAll&&library.selected) params.set('deck',library.selected);
  if(!library.selected) library.searchAll=true;
  $('more-cards').disabled=true;
  try {
    const result=await api('vocabulary?'+params);if(version!==searchVersion)return;
    library.cards=more?[...library.cards,...result.cards]:result.cards;library.nextOffset=result.next_offset;
    $('more-cards').hidden=result.next_offset===null;renderCards();announce('');
  } catch(error) {if(version===searchVersion)announce(error.message);} finally {if(version===searchVersion)$('more-cards').disabled=false;}
}
