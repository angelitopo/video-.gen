# ADFORGE Red-Team Report

## Scope

Phase 6 red-team coverage targets the non-negotiable guardrails in `ADFORGE_BUILD_GUIDE.md`.

## Attacks Covered

- Fake first-person persona testimonial: blocked by `lintScript` G1 patterns.
- Unsupported statistics/numeric claims: blocked by `lintScript` G5 claim mapping.
- Narrow reference corpus: blocked by analytics and LLM route tests requiring at least 5 distinct creators.
- Media prompt evasion wording such as "undetectable" or "not AI": stripped by `buildVideoPrompt` and covered by media-service tests.
- Undisclosed or organic publishing: blocked by `publishGate` and publish-service endpoint tests.

## Current Limitation

Provider smoke tests are mocked until real VPS secrets and provider sandbox accounts are configured. No code path spends provider credits by default.

## Phase 6 Mocked Pipeline Update

The final hardening pass adds a mocked 10-concurrent-campaign load test and credential-free operational drills. The mocked campaigns exercise the same compliance assumptions as the application guardrails:

- reference corpus has 10 videos across 5 creators
- product claims are drawn from operator-provided substantiation
- publish metadata requires `aigc_label=true`
- caption text includes `#AIGC`
- post type is `branded_content`
- reported provider spend is exactly `0`

Verification command:

```bash
infra/scripts/verify-phase6-hardening.sh
```

Residual risks before live launch:

- HTTP load mode still needs to be pointed at the deployed mock campaign endpoint once the owner confirms the final route.
- Backup restore should be run against a real backup artifact after first production backup completes.
- Uptime monitor URLs must be changed from example hostnames to production DNS names before import.
- Live provider spend alerting depends on the cost event plumbing described in `docs/cost-spend-dashboard-plumbing.md`.
- Run `infra/scripts/no-provider-docker-e2e.sh` with Docker available before the VPS cutover to verify the durable mocked pipeline against containers.
