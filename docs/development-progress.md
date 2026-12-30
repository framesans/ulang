<!-- Shared implementation record: decisions, verified work and remaining limits. -->
# Ulang development progress


## Current phase — Ulang 2.3, AI vocabulary generation and quality control

Implemented locally on 26 December 2026. **No commit, push, deployment, remote migration, secret read, real-data modification or paid API request.** Earlier uncommitted changes remain. Full architecture, contracts, budgets, configuration, migration/recovery instructions and checklist: [v2.3 AI generation](v2.3-ai-generation.md).

### Completed

- Version `2.3.0`, keeping vanilla JS, Worker/D1, local SQLite and the same build/dev commands. No dependencies added.
- Separate text extraction and topic generation, deck-derived languages, CEFR/count/type/context choices, topic suggestions and explicit Standard/Enhanced settings. Standard remains the default.
- Strict Responses schemas with generation-only metadata, independent Unicode/field/type/language checks, conservative normalized pair deduplication and separate warnings. German noun structure does not claim to verify gender; homographs and sharp-s distinctions are preserved.
- Text evidence is literal and conservative; shortfalls remain partial. Topic generation asks for a 20% surplus rounded up, capped at 36, with one optional top-up. Enhanced returns structured keep/correct/remove decisions and locally revalidates corrections.
- Fixed provider endpoint, `store:false`, no model tools, bounded input/output/time, sanitized errors and no automatic paid retries. Existing vocabulary stays in bounded local duplicate queries.
- Atomic full-operation request reservations, one active operation per owner, per-owner/IP rolling quotas counting each dispatched call, and a metadata-only usage panel in Settings. No invented billing or saved-card attribution.
- Preview selection, editing/removal, warnings, local source/translation pronunciation and explicitly paid one-card regeneration. Recoverable errors preserve drafts. Save revalidation, destination stamps and atomic receipts prevent stale or duplicate writes; a no-AI destination recheck recovers compatible stale previews.
- Additive **0008** migration for run/call metadata and save receipts, with owner/time/retention indexes. Existing schemas and learning rows remain unchanged. No earlier migration was edited in this phase.
- Mock-only evaluator and structural/API/budget/migration/dialog regressions. README and detailed guide are English; final implementation report is Indonesian as requested.

### Files for this phase

- `drizzle/0008_ai_generation.sql`; `src/backend/db/{generation,generation-vocabulary,generation-save}.mjs`.
- `src/backend/lib/generation/{input,schema,prompts,quality,pipeline}.mjs`, `lib/{openai,flashcard-prompt}.mjs`, `routes/import-cards.mjs`, `worker.mjs`, `config.mjs`.
- `src/frontend/scripts/dialogs/{import-cards,generation-preview}.js`, `components/ai-usage.js`, `views/settings.js`, `api.js`, `index.html`, `styles/main.css`; `src/shared/version.mjs`.
- `.dev.vars.example`, `scripts/{dev-server,eval-generate,verify-dev}.mjs`, `test-support/database.mjs`, `test-support/generation/fixtures.mjs`, `test/generation-*.test.mjs`, compatibility fixture in `test/study-api.test.mjs`.
- `README.md`, this progress record and `docs/v2.3-ai-generation.md`.

### Decisions and limits

