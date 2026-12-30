-- Adds deck languages, card details, and a log of generation attempts.
ALTER TABLE decks ADD COLUMN source_lang TEXT;
--> statement-breakpoint
ALTER TABLE decks ADD COLUMN target_lang TEXT;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN example TEXT;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN example_translation TEXT;
--> statement-breakpoint
ALTER TABLE cards ADD COLUMN note TEXT;
--> statement-breakpoint
CREATE TABLE generate_log (
  id TEXT PRIMARY KEY NOT NULL,
  ip TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX generate_log_ip_time ON generate_log(ip, created_at);
--> statement-breakpoint
CREATE INDEX generate_log_time ON generate_log(created_at);
