-- Keeps review history attached to a card's current deck.
CREATE TRIGGER cards_move_review_history
AFTER UPDATE OF deck_id ON cards
WHEN OLD.deck_id <> NEW.deck_id
BEGIN
  UPDATE review_log SET deck_id = NEW.deck_id WHERE card_id = NEW.id;
END;