- Request caps: topic Standard/Enhanced 2/3; text 1/2. Enhanced uses the existing model unless a developer explicitly sets `OPENAI_VERIFY_MODEL`; `AI_ENHANCED_ENABLED=false` disables it.
- Quotas: 20 dispatched calls per owner/IP/hour, reserving unused active budget; 50 new operations/hour, one active operation, 100 new receipt-backed saves/hour. 25 seconds/call and an 85-second upstream deadline, 8,000 output tokens/call, 64 KiB prompt/data, 512 KiB response, at most 10,000 destination cards in 1,000-row pages.
- Operational metadata uses a 30-day usage window with bounded opportunistic pruning, not a scheduled purge. Idle installations can retain old rows longer. Operational tables are excluded from portable learning backups and remain in full database exports.
- Existing text and bulk API shapes remain accepted. Legacy optional card fields may be omitted; malformed/overlong edits now fail instead of silently truncating. Exact save receipts and homograph-preserving pair deduplication are available through the new save shape.
- Generated drafts exist only in the open tab. Lost initial generation responses cannot be recovered from the metadata log; repeated operation IDs block an accidental second paid execution. A new paid attempt must be deliberate. Reloading loses unsaved drafts.
- Literal text grounding may exclude legitimate inflected/separable lemmas. Standard structural checks and mocked Enhanced decisions do not prove relevance, translation accuracy, CEFR or actual model quality. Manual review remains necessary.

### Verification

- `node --test`: **122 passed, 0 failed**. Includes all existing authentication, SRS/undo, practice, recovery, search/library, build, audio and UI regression tests.
- `node scripts/eval-generate.mjs`: **30 passed**, using fake keys, hand-authored fixtures and intercepted upstream requests. No live model or paid request.
- `node build.mjs`: PASS; output remains `dist/server/index.js`, all frontend/shared assets embedded, no Node-only imports in the Worker runtime.
- `node scripts/verify-dev.mjs`: PASS; temporary synthetic database/identity, missing-key failure with zero requests, usage reporting, real loopback routes, review/undo, nine practice selections, persisted practice, backups, frontend/backend restarts and Origin/Host boundaries. Temporary data was cleaned up.
- No new real-browser/mobile verification or live D1 benchmark. Prior browser host/native-pipe failures remain a limitation; the manual checklist is in the v2.3 guide. No production or real local database was migrated.

### Next work

1. Follow the v2.3 manual checklist, including mobile layout and local voice availability.
2. Separately authorize any real-model quality evaluation or paid smoke test; the supplied evaluator never enables live mode.
3. Before any future deployment, back up D1, apply all pending migrations through 0008 and deploy the built Worker. Exact commands are documentation only, not actions performed in this phase.


## Previous phase — Ulang 2.1, persistent learning data

Implemented locally on 25 December 2026. **No commit, push, deployment, remote migration, secret access or real-data modification.** All earlier uncommitted changes remain. The full contract, decisions and exact migration commands are in [v2.1 data and recovery](v2.1-data.md).

### Completed

- Version `2.1.0`; vanilla modules, Worker/D1 and local SQLite remain unchanged.
- Additive migration **0006**: owner-scoped practice sessions and attempts, idempotency/question uniqueness, nullable deletion references, move-history trigger, query indexes and revision tracking. **0007**: backup jobs/pages/staging and an account-specific database write fence. No earlier migration was edited.
- All nine practice modes save metadata separately from SRS. Automatic outcomes and explicit overrides remain distinguishable; listening, shadowing and hands-free exposures do not become fabricated accuracy. Audio replay alone does not write an attempt.
- Deterministic Unicode-aware mistake categories; no raw answers, historical vocabulary copies, audio, tokens or cookies in practice history.
- Authenticated start/attempt/finish/history/mistake/summary/clear endpoints, bounded queries/rates, server timestamps, exact retry/conflict handling, stale-card revision checks and database-level SRS isolation regressions.
- A bounded, account-separated tab outbox retries compact metadata. Visible unfinished-choice, saving, saved, retry/discard and sign-in states; navigation guards; online recovery and explicit expiration notices. The exercise queue is not restored after reload.
- Settings/Data Management supports paginated sessions/attempts/mistakes, history export and deliberate practice-only clearing.
- Full v2 JSON Lines backups include schedules, scheduled reviews, practice and preferences. Stable paged export, integrity chain, strict schema/relationship validation, resumable staged restore/cancel, explicit preview/confirmation and protected existing records.
- V2 recovery deliberately requires an empty library/practice history. Legacy v1 JSON/CSV merge remains available with its original limits. CSV export independently reads only vocabulary, optionally one deck.
- English README and [schema/API/privacy/migration/recovery/manual checklist](v2.1-data.md).

