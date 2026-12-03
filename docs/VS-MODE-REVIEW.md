# VS Mode and Quick VI leaderboard review

Sandbox branch: `codex/vs-mode`, based on approved `origin/main` at `b181cc4`.
Quick VI components incorporated from `origin/codex/page302-express`.
Build: `v4.1.61_002`; the displayed suffix follows the active pack, for example
`v4.1.61_003` for pack 003. User approved publishing to the isolated hosted sandbox
on 3 December 2026. Production deployment remains unapproved.

## Approved changes to the original specification

- Quick VI can submit scores and has its own daily leaderboard.
- Challenge entry offers NEW GAME and USE A CODE. The latter accepts initials
  and an existing six-digit receipt for the matching pack/mode, including one
  saved in another browser. It preserves local progress and creates no new
  leaderboard submission; repeat entry opens the same matchup.
- Footballer selection percentages use all accepted Full XI and Quick VI
  submissions for the pack. A footballer counts once per submitted squad.
  Submitting both modes contributes two squads; repeated completed games also
  contribute their distinct accepted submissions. Retries do not add a squad.
- Managers use Full XI submissions as their denominator because Quick VI has
  no manager. Each leaderboard retains independent score/guess rankings.
- Unlimited replay remains available. VS uses the latest completed squad for
  the relevant pack and mode. There is no one-game-per-player-per-day lock.
- Each particular challenge entry and its opponent snapshot are immutable.
  A new completion can create a new challenge; it cannot rewrite an existing
  shared matchup. One player can enter several separate challenges.
- A last-completed result survives starting a new game. Opening a friend's link
  offers that result without overwriting current progress, or allows the player
  to continue the current game.
- Matchmaking uses the existing initials and result code for each completed
  game. There is no separate browser/player identity token or ownership table.
  Links carry all current participants' initials and codes: one for the first
  invitation, two for the first result, three after the next entrant, and so on.
  Duplicate detection is per completed result, not per person. A distinct replay
  has a different code; it never replaces a previously shared squad.
- Each chain is capped at 20 completed entries. A full chain remains shareable,
  and players can start a separate challenge using their latest completed squad.

## Implementation

Quick VI retains the existing shared-attempt design: GK1, DF1, DF2, MD1, MD2,
AT1 from the daily Full XI formation. Its six-player scoring replays the
existing engine in original acceptance order. Full XI scoring is unchanged.
Quick VI contribution records now correctly reflect its awarded projection
points, including when hidden Full XI picks were entered earlier.

Both modes submit through the existing rate-limited score endpoint and approved
pack verifier. VS references these submissions, without creating a second
leaderboard entry. Guess counts come from the existing counter; the Quick VI
completion freezes its count before further Full XI guesses.

`backend/leaderboard.cjs` creates one frozen publication with separate rankings
and a shared footballer selection pool. Previously published snapshots remain
unchanged. Result links carry their game mode; the Scores screen offers Full XI
and Quick VI tabs.

`backend/cloudflare/vs-store.mjs` handles opaque challenge IDs, initials/code
lookup, entry, result retrieval and next-match creation. The atomic entry
statement selects the previous leader, enforces the 20-entry cap and inserts
the entrant together. Concurrent requests cannot both take the last place.
Score and guess ties share competitive rank; recorded entry order resolves
only which tied leader the next entrant faces.

`backend/vs-rules.cjs` freezes formation slots, selected club-season, rarity,
base points, awarded multipliers, final points and available pick order.
Combined squads use deterministic rectangular Hungarian assignment, enforcing
person uniqueness, preserving awarded points and shared contribution credit.
They are theoretical and never enter the leaderboard.

`vs-client.js` and `vs.css` provide invitation/acceptance, sequential slot
reveals, score accumulation, lead changes, Unicorn emphasis, manager showdown,
guess tiebreaks, skip/reduced-motion behaviour, squads, combined teams,
standings, manual sharing and next-day links. Full XI's normal reveal is
approximately 68–74 seconds, depending on Unicorns and ties; Quick VI takes
approximately 35–39 seconds. Positions run down the centre of a squad comparison,
with the active row expanded into the existing answer-feedback presentation.
Football hop/flash animations and score count-up respect reduced motion without
rushing the reading time. A sticky bottom strip tracks position winners/draws;
PAUSE, NEXT and SKIP give control over the pace. The current
engine has no separate squad-wide bonus to add: verified selection points
already sum exactly to the stored score.

