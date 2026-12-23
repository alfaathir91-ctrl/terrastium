# Cost and quota audit

Read-only notes on how a highlight request is charged versus what it actually
uses. Nothing here changes billing.

## Current behavior (code)

- A highlight request is charged once: `cost = highlightTokens(count)` in the
  worker, checked against the daily plan limit before any model call.
- Full-video discovery can make **one model request per transcript window**
  (up to 8), sequential, each with its own retries.
- The API response's `discovery` block reports `aiRequests`, `aiRetries`,
  `aiLatencyMs`, per-request latency/status, window counts and coverage.
- Token usage is **unavailable**: the provider wrapper does not expose input or
  output token counts, so nothing is estimated or invented.
- The deployment currently runs with unlimited tokens, so the mismatch does
  not block requests today.

## What can and cannot be measured

| Item | Measurable |
|---|---|
| Number of provider attempts | yes (`discovery.requests`) |
| Retries | yes (`aiRetries`) |
| Latency per request | yes |
| Windows analyzed / failed | yes |
| Input/output tokens | no (provider wrapper) |
| Price per request | no tariff configured |

## Quota model options

| Model | Charge | Pro | Con |
|---|---|---|---|
| A. Flat per request (current) | `highlightTokens(count)` once | predictable, simple | undercharges multi-window videos |
| B. Per window | `highlightTokens(count) * windows` | matches model work | overcharges when windows are capped or a window returns nothing |
| C. Per analyzed window, retries free | `highlightTokens(perWindowClips) * windowsAnalyzed` | closest to real work | needs a product decision and a new formula |
| D. Measured tokens | bill actual input/output tokens | exact | provider usage is unavailable today |

Recommendation: keep A until token usage is available; if quota must be fair
for long videos, choose C with an explicit product decision. Do not switch
silently: it changes what free users can do.
