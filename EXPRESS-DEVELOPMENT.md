# Express implementation review

Historical Quick VI branch notes below. The VS implementation supersedes the
unranked-only behaviour: Quick VI now has submissions and its own leaderboard.
See `docs/VS-MODE-REVIEW.md` for current behaviour, migrations and validation.

Branch: codex/page302-express
Base: origin/main at b181cc4
Build: v4.1.40_002
Specification: Page302 Express Game Design v4, including the approved 17 November addendum.

## Playable review

Open http://127.0.0.1:8765 while the local preview server is running.

To restart from this checkout:

```powershell
node tools/build-pages.cjs
node tools/express-preview.cjs
```

The preview uses bundled game packs, not the live daily release. Its score service is in memory;
it does not contact production or publish scores. Closing the server clears preview receipts.
Browser progress persists locally. The preview banner makes this distinction visible.

## Implemented

- Equal Quick VI and Full XI choice cards; no default mode. Returning saves restore the selected roster directly.
- Accessible Quick VI / Full XI tabs appear after selection: active blue fill and inactive blue outline.
- Fixed GK1, DF1, DF2, MD1, MD2, AT1 projection; manager and extra Full answers remain intact.
- Existing validation, global person uniqueness, pack-dependent rarity and linked-club scoring are reused.
- Express score, club usage and answer feedback replay visible answers in their original acceptance order.
- Six-player completion and answer-free Express sharing do not prepare or send a leaderboard submission.
- Full continuation preserves answers and focuses an available slot. Full results keep their original request identity.
- Mode switches, draft surnames, selected clubs, accepted timestamps, guess counts and browser recovery persist.
- The existing footer Results button reopens Quick VI results; no duplicate roster actions or Undo control.
- Version 1 saves migrate without deleting the original. Invalid saves display recovery controls.
- Version 2 writes use Web Locks and revision checks. A stale tab stops and retains a recovery snapshot;
  it cannot overwrite newer progress. Explicit New Game replaces an attempt under the same lock.
- Daily-release mismatch blocks further entry/switching and closes the checkpoint.
- Startup waits until adapters have loaded before recovering saved progress.
- The website build includes all Express assets. Set window.PAGE302_EXPRESS_ENABLED=false before
  express.js loads to use the original Full interface and legacy persistence.

## Repository findings applied

Current approved packs have **11 club-seasons**, despite the specification saying 12.
Both modes retain the actual approved pack unchanged.

Club multipliers are awarded in acceptance order; existing Full points are not retroactively
repriced. Express replays its selected answers in that same order with the current engine functions.
Packs 001–008 have earlier rarity values; pack 009 onward uses the newer points table.

Legacy squad array index 11 is a blank separator and MAN is index 12. Migration maps these to
stable position IDs. All four existing formations support Express. The current app chooses its
formation from the pack, so no new formation picker was introduced.

## Validation

32 targeted tests passed:

```powershell
node --test tests/express-browser.test.cjs tests/score-submission.test.cjs tests/keyboard-visibility.test.cjs tests/express-attempt.test.cjs tests/approved-score.test.cjs tests/eligibility.test.cjs tests/multiclub-scoring.test.cjs
```

Coverage includes ten repeated switches, hidden manager/answers, six-player sharing with zero
submission calls, approved Full score verification, lost receipts and retries, legacy
migration, malformed-save recovery, reset, draft reload, browser history, stale tabs, release
rollover and delayed feature-script loading. Mobile keyboard checks passed in Chromium and WebKit.

The explicit website build succeeded (130 files). The built preview passed 320px, 390px,
desktop and landscape overflow checks. Feature-disabled baseline and enabled screenshots are
in outputs/express/. Run node tools/verify-express-preview.cjs with the preview server running
to recreate them. These generated artifacts are excluded from Git.

On this computer, Node and Playwright can be resolved with:

```powershell
$env:NODE_PATH='C:/Users/vince/Documents/ChatGPT/Page302_codex/node_modules'
& 'C:/Users/vince/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe' --test tests/express-browser.test.cjs
```

## Review limits

- Tests simulate touch/keyboard behavior; physical iPhone/Android and PWA installation review is still needed.
- Progress is browser-local. No cross-device account synchronisation was added.
- Browsers without Web Locks keep the current game in memory and explain that saving is unavailable.
- Legacy timestamps cannot be invented; missing timestamps remain null.
- Other older browser suites have not all been adapted to the new mandatory mode choice.
- Delivery is limited to the feature branch; no merge or production deployment is included.

## Product review changes

Mode names are Quick VI and Full XI. Selection benefits read 6 PLAYERS and 11 PLAYERS.
Quick VI hides formation. Both modes omit the extra roster progress line and action buttons.
Quick VI results reuse Full result score and squad-row styling, with a centred heading and share icon.
The share remains unranked and never submits to the leaderboard.

Mode selection and resume share the team panel with the roster. The top toggle appears only after selection; the choices are replaced by the selected roster. The separate score-recalculation sentence is removed. Initial loading does not open a modal or move keyboard focus.

After the first mode selection, reload restores the selected roster directly. Mode choice returns only for New Game or a legacy save with no prior mode.

Quick VI sharing uses the approved five-line message: challenge question, mode/game number, score, six rarity indicators and the Page302 link. Result buttons have coloured outlines and hover/focus fills.
