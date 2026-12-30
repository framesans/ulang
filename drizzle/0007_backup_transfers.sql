-- Stages bounded backup pages and tracks resumable recovery without touching live data before confirmation.
CREATE TABLE backup_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  manifest TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('uploading','ready','restoring','cancelling','completed','cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  base_version INTEGER NOT NULL,
  sequence INTEGER NOT NULL DEFAULT 0,
  chain TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  cursor INTEGER NOT NULL DEFAULT 0,
  preview_token TEXT
);
CREATE UNIQUE INDEX backup_one_active ON backup_jobs(owner) WHERE status IN ('uploading','ready','restoring','cancelling');
CREATE INDEX backup_jobs_owner ON backup_jobs(owner,updated_at);
CREATE TABLE backup_parts (
  job_id TEXT NOT NULL REFERENCES backup_jobs(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY(job_id,sequence)
);
CREATE TABLE backup_rows (
  job_id TEXT NOT NULL REFERENCES backup_jobs(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  applied INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(job_id,entity,source_id)
);
CREATE INDEX backup_rows_progress ON backup_rows(job_id,applied,entity,source_id);
CREATE TRIGGER restore_lock_decks_insert BEFORE INSERT ON decks
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_decks_update BEFORE UPDATE ON decks
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_decks_delete BEFORE DELETE ON decks
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=OLD.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_cards_insert BEFORE INSERT ON cards
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=NEW.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_cards_update BEFORE UPDATE ON cards
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=NEW.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_cards_delete BEFORE DELETE ON cards
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=OLD.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_review_log_insert BEFORE INSERT ON review_log
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=NEW.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_review_log_update BEFORE UPDATE ON review_log
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=NEW.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_review_log_delete BEFORE DELETE ON review_log
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=(SELECT owner FROM decks WHERE id=OLD.deck_id) AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_sessions_insert BEFORE INSERT ON practice_sessions
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_sessions_update BEFORE UPDATE ON practice_sessions
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_sessions_delete BEFORE DELETE ON practice_sessions
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=OLD.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_attempts_insert BEFORE INSERT ON practice_attempts
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_attempts_update BEFORE UPDATE ON practice_attempts
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_practice_attempts_delete BEFORE DELETE ON practice_attempts
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=OLD.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_learning_preferences_insert BEFORE INSERT ON learning_preferences
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_learning_preferences_update BEFORE UPDATE ON learning_preferences
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=NEW.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
CREATE TRIGGER restore_lock_learning_preferences_delete BEFORE DELETE ON learning_preferences
WHEN EXISTS(SELECT 1 FROM backup_jobs j WHERE j.owner=OLD.owner AND j.status IN ('restoring','cancelling')
  AND NOT EXISTS(SELECT 1 FROM import_guard g WHERE g.id=j.id))
BEGIN SELECT RAISE(ABORT,'Full backup recovery is in progress.'); END;
