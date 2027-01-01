# Sales and Trends

## Connect a reporting key

Complete the synthetic deployment and test its access policy first. Use a separate reporting database for each vendor.

1. In App Store Connect, open **Users and Access** and select **Integrations**. If the team has no API access yet, the Account Holder must request it.
2. As the Account Holder or an Admin, open **Team Keys** under App Store Connect API. Generate a dedicated key with **Sales and Reports** as its only role. If you cannot select that role, stop and check the account permissions.
3. Save the private key in a secure location outside the project. Apple allows one download. Record the Key ID and Issuer ID. Look up the vendor number in Payments and Financial Reports.
4. Configure the scheduled Worker using its secret bindings. Put the complete contents of the downloaded file in `APPLE_KEY`. Use `APPLE_KEY_ID` for the Key ID and `APPLE_ISSUER` for the Issuer ID. Set `APPLE_VENDOR` to the vendor number. Keep these values out of the web and notification Workers. Keep the key out of chat. Avoid shell arguments or CI settings that can expose its contents.
5. For each app, set `id` and `sku` in the private `APPS` configuration to the Apple ID and exact SKU shown under App Information. Use strings to preserve leading zeroes. A bundle ID cannot stand in for the SKU.

[Apple's team keys](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/) apply across the account. The importer discards rows outside the configured portfolio before storing totals. Apple can still return reports covering other apps to anyone holding the key. If a key is exposed, revoke it in App Store Connect immediately and replace it. Check the role there whenever you rotate the key. The importer cannot inspect the role itself.

## Timing and corrections

The scheduled Worker requests one [daily sales summary](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-salesreports) per run, starting with yesterday in Pacific Time. Each request uses a five-minute token scoped to the report. Apple [usually publishes by 08:00 Pacific Time](https://developer.apple.com/help/app-store-connect/reference/reporting/sales-and-trends-reports-availability) and keeps daily reports for one year. The importer checks the previous 365 dates. At ten-minute intervals, allow about 61 hours for a first pass, plus time for retries. The dashboard can show recent days while older reports arrive.

The importer checks successful days in the last week again after 24 hours. It revisits older reports every 30 days. Each valid report replaces the entire day in one D1 update. Invalid downloads leave previous figures intact. A missing file leaves a gap unless a prior download succeeded. For example, Apple can withhold a report for a day with no app sales. A successful file without any matching rows counts as zero. Adding an app or changing a SKU hides the old portfolio and starts another import. Sales data remains in D1 until replaced or deleted, including historical records outside the import window.

The Worker pauses requests after an authorisation error or rate limit. Check the key role and vendor number if access fails. If a particular date fails repeatedly, check the SKU mapping and inspect the file privately in App Store Connect. The importer accepts files up to 8 MiB before and after decompression. Very large portfolios can exceed the free Worker CPU allowance even below this size.

## Check the figures

Download the same Summary Sales report in App Store Connect for a published day. Choose a single app and compare the following figures in the original proceeds currency. Use Apple's [column definitions](https://developer.apple.com/help/app-store-connect/reference/reporting/summary-sales-report) and [product codes](https://developer.apple.com/help/app-store-connect/reference/reporting/product-type-identifiers).

| Figure            | Calculation                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Downloads         | Positive first app units, including free downloads. Redownloads have their own count. Updates and restored purchases are excluded.                        |
| Purchases         | Positive units with a positive customer price. This includes paid apps and paid subscription renewals.                                                    |
| New subscriptions | Positive units marked New, including trials.                                                                                                              |
| Renewals          | Positive units marked Renew or Renewal. Apple can include returning subscribers here.                                                                     |
| Refunds           | Absolute negative units, excluding bundle completion credits. Subscription upgrades can include a refund.                                                 |
| Proceeds          | Signed units multiplied by developer proceeds per unit. Credits reduce the total. Group by Currency of Proceeds, which may differ from Customer Currency. |

A paid subscription can appear in more than one count. Bundle sales cannot be allocated to individual apps and are excluded. Zero-unit adjustments can represent partial refunds. The dashboard flags these reports and omits such rows because they lack a reliable quantity. Proceeds are estimates until Apple issues a financial report. Server notifications provide a separate activity history and never increase these daily totals.
