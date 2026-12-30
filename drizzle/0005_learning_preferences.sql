-- Stores account learning goals without changing vocabulary or existing reviews.
CREATE TABLE learning_preferences (
  owner TEXT PRIMARY KEY NOT NULL,
  new_cards_per_day INTEGER NOT NULL DEFAULT 10 CHECK(new_cards_per_day BETWEEN 0 AND 100),
  daily_review_goal INTEGER NOT NULL DEFAULT 30 CHECK(daily_review_goal BETWEEN 1 AND 500),
  practice_size INTEGER NOT NULL DEFAULT 10 CHECK(practice_size BETWEEN 1 AND 100),
  practice_order TEXT NOT NULL DEFAULT 'random' CHECK(practice_order IN ('random','original')),
  practice_mode TEXT NOT NULL DEFAULT 'flashcards' CHECK(practice_mode IN ('flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free')),
  time_zone TEXT NOT NULL DEFAULT 'UTC'
);
--> statement-breakpoint
CREATE INDEX review_log_recent ON review_log(reviewed_at, card_id);
