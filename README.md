<!-- Explains how to use, run, and develop Ulang. -->
# Ulang — Learn. Repeat. Remember.

Ulang (formerly Recall Flashcards) helps you learn vocabulary with scheduled reviews and nine unscheduled practice modes. Create decks in German, English or Indonesian, add or import words, and practice at your own pace. The Today page brings together your review queue, learning goals and favorite practice modes.

Current version: **2.3.0**. AI vocabulary creation now supports separate text and topic modes, optional Enhanced review, editable previews and usage tracking. See the [v2.3 generation and upgrade guide](docs/v2.3-ai-generation.md); the [v2.1 data and recovery guide](docs/v2.1-data.md) still covers practice history and backups.

## Local configuration

Run `node build.mjs` and `node --test` without production credentials.
For local development, run `cp -n .dev.vars.example .dev.vars` and edit the ignored copy.
For Cloudflare deployments, run `cp -n wrangler.example.jsonc wrangler.jsonc`,
replace every placeholder locally and verify the Worker and D1 names before deploying.
Keep the OpenAI API key in a Worker secret. Never put it in Wrangler vars.
The optional Sites file `.openai/hosting.json` is local and is copied only if present.
Keep personal exports, database dumps and backups outside the repository.

## Project layout

```text
recall-flashcards/
├── README.md                        This project guide
├── .gitignore                       Local files and generated output excluded from Git
├── .dev.vars.example                Template for local OpenAI settings
├── .openai/                         Sites hosting configuration
│   └── hosting.json                 Sites project ID and D1 binding (DB)
├── build.mjs                        Entry point for node build.mjs
├── dev.mjs                          Entry point for node dev.mjs
├── scripts/                         Node.js scripts
│   ├── build.mjs                    Prepares files for local use and deployment
│   ├── dev.mjs                      Watches sources and supervises one local server
│   ├── dev-server.mjs               Runs the local Worker with SQLite
│   ├── source-watch.mjs             Polls source changes, excluding data and builds
│   ├── verify-dev.mjs               Checks rebuilds against disposable synthetic data
│   ├── eval-generate.mjs            Evaluates AI generation with mocks and no API credits
│   ├── brand-assets.mjs             Rebuilds PNG artwork using macOS tools
│   ├── render-svg.swift             Development-only SVG rasterizer
│   └── demo.mjs                     Runs an isolated synthetic demo
├── src/                             Application source code
│   ├── frontend/                    Code that runs in the browser
│   │   ├── index.html               Page and dialog markup
│   │   ├── assets/brand/            Original Ulang SVG/PNG artwork and license
│   │   ├── manifest.webmanifest     Home-screen identity and icon references
│   │   ├── styles/                  Stylesheets
│   │   │   ├── tokens.css           Forest & Ivory semantic design tokens
│   │   │   └── main.css             Colors, spacing, and layout
│   │   └── scripts/                 JavaScript modules that run in the browser
│   │       ├── main.js              Connects the screens and authenticated APIs
│   │       ├── navigation.js        Browser history and navigation
│   │       ├── audio/               Local speech, recording and hands-free controls
│   │       ├── practice/            Exercises, metadata tracking and bounded retry outbox
│   │       ├── components/          Shared elements and outline icons
│   │       │   └── ai-usage.js      Owner-scoped request and token totals in Settings
│   │       ├── api.js               Sends all requests to the API
│   │       ├── library-state.js     Tracks decks, cards, and selections while the page is open
│   │       ├── views/               Code for each part of the interface
│   │       │   ├── home.js          Today dashboard
│   │       │   ├── insights.js      Real seven-day review activity and ratings
│   │       │   ├── practice.js      Mode and session selection
│   │       │   ├── settings.js      Account and device preferences
│   │       │   ├── decks.js         Lists, selects, creates, and renames decks
│   │       │   ├── cards.js         Lists, searches, selects, and edits cards
│   │       │   └── study.js         Runs study sessions, reveals answers, and shuffles cards
│   │       ├── dialogs/             Shared dialog behavior
│   │       │   ├── forms.js         Handles form saves and cancellations
│   │       │   ├── confirmation.js  Confirms deletes and moves, and refreshes the library
│   │       │   ├── import-cards.js   Generates, reviews, and saves imported cards
│   │       │   ├── generation-preview.js Editable drafts, warnings and local pronunciation
│   │       │   ├── data-management.js Previews and confirms backups and CSV imports
│   │       │   ├── backup-transfer.js Paged downloads and resumable recovery
│   │       │   └── practice-history.js History inspection, export and deliberate clearing
│   │       └── utils/               Small shared functions
│   │           ├── dom.js           Finds page elements and displays status messages
│   │           ├── study-day.js     Sends the browser timezone
│   │           ├── device-settings.js Stores only device-level preferences
│   │           └── urls.js          Builds links to decks and study sessions
│   ├── shared/practice.mjs          Shared mode eligibility and language exercise rules
│   ├── shared/answers.mjs           Pure answer comparison and mistake categories
│   ├── shared/version.mjs           Single source for the public application version
│   └── backend/                     Code that runs on the server
│       ├── config.mjs               Supported languages and import limits
│       ├── worker.mjs               Routes requests to files or API handlers
│       ├── routes/                  API request handlers
│       │   ├── library.mjs          Loads decks and cards
│       │   ├── learning.mjs         Dashboard, settings, vocabulary and practice APIs
│       │   ├── backup.mjs           Legacy backup/merge and independent CSV export
│       │   ├── backup-v2.mjs        Bounded transfer and recovery API
│       │   ├── practice-history.mjs Practice sessions, attempts, history and summaries
│       │   ├── decks.mjs            Creates, renames, and deletes decks
│       │   ├── cards.mjs            Saves, deletes, and moves cards
│       │   ├── study.mjs           Serves study queues and receives ratings
│       │   └── import-cards.mjs     Handles generation and bulk-save requests
│       ├── db/                      SQL queries that read and update data
│       │   ├── decks.mjs            Queries for the decks table
│       │   ├── cards.mjs            Queries for the cards table
│       │   ├── study.mjs           Reads upcoming reviews and records ratings
│       │   ├── learning.mjs         Dashboard, vocabulary search and difficulty queries
│       │   ├── preferences.mjs      Account preferences
│       │   ├── backup.mjs           Legacy backup snapshots and atomic merges
│       │   ├── backup-export.mjs    Owner-scoped, revision-checked pages
│       │   ├── backup-transfer.mjs  Staging, recovery, cancellation and write locks
│       │   ├── practice.mjs         Practice metadata persistence and bounded analytics
│       │   ├── generation.mjs       Atomic request reservations and metadata-only AI usage
│       │   ├── generation-vocabulary.mjs Bounded local duplicate checks and destination stamps
│       │   ├── generation-save.mjs  Validated saves, retry receipts and destination rechecks
│       │   └── generate-log.mjs     Legacy generation log helper (new pipeline uses generation.mjs)
│       └── lib/                     Shared server functions
│           ├── api-request.mjs      Reads the user identity, request origin, and request body
│           ├── assets.mjs           Serves HTML, CSS, and JavaScript files
│           ├── responses.mjs        Creates JSON responses and handles server errors
│           ├── srs.mjs              Calculates review intervals and labels
│           ├── auth.mjs             Verifies Cloudflare Access identity
│           ├── calendar.mjs         Computes timezone-aware learning days
│           ├── preferences.mjs      Validates learning settings
│           ├── backup-format.mjs    Checks portable JSON backups
│           ├── backup-v2.mjs        Portable v2 record validation and size limits
│           ├── practice-history.mjs Valid outcomes, idempotency fields and limits
│           ├── backup-plan.mjs      Plans safe merges
│           ├── csv.mjs              Parses and exports CSV
│           ├── openai.mjs           Fixed Responses API with strict output and execution limits
│           ├── generation/          Input, schemas, prompts, quality checks and orchestration
│           └── validation.mjs       Checks text fields and length limits
├── drizzle/                         SQL migrations in the folder Sites reads
│   ├── 0000_library.sql             Defines tables and indexes
│   ├── 0001_flashcard_import.sql    Adds deck languages, card details, and the generation log
│   ├── 0002_spaced_repetition.sql   Adds card schedules and review history
│   ├── 0003_move_review_history.sql Keeps review history with moved cards
│   ├── 0004_reliability.sql         Review receipts, revisions and import guards
│   ├── 0005_learning_preferences.sql Account learning goals and timezone
│   ├── 0006_practice_history.sql    Sessions, attempts, references and history indexes
│   ├── 0007_backup_transfers.sql    Bounded recovery staging and database write fence
│   └── 0008_ai_generation.sql       AI run/call metadata and idempotent save receipts
├── test/                            Built-in Node.js tests
│   ├── srs.test.mjs                 Tests review intervals and their labels
│   ├── study-api.test.mjs           Tests study and learning endpoints with SQLite
│   ├── auth.test.mjs                Access identity tests
│   ├── audio.test.mjs               Mocked local audio and recording
│   ├── practice.test.mjs            Mode eligibility and answer evaluation
│   ├── practice-history.test.mjs    Persistence, ownership, retries and SRS isolation
│   ├── backup-v2.test.mjs           Large synthetic round trip and recovery failures
│   ├── practice-ui.test.mjs         Nine practice screens in a DOM fixture
│   ├── device-settings.test.mjs     Device-only preference persistence
│   ├── home-ui.test.mjs             Dashboard and navigation behavior
│   └── ui-reliability.test.mjs      Review and API recovery
├── test-support/database.mjs        Isolated SQLite/Worker fixture shared by new tests
├── .local/                          Local storage created when the server starts
│   └── recall.sqlite                SQLite database on this computer
└── dist/                            Generated build output
    ├── .openai/                     Copy of the hosting configuration
    │   └── hosting.json             Configuration included in the deploy package
    ├── drizzle/                     Copy of the migration in the build output
    │   ├── 0000_library.sql         Copy of the original migration
    │   ├── 0001_flashcard_import.sql Copy of the import migration
    │   ├── 0002_spaced_repetition.sql Copy of the study migration
    │   └── …                        Copies of all remaining migrations
    └── server/                      Code that runs in the Worker
        ├── index.js                 Worker entry point with embedded frontend files
        └── backend/                 Copy of the backend modules
```

