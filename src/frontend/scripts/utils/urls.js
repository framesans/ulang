// Builds refresh-safe links to deck and study screens.
export const pageUrl = (page, deck) => (page === 'study' ? '/study' : '/decks') + (deck ? '?deck=' + encodeURIComponent(deck) : '');
