// Shows delete and move confirmations and refreshes the library after conflicts.
import { api } from '../api.js';
import { currentCards, library, moveSelection, selectedCardCopies,clearMoveSelection } from '../library-state.js';
import { $, announce } from '../utils/dom.js';
import { navigate } from '../navigation.js';
import { renderDecks, selectDeck } from '../views/decks.js';

let confirmation = null;
let pending = false;
let refreshRequired = false;
const cardCount = count => count + (count === 1 ? ' card' : ' cards');

function cardCopy(card) {
  const item = document.createElement('li');
  for (const [label, value] of [['Front', card.front], ['Back', card.back]]) {
    const side = document.createElement('div');
    side.className = 'card-text';
    side.textContent = label + ': ' + value;
    item.append(side);
  }
  return item;
}

function renderConfirmation(message = '') {
  const { kind, card, ids, destination } = confirmation;
  const moving = kind === 'move';
  const options = moving ? library.decks.filter(deck => deck.id !== library.selected) : [];
  $('confirm-title').textContent = {card:'Delete card', deck:'Delete deck', move:'Move selected cards'}[kind];
  $('confirm-action').textContent = {card:'Delete card', deck:'Delete deck', move:'Move cards'}[kind];
  $('confirm-action').className = moving ? 'primary' : 'danger';
  $('confirm-cards').hidden = kind === 'deck';
  const listedCards = moving ? ids.map(id=>currentCards().find(card=>card.id===id)??selectedCardCopies.get(id)).filter(Boolean) : card ? [card] : [];
  $('confirm-cards').replaceChildren(...listedCards.map(cardCopy));
  $('destination-field').hidden = !moving;
  $('destination').replaceChildren(new Option('Choose a deck', ''), ...options.map(deck => new Option(deck.name, deck.id)));
  $('destination').value = options.some(deck => deck.id === destination) ? destination : '';
  $('confirm-error').textContent = message;
  updateConfirmation();
}

function updateConfirmation() {
  const { kind, deck, count, ids } = confirmation;
  const moving = kind === 'move';
  const destination = library.decks.find(deck => deck.id === $('destination').value);
  if (moving) {
    confirmation.destination = destination?.id;
    $('confirm-summary').textContent = destination
      ? 'Move ' + cardCount(ids.length) + ' to “' + destination.name + '”?'
      : 'Choose a destination for ' + cardCount(ids.length) + ' selected for this move.';
  } else {
    $('confirm-summary').textContent = kind === 'card'
      ? 'Deleting this card is permanent.'
      : 'Delete “' + deck.name + '” (' + cardCount(count) + ')? Deletion is permanent and removes every card currently in this deck.';
  }
  $('confirm-action').disabled = pending || refreshRequired || (moving && !destination);
  $('destination').disabled = pending || refreshRequired;
  $('cancel-confirmation').disabled = pending;
  $('refresh-confirmation').disabled = pending;
  $('refresh-confirmation').hidden = !refreshRequired;
}

function openConfirmation(value) {
  confirmation = value;
  renderConfirmation(refreshRequired ? 'Refresh the library before confirming.' : '');
  $('confirm-dialog').showModal();
}

function selectAfterRemoval(order, id) {
  const position = order.indexOf(id);
  const candidates = [...order.slice(position + 1), ...order.slice(0, position).reverse()];
  selectDeck(candidates.find(id => library.decks.some(deck => deck.id === id)) ?? library.decks[0]?.id ?? null);
}

function finishConfirmation(message, closeEditor = false) {
  $('confirm-dialog').close();
  if (closeEditor) $('card-dialog').close();
  renderDecks();
  announce(message);
  $(library.selected ? 'add' : 'new-deck').focus();
}