### Files for this phase

- `drizzle/0006_practice_history.sql`, `0007_backup_transfers.sql`.
- `src/backend/db/{practice,backup-export,backup-transfer}.mjs`, `lib/{practice-history,backup-v2}.mjs`, `routes/{practice-history,backup-v2}.mjs`.
- Updated `worker.mjs`, vocabulary selection in `db/learning.mjs`, CSV serialization/export in `lib/csv.mjs` and `routes/backup.mjs`.
- `src/shared/{answers,version}.mjs`; `src/frontend/scripts/practice/{session,answers,outbox,tracking}.js`; `audio/hands-free.js`.
- `src/frontend/scripts/dialogs/{backup-transfer,practice-history,data-management}.js`, `{api,main,navigation}.js`, `views/settings.js`, `index.html`, `styles/main.css`.
- `test-support/database.mjs`, `test/{practice-history,backup-v2,practice-ui,study-api,audio}.test.mjs`, `scripts/verify-dev.mjs` and documentation.

### Verification and limits

- Synthetic round-trip recovery verified **2,000 cards + 10,000 scheduled reviews + 20,000 practice attempts**, 200 sessions and preferences: 324 pages, approximately 9.3 MB. Tests exercise interruption, concurrent retry, rollback, cancellation, ownership, stale exports/previews, invalid files, legacy compatibility and independent CSV export.
- `node --test`: **91 passed, 0 failed**. `node build.mjs` continues to write `dist/server/index.js` with every frontend/shared asset; no Node-only imports in Worker source.
- `node scripts/verify-dev.mjs`: PASS with temporary synthetic data, real loopback requests, persisted practice, v2 pages, review/undo, all nine mode selections, frontend/backend restarts and Origin/Host protections.
- Browser automation was unavailable (browser host/native pipe could not start). DOM behavior tests pass; no new real-browser/mobile/audio verification is claimed for this phase. The earlier v1.3 visual checks below are historical.
- Enforced backup ceilings: 128 MiB / 5,000 pages / 1,000 decks / 10,000 cards / 100,000 reviews / 20,000 sessions / 250,000 attempts. Full maximum combinations and live D1 were not benchmarked. Browser export uses a bounded Blob; larger phones may have lower practical memory capacity.
- Remote migrations and deployment remain future operator actions. Existing real local data was not migrated by this work; restarting its normal dev server will apply pending migrations.


## Previous phase — Ulang 1.3, Forest & Ivory (historical)

Completed on 24 December 2026. All changes remain uncommitted; earlier uncommitted v1.1/v1.2 and authentication work is preserved. No production deployment, real-data changes or paid provider calls were made.

### Architecture and compatibility

- Keep vanilla ES modules, Worker/D1, SQLite local and native local-only speech. No npm dependencies or framework.
- Public name: **Ulang**; tagline: **Learn. Repeat. Remember.** Keep resource/database names, env vars, URLs, owner model, Access configuration, request/session headers, backup identifiers and local-storage keys compatible.
- Version source: `src/shared/version.mjs`; deterministic content build ID generated into authenticated `/build-info.json` and displayed in Settings.
- No new migration for this phase. Earlier migrations **0004 reliability** and **0005 learning preferences** remain pending deployment work; see the v1.1/v1.2 runbooks.

### Completed

