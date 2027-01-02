# Verification record

Read AGENTS.md before making changes. Use Node.js 22.19 or later. Keep operational settings outside the checkout. Preserve the separation between the public synthetic build and private Workers.

## Local checks

- The public repository has secret scanning and push protection. Main rejects force pushes and deletion. The checks workflow has read-only access. No production secrets are configured in GitHub.
- Synthetic sales tests cover missing days and corrections. The local Workers runtime imported a simulated gzip report into D1. Conversion tests use matching UTC dates and include checksums and correction handling.
- Sales are stored by product with the customer price. Totals convert through daily Frankfurter rates, and tests cover a missing rate or a failed download. A day for which Apple reports no sales counts as zero after two days. The wording of that reply comes from developer forum reports and needs checking against a real response. The first real reports, imported on 2 January 2027, were read without errors.
- Without a configured list, apps are found in the sales reports. Tests cover a purchase whose app is missing from the report, a renamed app and blank columns filled with a space.
- The after-tax estimate applies one percentage in the browser. Tests cover its rounding, and check that breakdowns by app, product and country add up to the total.
- A temporary certificate authority signed synthetic notifications for the local runtime. Tests cover invalid signatures and duplicate deliveries. The verifier uses offline certificate validation.
- The private build has been exercised with simulated Access keys and partial reports. A browser check confirms that an expired session clears report data. The release dry run compiles the Workers and applies the migrations to local D1.
- Browser checks cover five widths from 320 to 1,366 pixels, with accessibility scans at 390 and 1,366. They exercise touch and keyboard selection, long date ranges, each breakdown and the calculation for a single sale. Phone and desktop screenshots were reviewed in light and dark modes using Chromium. Safari on an iPhone has not been tested.

## Deployment still required

1. Done on 1 January 2027. A private instance runs with synthetic data behind Access. Anonymous requests and forged headers or cookies reached only the sign-in page. The workers.dev address and preview URLs are off.
2. Signing in with the authorised address works, as confirmed by its owner on 2 January 2027. An unlisted address and the installed app on an iPhone remain untested.
3. The instance has run in live mode with the dedicated Sales and Reports key since 2 January 2027. Compare the completed import with App Store Connect. If available, enable Analytics Reports separately.
4. Configure the notification URL without interrupting existing consumers. Verify an authentic delivery and observe CPU usage under the free limits. Check subsequent sales corrections against Apple.

No real total or notification has been verified against Apple. Two measured imports of small reports used 5 and 6 ms of CPU time, against a limit of 10 ms. One run therefore handles a single day.
