# Project record

Read AGENTS.md before making changes. Use Node 22.19 or later and npm ci.

## Decisions

Keep the dashboard behind Cloudflare Access. A separate public Worker receives signed Apple notifications. Only a scheduled Worker can read the reporting key. Store aggregates and selected event fields in D1. Never add notifications to sales totals. Keep the synthetic demo usable locally without an account.

## Progress

The public repository uses the MIT licence. GitHub secret scanning and push protection are enabled. The initial local inspection found no usable Cloudflare session.

## Outstanding

Finish the interface and reporting Workers, run synthetic tests and review access controls. Verify the deployment with synthetic data before connecting Apple. Record live checks separately.