## Run locally

Set `DEV_AUTH_USER` in your local `.dev.vars` before starting the server. See **Local development** below.

Use Node.js 22.13 or later. Run this command from the project folder.

```sh
node dev.mjs
```

Open [http://localhost:8765](http://localhost:8765) and keep the terminal running. Source changes rebuild and restart one server automatically. The browser offers **Refresh app** when a newer build is available; it never reloads automatically. Press Ctrl+C to stop the server. On the first run, the app creates `.local/recall.sqlite`. Your local database is separate from the database on Sites.

### Development updates

The built-in Node watcher polls `src/`, `scripts/`, `drizzle/` and the root build/dev entry points about every 750 ms, then debounces saves. It excludes `dist/`, `.local/`, `.dev.vars` and Git files, avoiding rebuild loops and filesystem watcher limits. The server releases its port before its replacement starts, finishes active requests where possible, and reopens the same SQLite file. A syntax error leaves the watcher running; fix and save the source to retry.

Finish an active study/practice session or close an editing dialog before choosing **Refresh app**. Pending review protections still apply. Changes to `.dev.vars` require Ctrl+C and `node dev.mjs` again. A port-in-use message means another server must be stopped; the runner never kills unrelated processes. The default listener remains `127.0.0.1:8765` with local Host checks and development identity available only through the local runner.

## Build

```sh
node build.mjs
```

The version comes from `src/shared/version.mjs`. Each build adds a deterministic content identifier, visible in Settings and authenticated `/build-info.json`. The build embeds all frontend/shared assets, including SVGs, PNGs and the manifest.

The build writes to `dist/`. The hosting entry point is `dist/server/index.js`. Make application changes in `src/`.

## Tests

Run the Node.js suite, including the Access JWT tests, from the project root.

```sh
node --test
node scripts/eval-generate.mjs
```

For a real local-server rebuild check using disposable data and no secrets:

```sh
node scripts/verify-dev.mjs
```

The AI evaluator uses synthetic fixtures and mocked HTTP; it never loads credentials or runs paid requests. It tests validation and orchestration, not actual model language quality. See the [generation checklist](docs/v2.3-ai-generation.md#manual-checklist) and the [earlier UI verification record](docs/ulang-verification.md).

## Deploy

For existing installations, follow the [v2.3 migration instructions](docs/v2.3-ai-generation.md#migrations-and-future-deployment). Back up the database, then apply all pending migrations in order, including **0008**, before serving the v2.3 Worker. Keep all earlier migration files unchanged. Deployment remains an explicit operator action.

To deploy directly to Cloudflare Workers, log in and create the D1 database once.

```sh
npx wrangler login
npx wrangler d1 create recall
```

If `recall` already exists, run `npx wrangler d1 list` to find its ID. Verify that `database_id` in `wrangler.jsonc` matches it and set the Access variables described below. From the project root, run:

```sh
node build.mjs
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
npx wrangler secret put OPENAI_API_KEY
```

Enter the API key at Wrangler’s hidden prompt. The Worker reads it from the secret binding and reads `OPENAI_MODEL` from `wrangler.jsonc`.

## Cloudflare Access authentication

Cloudflare Access handles sign-in. The Worker accepts verified identity through native `ctx.access` when available, or validates the RS256 JWT from the configured team’s public keys. It checks audience, identity and token validity and fails closed on invalid configuration or credentials. The verified lowercase email, or subject when email is absent, scopes every private database query. Plain identity headers cannot authenticate a user.

Set `ACCESS_TEAM_DOMAIN` to the Access team hostname without `https://` and `ACCESS_AUD` to the protected application's AUD tag. Find the team domain in Zero Trust settings and the audience in the application's additional settings. [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)

### Local development

If `.dev.vars` does not exist, copy `.dev.vars.example` and set `DEV_AUTH_USER=dev@example.com`, or the existing local owner identity (older installations may use `local`). Run `node dev.mjs` at `http://localhost:8765`. The runner warns when local authentication is active. The production Worker never enables this option.

For a safe demo with 112 synthetic cards in seven decks, use:

```sh
node scripts/demo.mjs
```

Open `http://localhost:18872`. The demo copies source files and migrations into a temporary directory, creates a separate database, and removes that directory when stopped with Ctrl+C. It does not read or copy `.dev.vars`, and its child process has no OpenAI key. Use `RECALL_DEMO_PORT` to choose another loopback port if necessary.

## How data flows

1. When you select **Save card**, `views/cards.js` reads the form and calls `api.js`.
2. `api.js` uses `fetch()` to send a `POST /api/cards` request to the server.
3. `worker.mjs` routes the request to `routes/cards.mjs`, which validates the input and calls `db/cards.mjs` to save the card.
4. The database returns the result, and the API sends a JSON response back to `api.js`. The view updates the card list or displays an error.

## How to add a feature

- **New screen.** Add markup in `src/frontend/index.html`, create a module in `src/frontend/scripts/views/`, and connect it from `src/frontend/scripts/main.js`. Add styles to `styles/main.css` as needed. If the screen has its own URL, add it to `src/backend/lib/assets.mjs`.
- **New API route.** Add a handler in `src/backend/routes/` and register its path and HTTP method in `worker.mjs`. Put any SQL in `src/backend/db/` and call the route from the view through `src/frontend/scripts/api.js`.

## Organize decks and cards

- Select a deck and choose **Rename** to change its name. Press **Enter** to save or **Escape** to cancel.
- Select up to 100 cards and choose **Move to…**, then pick a destination deck. **Clear** deselects the cards. A card with a matching front in the destination stays in its current deck. Matching ignores case.
- To move a single card while editing it, change **Deck** and save. If the destination already has that front, change the front or choose another deck. A successful move preserves the card’s schedule and takes its review history to the destination deck.

## Generate vocabulary from text or a topic

Choose a deck and select **Import** (also available from Create). Choose **From text** to extract vocabulary from a passage, or **From topic** to create words for a subject or situation. The destination deck supplies both languages. Choose 1–30 cards, CEFR A1–C1, vocabulary type and optional learning context. Text extraction returns fewer cards when the source cannot support the request.

**Standard** is the default: deterministic checks, with at most two upstream requests for topics and one for text. **Enhanced** adds an explicit AI review, for at most three topic requests or two text requests total. Enhanced and **Regenerate (uses API credits)** can consume extra credits. All modes require manual review; article structure checks cannot prove German gender, and AI review can be wrong.

The preview shows actual candidate, accepted, duplicate, rejected and request counts. Select/deselect all, edit or remove drafts, inspect warnings and play source/translation through local voices. **Save selected cards** is the only action that saves vocabulary. Recoverable errors keep existing drafts in the open tab. If a destination changed, use **Recheck destination** before saving; this does not call OpenAI. Drafts are not recovered after a reload.

Settings → **AI Usage** shows the last 30 days of operations, dispatched requests, accepted previews, reported tokens, failures and partial results. Token totals are not billed prices. Saved generated cards are not attributed, and no monetary estimate is invented. Speech and deterministic practice analytics use no OpenAI requests.

### Configure OpenAI

1. If `.dev.vars` does not already exist, copy the example configuration from the project folder.

   ```sh
   cp .dev.vars.example .dev.vars
   ```

2. Set `OPENAI_API_KEY` to your API key and `OPENAI_MODEL` to a model ID that supports Structured Outputs in the Responses API. Restart `node dev.mjs` after changing the file. Git ignores `.dev.vars`.
3. In production, set `OPENAI_API_KEY` as a Worker secret and `OPENAI_MODEL` in Wrangler’s `vars`. Only the Worker reads the API key.
4. Optional: set `AI_ENHANCED_ENABLED=false` to disable Enhanced. Set `OPENAI_VERIFY_MODEL` only if you deliberately want a different verification model; otherwise it uses `OPENAI_MODEL`. No automatic model upgrades occur. Local changes require a server restart.

### Languages and prompts

`src/backend/config.mjs` defines supported languages, levels, defaults and execution limits. The browser reads public choices through `GET /api/config`. Generation lives in `src/backend/lib/generation/`: separate prompts in `prompts.mjs`, strict schemas in `schema.mjs`, structural validation in `quality.mjs` and bounded orchestration in `pipeline.mjs`. Add languages consistently to the language configuration, prompts and tests; German rules apply only to German source decks.

Each owner and IP has a rolling allowance of **20 dispatched requests/hour**, with the operation's full possible budget reserved up front. One operation per owner can run at a time; each has an 85-second upstream deadline and a maximum of 8,000 output tokens per call. Topic generation requests a 20% candidate surplus, rounded up and capped at 36, and allows one targeted top-up. Existing vocabulary stays on the server for duplicate checks, limited to 10,000 destination cards. [Architecture, API, budgets, privacy and limitations](docs/v2.3-ai-generation.md).

The local server applies migrations at startup. The Sites deployment package includes those same migrations for D1.

## Spaced repetition (SRS)

Ulang schedules when each card comes up for review again. Difficult cards return sooner, and easy cards get longer intervals. **Study** shows cards due now and new cards within the account-wide daily allowance. Deck badges separately show cards due later today.

| Rating | Schedule |
| --- | --- |
| **Again** (1) | Schedule the card for 10 minutes from now. Refresh reviews once it is due. |
| **Hard** (2) | Increase the interval slightly. The first interval is one day. |
| **Good** (3) | Use the standard interval. The first two intervals are one and three days. |
| **Easy** (4) | Increase the interval faster. The first interval is four days. |

Press **Space** to reveal the answer. Translation, example, example translation, and note each have a label when present. At the end of a session, **Practice anyway** lets you practice without changing schedules or review history.

Change the daily new-card allowance in Settings. Scheduling constants `AGAIN_DELAY_MINUTES`, `MAX_INTERVAL_DAYS`, `STARTING_EASE` and `MIN_EASE` remain in `src/backend/config.mjs`. The scheduling rules and interval labels are in `src/backend/lib/srs.mjs`.


## Data management and reliable reviews

Open **Settings → Data Management** to inspect practice sessions and attempts, view mistakes, export practice history, deliberately clear practice history, or transfer vocabulary and backups. Full v2 backups use `.jsonl` (JSON Lines) and include decks, cards, schedules, scheduled reviews, practice history and account learning preferences. Recovery requires preview, explicit confirmation and an empty library/practice history. Existing data is preserved; v2 does not merge into a populated account. Device settings and review undo receipts are not included. CSV carries vocabulary and language pairs only.

V2 transfers are capped at 128 MiB, 5,000 pages, 1,000 decks, 10,000 cards, 100,000 scheduled reviews, 20,000 practice sessions and 250,000 attempts; the first reached limit applies. Each page contains at most 100 records and is under 256 KiB. The verified synthetic round trip contains **2,000 cards, 10,000 scheduled reviews and 20,000 practice attempts** (324 pages, about 9.3 MB). These are tested SQLite results, not a live D1 capacity guarantee. CSV export supports up to 10,000 cards per selected deck/all-decks file without fetching histories. Legacy v1 JSON and CSV merge retain the old 512 KiB / 100-deck / 1,000-card / 4,000-review limits. Keep all downloaded files private: they are unencrypted.

Each scheduled review has a client operation ID and an expected card revision. Retry a pending rating with the same button to avoid advancing the card twice. **Undo last review** (U) restores the most recent review's previous schedule when the card has not changed. Older sessions must refresh. If sign-in expires, open the sign-in action in a new tab and retry in the existing tab. Pending changes and unsaved form input stay in memory while that tab remains open.

The [v2.1 data guide](docs/v2.1-data.md) documents transfer integrity, resume/cancel behavior, schema, privacy, limits and exact migration commands. Earlier release runbooks describe the legacy formats.


## Today, Decks, Study All and Practice

Today shows real scheduled reviews completed today, the daily goal, cards due now and later, available new cards, and a seven-day forecast of existing due dates. The estimated time uses 20 seconds per card until at least five reviews have been timed in this tab. The forecast excludes older overdue cards, which are already included in the due-now total. Recent decks use the latest review time, with alphabetical order when there is no history.

Select **Start daily session** or **Continue learning** to study all decks, due cards first and new cards distributed round-robin according to their position within each deck. Each card retains its own language pair and original deck. Individual deck study shares the same global new-card allowance. Large queues load up to 200 cards at a time and refill. Every rating is checked on the server and saved with the existing atomic review receipt; retry and undo remain available. **Again** waits until its actual due time. The review goal never blocks extra scheduled reviews.

On phones, Today, Decks, Create, Practice and Insights are available in the bottom navigation. Settings is at the top. Desktop uses horizontal navigation. The Create menu opens existing editing and import dialogs. Decks supports name search, sorting, global vocabulary search and paginated card lists. Open a deck to see its vocabulary, study, edit or move cards. The URLs `/`, `/decks?deck=…`, `/study?deck=…`, `/study`, `/practice`, `/insights` and `/settings` support refresh and browser history. The older `/?deck=…` URL continues to open a deck.

## Practice modes

Choose all decks, one or several decks, difficult words, size and order. The Practice page shows the exact number of eligible cards before starting and excludes unsupported cards. Practice saves account-scoped metadata without writing review logs, SRS schedules, review receipts or daily allowance consumption. Reveal/check feedback says when a final choice is still needed. Next, retry or Exit saves the attempt; normal audio replay does not. A pending queue retries the same identifiers and shows Saving, Saved or Retry states.

| Mode | Activity |
| --- | --- |
| Flashcards | Reveal the translation and details. Mark known or missed, repeat missed cards or restart. |
| Reverse Recall | See the translation first and recall the learning-language word. |
| Typing Practice | Type the original vocabulary and compare it with the stored text. |
| Artikel Trainer | Choose der, die or das for German cards beginning with an article and a single capitalized noun. |
| Listening Practice | Hear vocabulary or an example first, then reveal and assess your recall. |
| Dictation | Hear an example and type the sentence. Review word-level and character-level differences. |
| Fill in the Blanks | Fill exact, case-sensitive vocabulary occurrences in stored examples. For German noun cards, keep the article as context. |
| Shadowing | Listen and repeat an example, optionally record yourself for up to 30 seconds, and play back or delete the clip. |
| Hands-Free Learning | Play vocabulary, translation and examples in sequence with configurable speed, pauses, repeats and fields. |

Typing, dictation and cloze normalize Unicode NFC and whitespace. Capitalization and article errors, typos and accents remain visible. Exact matches count as correct. Up to two character edits can receive near-match feedback, and punctuation can be ignored optionally. Learners can override feedback when another valid answer is absent from the stored card. Artikel Trainer uses a conservative written-form rule, and cloze skips inflected or otherwise unmatched examples without guessing. Repeated exact matches are all hidden.

Difficult words use up to the last five reviews within 30 days: Again adds three points and Hard adds one. Two latest Good/Easy reviews remove a word from the collection. Old mistakes age out. No score is invented for new cards or practice attempts. Practice mistakes also persist in a separate history for inspection across devices. The existing difficult-word selection still uses scheduled review history only; this phase does not invent a recommendation algorithm.

## Settings and audio privacy

Account learning settings are persisted in migration `0005_learning_preferences.sql`. The default limit of 10 new cards applies to the whole library, replacing the former 20 per deck. The default review goal is 30 and practice size is 10. Limits: new cards 0–100, review goal 1–500, practice size 1–100. Practice defaults to randomized Flashcards. The saved learning timezone starts with the first device's IANA timezone; it determines midnight and DST boundaries on every device. Changing it does not rewrite existing due dates. Moving a card keeps its existing introduction history, and undo reverses its review event. JSON v1 vocabulary backups still restore unchanged. Preferences are stored separately and included in a complete SQL database backup.

Voice identifiers, speech speed, automatic pronunciation, slow speed, hands-free pause, theme and reduced motion are device preferences in local storage. No identity, vocabulary, tokens or recordings are stored there. The speech engine uses Web Speech synthesis with a matching voice whose `localService` flag is explicitly true. German, English and Indonesian are supported with dynamic deck language selection. If no compatible voice is available, enable or download a local voice in the operating system and return to Settings to test it. Remote/default voice fallback is disabled. Listening and dictation need a local voice. Shadowing also permits reading and repeating when audio is unavailable. Speech rates are 0.6×, 0.75×, 1× and 1.25×.

Microphone permission is requested only after pressing Record. Recording uses native MediaRecorder, chooses a supported audio format and keeps the clip in memory via a temporary object URL. Recording stops when finished, at 30 seconds, or when leaving/hiding the page. Audio is never uploaded. Hands-free playback requires a user gesture and continues on speech completion events. A missing voice or browser suspension pauses playback and offers manual resume. Locked-screen and background playback on iOS are not guaranteed. [Local voice API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService) · [Recording format support](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static)

Text/topic vocabulary generation, optional Enhanced review and explicit regeneration are the paid API actions. Local speech and practice analytics remain independent of OpenAI.

Keyboard shortcuts: Space reveals the answer, 1–4 rate scheduled cards, A plays available pronunciation, U undoes the last scheduled review and Enter submits a typed answer or advances a revealed practice question. Native dialogs support Escape. Input fields and open dialogs take priority over study shortcuts. Pending review operations remain in memory and navigation is blocked until the retry completes or the server establishes a conflict.

See the [v1.2 release runbook](docs/v1.2-release.md) for deployment steps, limits, browser/device verification and recovery.


## Ulang identity and Insights

Forest & Ivory uses semantic tokens in `src/frontend/styles/tokens.css`; layouts stay in `styles/main.css`. Heading/body stacks prefer Manrope/Inter if installed, then native system fonts. Vocabulary prefers Lora if installed, then Iowan/Palatino/Georgia. No font files were imported, and no external fonts, analytics or tracking requests were added. Light, dark, system and reduced-motion preferences keep the existing storage keys.

The Stacked U artwork lives in `src/frontend/assets/brand/`. SVGs use geometry and outlined letters; PNGs include 16/32px favicons, 180px Apple touch icon, 192/512px app icons, a maskable icon and a Cloudflare login logo. The manifest supplies home-screen metadata, not offline support. To regenerate PNGs on macOS with the existing Swift/AppKit toolchain:

```sh
node scripts/brand-assets.mjs
```

This is optional development tooling; checked-in PNGs work on every deployment platform. See the asset license in that folder. [Cloudflare branding instructions](docs/cloudflare-branding.md) explain how to host only the login image publicly and configure basic branding manually without exposing protected resources.

Insights shows actual scheduled review events and rating counts for the last seven learning days, using the saved account timezone. Multiple reviews of one card count separately; undo and card deletion remove their events. Practice now persists in separate tables and remains excluded from the scheduled-review chart. Inspect it in Settings → Data Management. The upcoming forecast shows existing due dates separately, not predictions or proficiency scores. Today keeps a scheduled-review entry point even when there are no due cards or no vocabulary yet.

The public product name is Ulang. The Worker resource `recall-flashcards`, D1 database `recall`, `.local/recall.sqlite`, `RECALL_PORT`, session headers, backup format/file identifiers, authentication configuration and local-storage keys intentionally retain their compatible names. No migration was added for this redesign; pending migrations 0004 and 0005 belong to the earlier reliability/learning work.

The shared [development progress record](docs/development-progress.md) lists completed work, decisions, checks and remaining limitations.


## Practice history and privacy

Flashcards, Reverse Recall and Listening store explicit self-assessment. Typing, Dictation, Artikel Trainer and Fill in the Blanks store the original automatic outcome/category and any explicit learner override separately. Listening can also be marked as exposure only. Shadowing and Hands-Free record completed exposure, never pronunciation scores or fabricated accuracy. A completed hands-free card is counted once per session; replaying it does not add another attempt.

History contains IDs, mode, server timestamps, question order, outcome, assessment method, flags and optional bounded duration. Raw typed answers, recordings, JWTs and cookies are never included. Temporary recordings remain in the tab. Edits do not rewrite historical outcomes; moved cards keep their history. Deleted cards leave history with a missing card reference. **Clear practice history** removes sessions and attempts only, after typing `CLEAR PRACTICE HISTORY`.

Pending events contain only metadata in this tab's `sessionStorage`, separated by the authenticated account digest, limited to 200 events and 24 hours. Successful saves remove them. There are three automatic attempts per flush, plus manual Retry and online recovery. Stale/deleted cards and changed accounts are shown as failures; discard is explicit. Browsers may erase tab storage on close, and unfinished answers are not persisted until a final choice: keep the tab open until saved. The exercise queue itself is not restored after a reload; saved sessions remain inspectable as interrupted history. No third-party analytics service is used.
