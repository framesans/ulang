-- Adds monotonic card revisions, review operation receipts, and import guards.
ALTER TABLE cards ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE review_operations (
  owner TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  rating TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  expected_revision INTEGER NOT NULL,
  review_id TEXT NOT NULL UNIQUE,
  previous_state TEXT NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0,
  undo_marker TEXT,
  PRIMARY KEY (owner, operation_id)
);
--> statement-breakpoint
CREATE INDEX review_operations_card ON review_operations(card_id);
--> statement-breakpoint
CREATE UNIQUE INDEX review_operations_undo ON review_operations(undo_marker);
--> statement-breakpoint
CREATE TRIGGER cards_bump_revision AFTER UPDATE ON cards
WHEN NEW.revision = OLD.revision
BEGIN
  UPDATE cards SET revision = OLD.revision + 1 WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TABLE library_versions (owner TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE import_guard (id TEXT PRIMARY KEY NOT NULL, valid INTEGER NOT NULL CHECK(valid = 1));
--> statement-breakpoint
CREATE TRIGGER version_decks_insert AFTER INSERT ON decks
BEGIN
  INSERT INTO library_versions(owner, version) SELECT NEW.owner, 1 WHERE NEW.owner IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_decks_update AFTER UPDATE ON decks
BEGIN
  INSERT INTO library_versions(owner, version) SELECT NEW.owner, 1 WHERE NEW.owner IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_decks_delete AFTER DELETE ON decks
BEGIN
  INSERT INTO library_versions(owner, version) SELECT OLD.owner, 1 WHERE OLD.owner IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_cards_insert AFTER INSERT ON cards
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT owner FROM decks WHERE id = NEW.deck_id), 1 WHERE (SELECT owner FROM decks WHERE id = NEW.deck_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_cards_update AFTER UPDATE ON cards
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT owner FROM decks WHERE id = NEW.deck_id), 1 WHERE (SELECT owner FROM decks WHERE id = NEW.deck_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_cards_delete AFTER DELETE ON cards
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT owner FROM decks WHERE id = OLD.deck_id), 1 WHERE (SELECT owner FROM decks WHERE id = OLD.deck_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_review_log_insert AFTER INSERT ON review_log
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = NEW.card_id), 1 WHERE (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = NEW.card_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_review_log_update AFTER UPDATE ON review_log
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = NEW.card_id), 1 WHERE (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = NEW.card_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
--> statement-breakpoint
CREATE TRIGGER version_review_log_delete AFTER DELETE ON review_log
BEGIN
  INSERT INTO library_versions(owner, version) SELECT (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = OLD.card_id), 1 WHERE (SELECT d.owner FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = OLD.card_id) IS NOT NULL
  ON CONFLICT(owner) DO UPDATE SET version = version + 1;
END;
