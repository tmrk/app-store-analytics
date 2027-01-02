# Sales and Trends

## Connect a reporting key

Complete the synthetic deployment and test its access policy first. Use a separate reporting database for each vendor.

1. In App Store Connect, open **Users and Access** and select **Integrations**. If the team has no API access yet, the Account Holder must request it.
2. As the Account Holder or an Admin, open **Team Keys** under App Store Connect API. Generate a dedicated key with **Sales and Reports** as its only role. If you cannot select that role, stop and check the account permissions.
3. Save the private key in a secure location outside the project. Apple allows one download. Record the Key ID and Issuer ID. Look up the vendor number in Payments and Financial Reports.
4. Give the credentials to the scheduled Worker alone. Either name the key file in the private settings, or omit `keyFile` and add the values in Cloudflare after the release. To do that, open the Worker ending in `-importer`, choose Settings, then Variables and Secrets. Add each value with the type Secret. Put the complete contents of the downloaded file in `APPLE_KEY`. Use `APPLE_KEY_ID` for the Key ID and `APPLE_ISSUER` for the Issuer ID. Set `APPLE_VENDOR` to the vendor number. Later releases keep these secrets. Keep these values out of the web and notification Workers. Keep the key out of chat. Avoid shell arguments or CI settings that can expose its contents.
5. Leave `apps` out of the private settings to include every app in the account. The reports supply each name and SKU, so an app appears after its first reported download, sale or update. To show only some apps, list them as described below.

[Apple's team keys](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/) apply across the account. With a list of apps, the importer discards all other rows before storing totals. Without one, it stores totals for every app. Apple can still return reports covering other apps to anyone holding the key. If a key is exposed, revoke it in App Store Connect immediately and replace it. Check the role there whenever you rotate the key. The importer cannot inspect the role itself.

### Choose the apps

An entry in `apps` needs the Apple ID as `id`, the exact `sku` shown under App Information, a display `name` and the `bundle` identifier. Use strings to preserve leading zeroes. A bundle ID cannot stand in for the SKU. Notifications and Analytics Reports also need this list.

## Timing and corrections

The scheduled Worker requests one [daily sales summary](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-salesreports) per run, starting with yesterday in Pacific Time. Each request uses a five-minute token scoped to the report. Apple [usually publishes by 08:00 Pacific Time](https://developer.apple.com/help/app-store-connect/reference/reporting/sales-and-trends-reports-availability) and keeps daily reports for one year. The importer checks the previous 365 dates. The first pass requests one day per minute and takes about six hours, plus time for retries. Four months take about two hours. The dashboard shows recent days while older reports arrive and says how many days it has requested. Once the year is complete, the importer checks for work every two minutes.

The importer checks successful days in the last week again after 24 hours. It revisits older reports every 30 days. Each valid report replaces the entire day in one D1 update. Invalid downloads leave previous figures intact. A missing file leaves a gap unless a prior download succeeded. Apple sends no file for a day without sales or downloads. The importer recognises that reply and records zero once the day is at least three days old. Apple can send the same reply before a report is ready. A report that has yet to appear stays missing. A successful file without any matching rows also counts as zero. Adding or removing the list, or changing an app within it, hides the old portfolio and starts another import. Sales data remains in D1 until replaced or deleted, including historical records outside the import window.

The Worker pauses requests after an authorisation error or rate limit. Check the key role and vendor number if access fails. If a particular date fails repeatedly, check the SKU mapping and inspect the file privately in App Store Connect. The importer accepts files up to 8 MiB before and after decompression. Very large portfolios can exceed the free Worker CPU allowance even below this size.

## Check the figures

Download the same Summary Sales report in App Store Connect for a published day. Choose a single app and compare the following figures. Check proceeds in their original currency before any conversion. Use Apple's [column definitions](https://developer.apple.com/help/app-store-connect/reference/reporting/summary-sales-report) and [product codes](https://developer.apple.com/help/app-store-connect/reference/reporting/product-type-identifiers).

| Figure            | Calculation                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Downloads         | Positive first app units, including free downloads. Redownloads have their own count. Updates and restored purchases are excluded.        |
| Sales             | Positive units with a positive customer price. This includes paid apps and paid subscription renewals.                                    |
| New subscriptions | Positive units marked New, including trials.                                                                                              |
| Renewals          | Positive units marked Renew or Renewal. Apple can include returning subscribers here.                                                     |
| Refunds           | Absolute negative units, excluding bundle completion credits. Subscription upgrades can include a refund.                                 |
| Proceeds          | Signed units multiplied by developer proceeds per unit. Credits reduce the total. Currency of Proceeds may differ from Customer Currency. |

Each line in the sales list combines identical sales from one day. It shows the product, the territory and your proceeds after conversion. Select a line to see what the customer paid, which can include sales tax, and how that amount becomes your proceeds.

## Currencies

The dashboard adds all proceeds together in the chosen currency. The scheduled Worker downloads [Frankfurter](https://frankfurter.dev) reference rates up to four times a day without an account or key. The request contains no sales data. The latest rates apply to every date, so a past total can move slightly from day to day. Apple sets its own rates when it pays. A currency without a rate is left out of the total and named in Data sources.

Set `currencies` in the private settings to choose the options offered. The first is the default.

## Income tax

Proceeds already exclude Apple's commission and any sales tax Apple collects. To estimate what remains after income tax, select the amount marked after tax or open Tax rate in Preferences. Enter one percentage. The browser remembers it. To set the same starting value on every device, add `tax` to the private settings. A rate of 0 hides the estimate.

The estimate applies the rate to every sale. It leaves out costs, allowances and thresholds, so it cannot replace a tax return. Ask your tax authority which charges apply. Some countries add social contributions to the income tax on private earnings.

## Limits

A paid subscription can appear in more than one count. Bundle sales cannot be allocated to individual apps and are excluded. Zero-unit adjustments can represent partial refunds. The dashboard flags these reports and omits such rows because they lack a reliable quantity. Proceeds are estimates until Apple issues a financial report. Server notifications provide a separate activity history and never increase these daily totals.