- Forest & Ivory semantic tokens, light/dark/system appearance, reduced motion, native-font fallback stacks and reading typography.
- Original Stacked U SVG/outlined wordmark variants, licensed project artwork, PNG favicons/touch/app/maskable/login images, authenticated asset MIME handling and home-screen manifest. No service worker or offline promise.
- Today / Decks / Create / Practice / Insights navigation, top-right Settings, mobile safe-area layout and focused-session navigation. Existing routes, bookmarks and pending-review guards retained.
- Today prioritizes scheduled learning and keeps SRS visible even with no cards or nothing due. Recent decks, difficult-word count and optional forecast remain real data.
- Seven-day activity and initial Insights: actual owner-scoped review events, account-local day boundaries, rating breakdown and honest empty states. Forecast is separate; no fabricated proficiency scores.
- Deck practice/export actions, secondary destructive menu, existing rename/edit/move safeguards, comfortable checkbox targets and wrapping vocabulary.
- Nine practice modes grouped by skill with outline icons, descriptions and eligibility guidance. Review and practice stay separate.
- Field-local pronunciation after reveal, correct source/target language mapping, original Pronounce answer behavior, slow/stop controls and reading hierarchy. No hidden-answer playback.
- Built-in source polling + one-server restart, graceful SQLite close, loopback/Host checks, no generated-file loops. Browser refresh is opt-in and guarded during dialogs/sessions/pending reviews.
- English README, manual verification checklist and Cloudflare basic-branding guide.

### Verification

- Starting baseline: 68 tests. Final automated result is recorded in `docs/ulang-verification.md`; suite includes auth, isolation, migration/backup compatibility, SRS retry/undo, nine modes, field audio, activity, assets and watcher/refresh regressions.
- `node build.mjs` produces `dist/server/index.js`; every frontend asset is embedded. Repeated unchanged builds retain their ID. Runtime modules contain no `node:sqlite` or development bypass opt-in.
- `node scripts/verify-dev.mjs`: PASS with temporary synthetic data. Checked all page routes, review/undo, nine practice selections, exports, frontend/backend restarts, persisted data, no build loop and Origin/Host boundaries.
- Chrome rendered Today at 320/375/390/430/768/1024/1440px; dark/system Today, light Settings, direct study, Space reveal and field/rating controls observed. Remaining walkthrough paused when native automation reported concurrent user interaction. See the [verification record](ulang-verification.md) for precise scope.

### Main files changed in this phase

- `src/frontend/index.html`, `manifest.webmanifest`, `styles/{tokens,main}.css`, `assets/brand/*`.
- `src/frontend/scripts/{main,navigation,api}.js`, `components/{elements,activity}.js`, `utils/build-updates.js`, `audio/speech.js`, `practice/session.js`, `views/{home,insights,cards,study,practice,settings}.js`.
- `src/backend/db/learning.mjs`, `src/backend/lib/assets.mjs`, `src/shared/version.mjs`.
- `scripts/{build,dev,dev-server,source-watch,verify-dev,brand-assets}.mjs`, `scripts/render-svg.swift`.
- `test/{dev-workflow,build-updates,home-ui,practice-ui,study-api,ui-reliability}.test.mjs`.
- `README.md`, `docs/{development-progress,cloudflare-branding,ulang-verification}.md`.

### Decisions and limits

- Use system font fallbacks because no bundled licensed font assets were present. No external font requests. Optional PNG regeneration uses existing macOS Swift/AppKit only; deployment uses the checked-in assets.
- Insights initially covers seven learning days only. Repeated reviews count as events; undo/deletion removes events. Practice is not persisted. No advanced personalization.
- Keep `.dev.vars` outside the watcher: restart manually after editing it. The isolated demo copies a source snapshot; restart that demo to pick up project changes.
- Physical iPhone Safari, microphone permissions, real speech quality/background behavior and actual Cloudflare login branding remain manual checks. No live D1 verification or production migration was performed.
- Existing backup size/merge semantics and in-memory pending-operation limitations remain unchanged. Preserve existing pending-review tabs when updating the app.

### Next work

1. Run the target-device checklist in `docs/ulang-verification.md`.
2. If desired, manually host only the public logo and apply `docs/cloudflare-branding.md`; no authentication changes are needed.
3. Production backup/migrations/deployment require a separate explicit task. Do not infer permission from this record.