Historical matchup participants remain fixed. Latest standings are labelled
separately and refresh while the final result is open. The combined squad is
derived from all completed participants on every result retrieval.

No notifications, mandatory accounts or permanent player identity were added.
Each shared link carries the completed games' initials and existing six-digit
receipt codes in its URL fragment, alongside the opaque challenge reference.
The visible share message contains no scores, guesses or answers. The server
resolves every code within the challenge's pack and mode, then reads the saved
score/squad; it never accepts scores from a link. The request IDs used for
submission retries are not shared. Initials need not be unique.

The result link works in a fresh browser with no prior state. A third entrant
receives both previous result references; their outgoing link includes all
three. The group record also retains concurrent additions, so sharing an older
link cannot remove another valid entrant. At 20 entries, invitations are replaced
with result sharing and START A NEW CHALLENGE. Existing entry retries still work.
Someone who finishes after the final place is taken can share the full chain's
results and use their saved squad to start another chain. Starting a new chain
does not reset ongoing progress or create a duplicate leaderboard submission.
Both modes' full 20-reference result URLs tested below 512 characters.

## Database migrations

Apply the existing migration sequence followed by:

1. `backend/cloudflare/migrations/0005_game_modes.sql`: adds the submission
   `game_mode` column, defaults existing submissions to Full XI and adds a
   mode-aware ranking index. Existing pack-wide receipt-code uniqueness remains.
2. `backend/cloudflare/migrations/0006_vs_mode.sql`: adds `vs_squads`,
   `vs_challenges` and `vs_participants`, with foreign keys, a unique completed
   submission/challenge constraint, a unique next-challenge parent, and squad
   and matchup immutability triggers. No daily player lock or identity table.

Migrations 0005 and 0006 passed local tests and were applied to the isolated
page302-scores-testing database on 3 December 2026. Production remains unchanged.
The 20-entry cap requires no additional migration.
Legacy receipts can acquire a VS squad snapshot when retried with their
original answers and verified against retained approved scoring data.
Existing leaderboard records and publications are not rewritten.

Pack opening/expiry and next-pack selection use the existing pack/scheduler
records. No separate midnight calculation, cron job or future-pack payload
endpoint was introduced. A missing next pack produces NEXT MATCH NOT
SCHEDULED YET rather than inventing a schedule.

Any eventual release must apply migrations and the compatible backend before
enabling the frontend. Once Quick VI rows exist, do not restore the old
Full-XI-only publication code: it does not understand mixed-mode submissions.
Keep the compatible backend if the frontend must be rolled back.

## Validation

Build 4.1.48 follows the supplied reveal mock-up: separate running-score panels,
expanded active answer boxes below a full-width position bar, compact completed
surname/club/rarity rows, and team-colour borders on the winning pick and position.
Team colours are green for the leader faced (left) and cyan for the challenger
(right), as approved. Historical matchups preserve those original roles. Rarity/club colours remain
independent. Seven VS browser flows passed and mobile reveal screenshots reviewed.

Build 4.1.46 review updates: persistent browser-local VS challenge menu,
centred headings, SQUADS paired by slot on desktop/mobile, and separate rarity
and club-usage colours. Seven VS browser flows pass, with focused reopen checks
covering dismissal and page refresh in both modes. No database migration needed.

- Final combined regression suite: **76 tests passed**, covering scoring, rarity,
  eligibility, receipts, publication, scheduler, CORS, rate limits, both modes,
  progress recovery, stale tabs, mobile keyboards and VS.
- Browser flows verify last-completed-result reuse in both modes while a new
  game is in progress. Earlier matchup rows remained unchanged after replay.
  Shared links carry one, two and three sets of initials/result codes, preserving
  the earlier references as the group grows. A fresh browser can reveal the
  shared result without an account, identity token or prior progress.
- Actual local Wrangler/Worker/D1 runtime check passed: migrations, rate-limit
  binding, scheduling, frozen publication, score validation, VS creation,
  initials/code lookup, snapshots, combined assignment and idempotent retry.
