-- Stores unscheduled practice separately; deleted vocabulary leaves anonymous history references.
CREATE TABLE practice_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free')),
  deck_scope TEXT NOT NULL CHECK(json_valid(deck_scope)),
  options TEXT NOT NULL CHECK(json_valid(options)),
  start_payload TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL,
  completed_at INTEGER,
  status TEXT NOT NULL CHECK(status IN ('active','completed','abandoned')),
  planned_count INTEGER NOT NULL CHECK(planned_count BETWEEN 1 AND 100),
  UNIQUE(id,owner)
);
CREATE INDEX practice_sessions_owner_time ON practice_sessions(owner,started_at,id);
CREATE TABLE practice_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  card_id TEXT REFERENCES cards(id) ON DELETE SET NULL,
  deck_id TEXT REFERENCES decks(id) ON DELETE SET NULL,
  mode TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  question_no INTEGER NOT NULL CHECK(question_no BETWEEN 1 AND 2000),
  outcome TEXT NOT NULL CHECK(outcome IN ('correct','incorrect','near_match','self_known','self_missed','skipped','revealed_no_assessment','completed_exposure')),
  assessment TEXT NOT NULL CHECK(assessment IN ('automatic','self','none')),
  category TEXT NOT NULL,
  duration_ms INTEGER CHECK(duration_ms BETWEEN 0 AND 3600000),
  revealed INTEGER NOT NULL CHECK(revealed IN (0,1)),
  hint_used INTEGER NOT NULL CHECK(hint_used IN (0,1)),
  overridden INTEGER NOT NULL CHECK(overridden IN (0,1)),
  automatic_outcome TEXT CHECK(automatic_outcome IN ('correct','incorrect','near_match')),
  expected_article TEXT CHECK(expected_article IN ('der','die','das')),
  payload TEXT NOT NULL,
  FOREIGN KEY(session_id,owner) REFERENCES practice_sessions(id,owner) ON DELETE CASCADE,
  UNIQUE(session_id,operation_id),
  UNIQUE(session_id,question_no)
);
CREATE INDEX practice_attempts_owner_time ON practice_attempts(owner,recorded_at,id);
CREATE INDEX practice_attempts_mistakes ON practice_attempts(owner,recorded_at,id)
  WHERE automatic_outcome IN ('incorrect','near_match') OR outcome='self_missed';
CREATE INDEX practice_attempts_card ON practice_attempts(card_id);
CREATE INDEX practice_attempts_deck ON practice_attempts(deck_id);
CREATE TRIGGER practice_card_move AFTER UPDATE OF deck_id ON cards BEGIN
  UPDATE practice_attempts SET deck_id=NEW.deck_id WHERE card_id=NEW.id;
END;
CREATE TRIGGER version_practice_sessions_insert AFTER INSERT ON practice_sessions BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_practice_sessions_update AFTER UPDATE ON practice_sessions BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_practice_sessions_delete AFTER DELETE ON practice_sessions BEGIN
  INSERT INTO library_versions(owner,version) VALUES (OLD.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_practice_attempts_insert AFTER INSERT ON practice_attempts BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_practice_attempts_update AFTER UPDATE ON practice_attempts BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_practice_attempts_delete AFTER DELETE ON practice_attempts BEGIN
  INSERT INTO library_versions(owner,version) VALUES (OLD.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_learning_preferences_insert AFTER INSERT ON learning_preferences BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_learning_preferences_update AFTER UPDATE ON learning_preferences BEGIN
  INSERT INTO library_versions(owner,version) VALUES (NEW.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER version_learning_preferences_delete AFTER DELETE ON learning_preferences BEGIN
  INSERT INTO library_versions(owner,version) VALUES (OLD.owner,1)
  ON CONFLICT(owner) DO UPDATE SET version=version+1;
END;
