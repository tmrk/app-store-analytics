# Private installation

Use a Cloudflare account with Workers Free and a domain already managed by Cloudflare. You need a spare hostname and a free Zero Trust organisation. Check the [free limits](architecture.md) against other projects on the account. Stop if setup requires a paid plan.

## Prepare a reviewed checkout

Fork the repository for your own release branch, or clone the public repository directly. Keep the remote named `origin` and the release branch named `main`. On a trusted machine install Git, Node.js 22.19 or later and OpenSSL. Run these commands from a clean checkout after reviewing the code. Use a disposable environment without account access to test contributions.

```sh
npm ci
npm audit --audit-level=high
npm run release -- --dry-run
npm run browser
```

The browser check uses Chromium at `/usr/bin/chromium`. Set `CHROMIUM` to an alternative executable if needed. The dry run uses synthetic settings, applies migrations locally and checks the bundled dashboard with a temporary signing key.

## Reserve a private instance

1. Sign in with `npx wrangler login` and check `npx wrangler whoami`. Record the intended account ID privately. Use one account throughout. On a headless machine use an authorised local session or a scoped Cloudflare API token stored in your credential manager.
2. In Workers & Pages choose a unique prefix. Check that Worker names ending in `-dashboard`, `-inbox` and `-importer` under that prefix are unused. Check DNS and Worker routes for the proposed dashboard hostname. Leave existing sites and wildcard routes alone.
3. In Storage & databases, create a D1 database named with that prefix followed by `-reports`. Copy its database ID. Keep the database separate from every other instance.
4. In Cloudflare Zero Trust, configure a [login method](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) such as one-time PIN. Under Access controls, add a self-hosted application for the exact dashboard hostname. Leave the path blank to cover all paths. Set one Allow policy with an Emails include rule containing only your address. Check that no other policy applies. Use RS256 and a short session. Copy the application audience tag (AUD) and the team name before `.cloudflareaccess.com`.
5. Copy the [settings template](config.example.json) outside the checkout. Use the hostname without a scheme or trailing slash. Enter the same email address as the Access rule. Keep `mode` set to `demo`. List the display currencies with the default first. Set `tax` to your income tax percentage, or 0 to hide the estimate.

```sh
umask 077
mkdir -p "$HOME/.config/store-analytics"
cp docs/config.example.json "$HOME/.config/store-analytics/instance.json"
chmod 600 "$HOME/.config/store-analytics/instance.json"
```

Edit that private file in a local editor. Keep the settings outside version control. Avoid synchronised folders and online editors.

## Deploy synthetic data

Review the exact revision on GitHub and check the successful Checks run on that commit. Supply its full 40-character hash in place of the placeholder.

```sh
npm run release -- "$HOME/.config/store-analytics/instance.json" '<reviewed-commit>'
```

The command requires the checkout to match the reviewed tip of `origin/main`. It builds locally, applies D1 migrations and publishes the dashboard with a [Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Cloudflare manages its DNS and certificate. Cancel any unexpected prompt to replace an existing record. The demo displays synthetic data and leaves the reporting key unset. The public demo button in the README is a separate static site.

Check the following before enabling Apple data.

- In a private browser window, visit the root and `/api/report`. Both should take you to Access. An unexpected 403 can indicate a missing Access application or mismatched settings. An anonymous 200 is a release blocker.
- Sign in with the allowed address. Check that Demo appears. Sign out from Preferences and confirm the dashboard cannot be reopened without authentication. Test an unlisted address you control. Check Access logs for the decision.
- Check that the dashboard has no workers.dev address or preview URLs. Inspect the response headers on the page and API for `Cache-Control: private, no-store`. Test both phone orientations. In Safari use Share, then Add to Home Screen. The installed app requires an online session.

## Connect Apple

Follow [Sales and Trends](sales.md) to create the dedicated reporting key. Secure the file with `chmod 600`. Merge the [live fields](live.example.json) into the same private JSON object. Preserve the existing Access fields. Set `mode` to `live` and use the absolute path to the downloaded key. To keep the key off this computer, omit `keyFile`, `keyId`, `issuer` and `vendor`, then [add them in Cloudflare](sales.md#connect-a-reporting-key). The reports identify your apps. To select some of them, or to use notifications or Analytics Reports, [list them](sales.md#choose-the-apps).

For notifications, enter the account’s workers.dev subdomain label in `subdomain`. Omit that field to skip the inbox. Run the same reviewed release command again. The reporting Worker now runs every two minutes. The optional analytics schedule runs five minutes later. Check Data sources in Preferences after the first scheduled import. Compare a published day with the [sales calculations](sales.md#check-the-figures). Confirm that Demo has disappeared.

Connect [notifications](events.md) only after inspecting the inbox endpoint. It uses the address `https://<prefix>-inbox.<subdomain>.workers.dev/notifications`. Leave existing notification consumers in place. Check the first genuine event against Apple’s records. Avoid publishing screenshots of the connected instance.

## Updates and recovery

Review the changes on GitHub before updating, especially migrations and dependency changes. Use a fresh checkout of the reviewed commit and repeat the checks. Reuse the private configuration with the new hash. Keep automatic production builds disabled. The release script applies changes Worker by Worker. If a release fails partway through, check the deployed versions before retrying.

Use Cloudflare version history to roll back individual Workers to a compatible release. Database changes persist through Worker rollback. Review D1 recovery options before applying schema changes. To disconnect, disable the schedules first, revoke the Apple key and remove the importer. Remove any notification forwarding before deleting the inbox. Returning to demo mode alone leaves existing infrastructure and stored data in place. Remove the dashboard before deleting its Access policy.
