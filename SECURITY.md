# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Triathlon — especially related to GitHub OAuth sessions, webhook HMAC signature verification, API token handling, or HTML/MHTML document sandboxing — please **do not** open a public GitHub issue.

Instead, report it privately via **GitHub Security Advisories** (**Security → Advisories → Report a vulnerability**) on this repository.

## Security Model Notes

- **Solo-user OAuth lock:** Production authentication enforces an exact match against `ALLOWED_GITHUB_LOGIN` and signs session cookies with HMAC-SHA256 (`SESSION_SECRET`).
- **Fail-closed webhooks:** `POST /webhooks/github` rejects all requests unless `GITHUB_WEBHOOK_SECRET` is configured and the `X-Hub-Signature-256` HMAC matches in constant time.
- **Sandboxed HTML/MHTML documents:** Stored web captures are rendered inside `<iframe sandbox>` with strict network-blocking Content-Security-Policy headers (`default-src 'none'`), and scripts are disabled by default unless explicitly toggled per view.
- **Secrets:** Never commit `.dev.vars`, `.env`, `.pem`, or API tokens.
