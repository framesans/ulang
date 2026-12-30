-- Adds review scheduling to cards and records each rating.
ALTER TABLE cards ADD COLUMN due_at INTEGER;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN interval_days REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN ease REAL NOT NULL DEFAULT 2.5;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN reps INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN last_reviewed_at INTEGER;
--> statement-breakpoint
CREATE TABLE review_log (
  id TEXT PRIMARY KEY NOT NULL,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  deck_id TEXT NOT NULL,
  rating TEXT NOT NULL,
  reviewed_at INTEGER NOT NULL,
  interval_before REAL NOT NULL,
  interval_after REAL NOT NULL,
  ease_after REAL NOT NULL
);
--> statement-breakpoint
CREATE INDEX review_log_deck_time ON review_log(deck_id, reviewed_at);
--> statement-breakpoint
CREATE INDEX review_log_card_time ON review_log(card_id, reviewed_at);
--> statement-breakpoint
CREATE INDEX cards_deck_due ON cards(deck_id, due_at);
