# Submission spam protection — v4.1.28

Prepared from approved origin/main b21995f on branch codex/submission-spam-protection.

## Behavior

- Configure Cloudflare's Worker rate-limit binding for 10 score submission attempts per 60 seconds per connection IP, per Cloudflare location.
- Enforce before body parsing and all score database access, including malformed attempts, direct service requests and website service-binding requests.
- Use Cloudflare's CF-Connecting-IP, never caller-selected initials, request IDs or forwarded-IP headers. Missing IPs share an `unknown` bucket rather than bypassing the check.
- All attempts count, including receipt retries. A throttled retry can be repeated after the cooldown with its original request ID; existing idempotency prevents a second saved entry.
- Return HTTP 429 with Retry-After: 60. Browser retains the completed result, initials and request ID and displays `TOO MANY SUBMISSION ATTEMPTS · WAIT A MINUTE, THEN RETRY`.
- Missing or failed limiter stops submissions with 503; it does not silently disable protection.
- Reads, gameplay, release scheduling and report limits remain unchanged. No database migration or extra D1 calls. No IPs are added to score rows or application logs.
- Live and sandbox use distinct rate-limit namespaces. Live remains private.

## Boundaries

This is a burst deterrent, not one-entry-per-person enforcement. Shared Wi-Fi shares an allowance. Automated traffic below the limit, rotating IPs or different Cloudflare locations can still submit. Cloudflare counters are approximate and location-local, not an exact global quota. Do not describe this as complete anti-cheat or a guaranteed spending cap.

Source: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

## Validation completed locally

- 18 backend tests passed: limiter gate, identity key, cooldown model, failure handling, sandbox isolation, scoring, retries and reports.
- Real Wrangler Worker/D1 runtime passed, including actual rate-limit binding returning 429, read availability, valid save, same-receipt retry and release scheduling.
- Browser test passed: 429 message, preserved score/request ID, subsequent validation and lost-receipt retry, exactly one saved result, mobile fit, v4.1.28 static and active-pack labels.
- Sandbox Worker dry run passed with the intended testing D1 and 10/60s binding.

## Review and rollout

Not pushed, merged or deployed. Review before pushing/merging per AGENTS.md. Sandbox first; GitHub Pages environment approval is a separate step after the workflow pauses. Before live promotion, verify sandbox throttling and recovery, and verify the website service-binding path preserves connection identity. An authenticating production test must be read-only or use deliberately invalid bodies so it cannot create score entries.

Rollback is code/config only: remove the limiter with the Worker code that references it, and restore the prior client if needed. There is no database change to reverse.
