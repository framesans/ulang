-- Stores bounded AI usage metadata and save receipts; prompts and generated vocabulary are never logged.
CREATE TABLE generation_runs (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  ip_key TEXT NOT NULL,
  mode TEXT NOT NULL,
  quality TEXT NOT NULL,
  requested_count INTEGER NOT NULL,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  upstream_requests INTEGER NOT NULL DEFAULT 0,
  request_budget INTEGER NOT NULL,
  model TEXT NOT NULL,
  verification_model TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  usage_reports INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  deadline INTEGER NOT NULL,
  duration_ms INTEGER,
  status TEXT NOT NULL,
  error_category TEXT,
  UNIQUE(owner,operation_id)
);
CREATE INDEX generation_runs_owner_time ON generation_runs(owner,started_at);
CREATE INDEX generation_runs_ip_time ON generation_runs(ip_key,started_at);
CREATE INDEX generation_runs_retention ON generation_runs(started_at);
CREATE TABLE ai_save_receipts (
  owner TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  card_ids TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(owner,operation_id)
);
CREATE INDEX ai_save_receipts_retention ON ai_save_receipts(created_at);
CREATE INDEX ai_save_receipts_owner_time ON ai_save_receipts(owner,created_at);
-- Each dispatched request has its own timestamp so rolling quotas include top-ups and verification exactly.
CREATE TABLE generation_calls (
  id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL REFERENCES generation_runs(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  ip_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  phase TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  status TEXT NOT NULL
);
CREATE INDEX generation_calls_owner_time ON generation_calls(owner,started_at);
CREATE INDEX generation_calls_ip_time ON generation_calls(ip_key,started_at);
CREATE INDEX generation_calls_run ON generation_calls(run_id);
