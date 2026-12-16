# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately through the contact page
linked from the site footer — https://terrastium.alfaathir91.workers.dev/login —
instead of opening a public issue. Include the affected URL/endpoint, steps
to reproduce, and the impact you observed.

## Scope

In scope: the production site and its API (`/api/*`) on this domain, and the
source code in this repository. Please do not test third-party services
linked from the site (for example YouTube embeds or external media hosts).

## Current posture (summary)

- All studio APIs require a signed, HttpOnly session cookie; credential
  endpoints are rate-limited per IP + email.
- Per-user daily token quotas gate AI work (Free 150, Pro 500 tokens/day).
- Responses ship CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, and
  `Permissions-Policy` headers; no cross-origin API access is allowed.
- User-supplied URLs are SSRF-guarded (private/metadata hosts blocked,
  redirects revalidated); database access uses prepared statements.
- Secrets live only in Worker secrets / `.dev.vars` (never committed), and
  every new deployment is covered by the auth-gate integration tests.
