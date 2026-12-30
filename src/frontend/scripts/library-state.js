// Keeps the loaded decks, cards, and selections available to the views.
export const library = {
  decks: [],
  studyCounts: new Map(),
  cards: [],
  selected: null,
  editing: null,
  searchAll: false,
  nextOffset: null,
};

export const moveSelection = new Set();
export const selectedCardCopies = new Map();
export function clearMoveSelection(){moveSelection.clear();selectedCardCopies.clear();}
export const currentCards = () => library.cards.filter(card => card.deck_id === library.selected);