async function refreshConfirmation(unknown) {
  const { kind, source, card, ids, destination, count } = confirmation;
  const order = library.decks.map(deck => deck.id);
  refreshRequired = true;
  try {
    ({decks: library.decks, cards: library.cards} = await api('library'));
  } catch (error) {
    $('confirm-error').textContent = 'Could not refresh the library. ' + error.message + ' Use Refresh library before retrying.';
    return;
  }
  refreshRequired = false;
  const deck = library.decks.find(deck => deck.id === source);
  if (!deck&&library.selected===source) selectAfterRemoval(order, source);
  const inDeck = new Set(library.cards.filter(card=>card.deck_id===source).map(card=>card.id));
  for (const id of moveSelection) {
    if (!inDeck.has(id)) moveSelection.delete(id);
  }
  const prefix = unknown ? 'The request outcome was uncertain. Library refreshed. ' : '';
  if (kind === 'card') {
    const latest = library.cards.find(item => item.id === card.id);
    if (!latest || latest.deck_id !== source) {
      finishConfirmation(prefix + (latest ? 'The card moved to another deck.' : 'The card is no longer in your library.'), true);
      return;
    }
    const changed = latest.front !== card.front || latest.back !== card.back;
    library.editing = confirmation.card = latest;
    renderConfirmation(prefix + (changed ? 'The saved text changed. Review the current card and confirm again.' : 'Confirm again to delete this card.'));
  } else if (kind === 'deck') {
    if (!deck) {
      finishConfirmation(prefix + 'The deck is no longer in your library.');
      return;
    }
    confirmation.deck = deck;
    confirmation.count = library.cards.filter(card=>card.deck_id===source).length;
    renderConfirmation(prefix + (count !== confirmation.count ? 'The card count changed. Review the updated count and confirm again.' : 'Confirm again to delete this deck.'));
  } else {
    const available = ids.filter(id => inDeck.has(id));
    const issues = [];
    if (!deck) issues.push('The source deck is no longer available.');
    const unavailable = ids.length - available.length;
    if (unavailable) issues.push(cardCount(unavailable) + ' from the selection ' + (unavailable === 1 ? 'has' : 'have') + ' moved or been deleted.');
    if (destination && !library.decks.some(deck => deck.id === destination)) issues.push('The destination deck is no longer available.');
    if (!available.length || !library.decks.some(item => item.id !== source)) {
      finishConfirmation(prefix + [...issues, available.length ? 'Create another deck to move the remaining cards.' : 'Select cards in a deck to start another move.'].join(' '));
      return;
    }
    confirmation.ids = available;
    renderConfirmation(prefix + [...issues, 'Review the selection and confirm the move again.'].join(' '));
  }
  renderDecks();
}

export function connectConfirmations() {
  $('delete-card').onclick = () => openConfirmation({kind:'card', source:library.editing.deck_id, card:library.editing});
  $('delete-deck').onclick = () => openConfirmation({
    kind:'deck', source:library.selected, deck:library.decks.find(deck => deck.id === library.selected), count:library.studyCounts.get(library.selected)?.card_count??currentCards().length
  });
  $('move').onclick = () => openConfirmation({kind:'move', source:library.selected, ids:[...moveSelection]});
  $('destination').onchange = updateConfirmation;
  $('confirm-dialog').oncancel = event => {
    if (pending) event.preventDefault();
  };
  $('refresh-confirmation').onclick = async () => {
    pending = true;
    updateConfirmation();
    try {
      await refreshConfirmation(true);
    } finally {
      pending = false;
      updateConfirmation();
    }
  };

  $('confirm-action').onclick = async () => {
    if (pending || refreshRequired) return;
    const { kind, card, source, count, ids, destination } = confirmation;
    pending = true;
    updateConfirmation();
    $('confirm-error').textContent = '';
    try {
      if (kind === 'card') {
        await api('cards/delete', {id:card.id, deckId:source, front:card.front, back:card.back});
        library.cards = library.cards.filter(item => item.id !== card.id);
        moveSelection.delete(card.id);
        finishConfirmation('Card deleted.', true);
      } else if (kind === 'deck') {
        await api('decks/delete', {id:source, count});
        const order = library.decks.map(deck => deck.id);
        library.decks = library.decks.filter(deck => deck.id !== source);
        library.cards = library.cards.filter(card => card.deck_id !== source);
        let message = 'Deck deleted.';
        try {
          ({decks: library.decks, cards: library.cards} = await api('library'));
        } catch {
          message += ' Reload the library to see any changes from other devices.';
        }
        selectAfterRemoval(order, source);
        finishConfirmation(message);
        void navigate(library.selected?'/decks?deck='+encodeURIComponent(library.selected):'/decks',{replace:true});
      } else {
        const result = await api('cards/move', { card_ids: ids, target_deck_id: destination });
        let message = 'Moved ' + cardCount(result.moved);
        if (result.skipped) {
          message += ', skipped ' + result.skipped + (result.skipped === 1 ? ' duplicate' : ' duplicates');
        }
        try {
          ({ decks: library.decks, cards: library.cards } = await api('library'));
        } catch {
          message += '. Reload the library to see the updated cards';
        }
        clearMoveSelection();
        finishConfirmation(message + '.');
      }
    } catch (error) {
      if (error.status === 409 || !error.status || error.status >= 500) {
        await refreshConfirmation(error.status !== 409);
      } else {
        $('confirm-error').textContent = error.message + (error.status === 401 ? ' Sign in again, then reopen your library.' : ' Check your selection or cancel and try again.');
      }
    } finally {
      pending = false;
      updateConfirmation();
    }
  };
}