- Capacity checks cover both modes at 20 entries, rejection of entry 21,
  existing-entry retries, 20-row standings, combined squads, historical access,
  full-chain sharing and fresh-chain creation. Both SQLite and actual local
  Worker/D1 tests verify concurrent submissions for the final place. Browser
  checks preserve completed squads and ongoing progress in the overflow flow.
- Combined assignment matches an exhaustive optimum on small adversarial
  fixtures and beats independent greedy slot selection.
- Concurrent entries retain consistent opponent snapshots; concurrent
  Play Tomorrow calls return one next challenge. Closing-boundary entries
  fail while historical results and retries remain readable.
- Browser flows cover both automatic reduced-motion reveal and skipping, with
  identical final scores, plus duplicate initials and third-player standings.
- Browser leaderboard test confirms separate mode tabs and the shared
  footballer percentage pool.
- Mobile/desktop screenshots inspected; 360px result panels do not overflow
  horizontally. Chromium and WebKit keyboard regressions passed.
- Explicit website build passed: **132 files**. `git diff --check` passed.

Tests live in `tests/game-mode-leaderboards.test.cjs`, `tests/vs-mode.test.cjs`,
`tests/vs-capacity.test.cjs`,
`tests/vs-browser.test.cjs` and the existing affected regression suites.
Screenshots are local-only under `outputs/vs/`.

## Local review

From this worktree:

```powershell
node tools/build-pages.cjs
$env:PORT='8776'
node tools/express-preview.cjs
```

The preview serves the built site and an in-memory score database on
`http://127.0.0.1:8776`. Use separate browser profiles for separate participants.
It never contacts production. Its visible test banner and fixed fixture
schedule distinguish it from the real daily release. Restarting clears its
database; browser-local game progress persists.

## Hosting, costs and remaining review

The feature reuses the existing Worker, D1 database and release scheduler.
No paid service, notification provider or additional deployed infrastructure
has been provisioned. Incremental charges are zero while existing allowances
cover usage; added requests, reads, writes and retained squad storage otherwise
use the existing plan's rates. Actual traffic/account allowance headroom has
not been audited, so an exact monthly bill is not asserted.

References: [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[D1 atomic batch behaviour](https://developers.cloudflare.com/d1/worker-api/d1-database/).

Remaining review limits:

- Physical iPhone/Android native share sheets and WhatsApp handoff still need
  device review; automated tests substitute native sharing.
- Progress and the convenience copy of the latest completion remain
  browser-local. Shared results work without that state, using their codes.
  A link is intentionally shareable; there is no claim of exclusive ownership
  or separate authentication for a result code.
- Each chain is tested at the supported 20-entry cap. High traffic across many
  simultaneous chains has not been load-tested; existing rate limits remain.
- Historical legacy receipts require retained approved pack data to reconstruct
  a verified VS snapshot. Missing data is not replaced with guessed selections.
- Hosted sandbox publishing is approved. GitHub Pages requires separate approval
  after its environment gate pauses. Production migration/deployment is not approved.

## Final sandbox release check — 3 December 2026

All 76 regression tests passed at build v4.1.61. Actual local Worker/D1 runtime
tests passed, including the 20-entry race in both modes; testing Worker dry-run
passed. Website build contains 132 explicit assets. Git diff whitespace check passed.

Target only page302-scores-testing and D1 a1b78e57-c747-4f7e-8751-a41220916092.
The similarly named page302-scores-preview is the existing production database
and must not be migrated/deployed as part of this sandbox release.

Final UI differs from early mock-ups: leader green/left, challenger cyan/right;
text-only score headings; staggered compact answer reveal; winner-only ball/frame
celebration; shared white draw frame; no bottom position strip. Final statistics
include points in the central-label table. Squad/combined rows are compact with
expandable details, white surnames, and individual points hidden on mobile.
Combined score label is COMBINED SCORE; calculation remains theoretical and never
submits to the daily leaderboard. Footer VS history is browser-local.

The hosted sandbox currently has pack 021, closing 4 December at 00:00 London,
with no following pack scheduled. Play Tomorrow therefore cannot yet be tested
there. Physical-device native sharing and real-user feedback remain release checks.
