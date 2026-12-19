# Security Policy

CodeSluice audits AI-generated code for security flaws, so its own security bar is intentionally
high. Thanks for taking the time to report.

## Reporting a vulnerability

Please report security issues **privately** — do not open a public issue.

**How:** use GitHub's private vulnerability reporting →
<https://github.com/CodeSluice/open/security/advisories/new>. If that channel is
unavailable to you, write to `security@codesluice.de` with `SECURITY` in the subject.

Include:

- the affected package and version,
- clear reproduction steps,
- and the potential impact.

We aim to acknowledge reports within a few business days and will coordinate a fix and
disclosure timeline with you.

## Scope

In scope: the CLI, MCP server, VS Code extension, Python SDK and examples in this repository.

Out of scope: the proprietary scan engine, detector implementations and platform backend,
which live in a separate private repository. Do not paste secrets, tokens or customer code into
an issue; use the private channel for anything sensitive.
