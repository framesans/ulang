<!-- Records what was actually checked and a repeatable manual checklist for Ulang. -->
# Ulang verification

Use synthetic data for these checks. `node scripts/demo.mjs` runs a copied project at `http://localhost:18872`; Ctrl+C deletes its temporary database. It never loads the real `.dev.vars`. The demo is a snapshot: restart it after source changes in the real project.

## Automated checks

Final run: **74 passed, 0 failed, 0 skipped**. `node build.mjs` and `git diff --check` passed. The isolated localhost workflow check passed. Semantic text colors against background/surface/elevated surfaces measured at least **5.17:1 light** and **6.54:1 dark**; this is a palette check, not a full accessibility audit.

```sh
node --test
node build.mjs
node scripts/verify-dev.mjs
```

The final command needs permission to bind a loopback port. It copies source and migrations to a temporary directory, uses a generated loopback port and synthetic identity, then verifies routes, scheduled review/undo, all nine practice selections, exports, source rebuilds, database persistence, Origin/Host checks and absence of recursive build loops. It stops its server and deletes its fixture when finished. No OpenAI calls are made.

## Browser checks performed

- Chrome native UI / DevTools responsive preview: Today rendered at **320, 375, 390, 430, 768, 1024 and 1440px**. The session action remained visible on phone-sized previews; navigation and content fitted the inspected viewports.
- Dark/system appearance inspected on Today; light appearance inspected in Settings. Settings showed the version/build identifier and available local voices.
- Scheduled review opened by direct URL. Space revealed translation, example and example translation with field-specific buttons and all four interval-labelled ratings.

These are emulated widths, not physical iPhone tests. Browser observations do not replace the automated owner-isolation and scheduling checks.

## Manual acceptance checklist

1. **Brand and navigation:** Today, Decks, Create, Practice, Insights and top-right Settings are reachable. Refresh each route; use Back/Forward and an old `/?deck=…` bookmark. Check the browser title, favicon and Add to Home Screen icon.
2. **Today:** inspect an empty library, empty deck, new cards without review history, due cards, later-today cards and a completed queue. Scheduled review remains reachable with zero due cards. Activity is saved review events, not the forecast or a fabricated score.
3. **Decks:** create and rename a long-named deck; Escape cancels and Enter saves. Add/edit a long German word; search within a deck and across decks. Select cards across pagination, clear them and move them. Duplicates are skipped. Deck actions opens export/delete controls; cancellation preserves data.
4. **Scheduled review:** reveal with Space, rate with 1–4, check previews and progress, undo with U, edit a card, exit and resume. Simulate a failed review request; retry the identical pending operation. Navigation and refresh must not discard a pending review. Again waits for its real due time.
5. **Audio:** front and example use the source language; translation and example translation use the target language. Test German→English and English→German. No hidden answer audio before reveal. Check Pronounce answer, slow speed, stop, preferred voice and cancellation on navigation. No remote/default voice fallback.
6. **Practice:** run Flashcards, Reverse Recall, Typing, Artikel Trainer, Listening, Dictation, Fill in the Blanks, Shadowing and Hands-Free. Check all/one/multiple decks, difficult words, size/order, exact eligibility, missing examples/voices, retry/override, repeat missed and summary. SRS schedules/history remain unchanged.
7. **Insights:** save a rating, inspect today's event and rating totals, then undo and inspect again. Check zero-history state. Account timezone determines the seven day boundaries; practice has no stored activity here.
8. **Appearance:** light/dark/system and reduced motion persist after refresh. At each requested width check long words, dialog scrolling, keyboard focus, 200% zoom, landscape and no horizontal page overflow. On an iPhone, check the software keyboard, notch and bottom safe area; content must remain reachable above navigation.
9. **Backups/import:** export JSON and CSV, preview a restore/import, cancel it, then confirm only a synthetic merge. Check the old `recall` backup identifier is accepted. Test text-generation drafts with a mocked provider, never a paid request merely for visual verification.
10. **Development:** in the normal development project, save frontend and backend edits. One server restarts, existing data stays in place, and the browser offers refresh without doing it automatically. While a dialog, study or practice session is open, finish it before using Refresh app. Restart manually after changing `.dev.vars`.
11. **Cloudflare:** apply the optional [branding guide](cloudflare-branding.md) manually, then verify allowed and denied login paths. This phase performs no production change.

## Still requires target-device verification

Physical iPhone Safari keyboard/safe-area behavior, real microphone permission and recording, local speech quality, background/locked-screen behavior, and live Cloudflare sign-in branding. No deployment or real D1 migration has been performed. Existing migration/backup limitations remain described in the v1.1/v1.2 runbooks.
