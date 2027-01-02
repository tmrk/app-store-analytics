# Live activity

App Store Server Notifications V2 can report In-App Purchases and subscription changes within moments. Delivery times vary. App downloads and daily proceeds come from reports. You can use those reports without enabling notifications.

## Connect an app

List your apps in the private settings, then deploy the notification Worker. The release sets its `APPS` secret. Each app needs its App Store ID as a string and its exact bundle identifier. Use the same values as the dashboard. Keep the reporting key out of this Worker.

In [App Store Connect](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications), choose the app and open App Information. Under App Store Server Notifications, set the Production Server URL to the notification Worker's HTTPS address with `/notifications` appended. Choose Version 2 and save. Repeat for each app.

If the production URL already serves another system, leave it in place. Configure that system to forward the original signed JSON to the Worker with independent retries. Replacing the URL could interrupt subscription handling. Apple also sends sandbox messages to the production URL when there is no separate sandbox URL. The Worker rejects sandbox transactions.

Keep the endpoint reachable by Apple. A browser sign-in challenge here prevents delivery. The dashboard should remain behind Cloudflare Access.

## Check delivery

An unsigned POST containing `{}` should return 400 once the Worker has its configuration. Check for an activity entry after a genuine production event. If you already operate an App Store Server API integration, you can separately [request a test notification](https://developer.apple.com/documentation/appstoreserverapi/request-a-test-notification) using its production endpoint. Look for ‘Test notification’ under the relevant app. A test delivery verifies the outer signature. A transaction also exercises nested signatures. Check Worker CPU limits and failed requests during both checks.

The Sales and Reports key cannot request a test notification or retrieve missing notification history. Never install an In-App Purchase key in this application.

## Interpretation and storage

A cancellation means auto-renewal was disabled. This can follow a refund, and access may continue until expiry. The feed uses the purchase date for charges and the revocation date for refunds where available. Expiries use the subscription expiry date. The signing time indicates when Apple signed the message and may differ from when the customer acted.

[Transaction prices](https://developer.apple.com/documentation/appstoreserverapi/price) are in the customer's currency before any deduction of commission. A zero price can reflect a trial. The feed omits amounts for multiseat subscriptions and refunds, which may be partial. Family Sharing grants appear separately. Administrative messages without a `data` object are ignored.

D1 keeps the notification UUID for deduplication and the fields displayed in the feed. Rows remain until you remove them. Raw payloads and transaction identifiers are discarded. The feed returns up to 500 recent events over the selected Pacific dates. Notifications never increase sales totals. A missed notification may leave a gap in the feed even after daily reports arrive.

## Verification and retries

The public endpoint limits the request body to 96 KiB. It checks ES256 signatures on the notification and any transaction or renewal data. The [certificate chain](https://developer.apple.com/documentation/appstoreservernotifications/jwsdecodedheader) must lead to the pinned SHA-256 fingerprint of [Apple Root CA G3](https://www.apple.com/certificateauthority/). Verification includes the Apple signing extensions and certificate validity at each signing time. This uses offline validation, so it cannot detect revocation before expiry. A root change requires a reviewed update to the pin.

The Worker matches production messages to both configured app identifiers. It rejects messages signed more than ten days ago and allows one minute of clock skew. Apple's [production retry schedule](https://developer.apple.com/documentation/appstoreservernotifications/responding-to-app-store-server-notifications) fits within this window. A database failure returns 503 so Apple can retry. Successful deliveries and duplicates return 204.
