# Security

Use [private vulnerability reporting](https://github.com/tmrk/app-store-analytics/security/advisories/new) for security issues. Include a minimal synthetic example. Remove credentials, hostnames and personal information before sending any report.

## Trust boundaries

The private dashboard uses an exact hostname and [validates Cloudflare Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) on every request. It checks RS256 against the team’s rotating keys, token expiry and issuer. It also checks the application audience and the single configured email. An email header alone grants no access. Missing configuration fails closed. Keep Access enabled over the entire hostname and keep preview URLs disabled.

All private responses use no-store directives. Do not configure cache overrides. The manifest supports installation without a service worker or offline database. Local storage contains display preferences. The client hides the page while in the background and reloads reports on return. A trusted device is still required. Device screenshots and already viewed content cannot be recalled remotely.

The notification Worker accepts only signed production messages at its configured endpoint. It stores a limited event summary. [Verification limits](docs/events.md#verification-and-retries) include offline certificate validation. Unauthenticated requests can still consume free request capacity. Monitor rejected deliveries and CPU failures. Avoid browser challenges on the endpoint.

Worker bindings are separate. The importer alone receives Apple credentials. It also requests public exchange rates, and that request carries no account or sales data. The D1 binding itself allows writes in each Worker. Read-only dashboard access is enforced by its application code. A compromised Worker or Cloudflare administrator could access stored data. Restrict access to the Cloudflare account. The Sales and Reports key is read-only across the Apple team. Its scope covers every app in the account, even when the settings list only some. The deployed application never needs an Admin key.

## Release controls

Keep secrets outside GitHub, including Actions and repository variables. Use isolated hosted runners for pull requests. The checks workflow has read-only repository access. Do not use a production machine as a runner. Never grant unreviewed code access to local credentials. The public deployment configuration builds only the standalone demo.

Review changes to the lockfile and deployment script before running a release from the reviewed checkout. Check for local environment files or injected build settings. Use a unique Worker prefix and never reuse a demo Worker for private data. The release script uses temporary files with restricted permissions and removes them on normal exit. If the process is killed, securely remove any abandoned private release directory. Keep Wrangler logs private.

If credentials leak, revoke affected keys immediately. Revoke active Access sessions if needed and disable the impacted route. Inspect deployment history and audit logs before restoring access. Removing a secret from the current revision cannot remove it from published history.
