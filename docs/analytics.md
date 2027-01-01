# Conversion estimates

Conversion uses two daily Analytics Reports. You can leave this feature off and still import [Sales and Trends](sales.md).

## Enable reports for an app

1. Ask an App Store Connect Admin to check [existing requests](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-analyticsreportrequests) for the app. Reuse an active `ONGOING` request when possible. A request marked `stoppedDueToInactivity` needs replacing.
2. If necessary, the Admin can [request reports](https://developer.apple.com/documentation/appstoreconnectapi/post-v1-analyticsreportrequests) once using a separate authenticated App Store Connect API client. Use the body below with the app’s numeric Apple ID as a string. Keep the Admin key outside this project and Cloudflare. The importer uses the same dedicated **Sales and Reports** key as the sales import.
3. Put the response’s `data.id` in the matching app’s `request` field in the private `APPS` configuration. Keep the app’s own `id` unchanged. Apply the updated configuration to the scheduled Worker and dashboard.
4. Allow [one to two days](https://developer.apple.com/documentation/appstoreconnectapi/downloading-analytics-reports) for Apple to produce the first reports. The scheduled Worker reads one daily report instance per run, rotating between apps and report types. It starts with the most recent available instances. Historical coverage depends on what Apple still lists under the ongoing request.

```http
POST https://api.appstoreconnect.apple.com/v1/analyticsReportRequests
Content-Type: application/json

{
  "data": {
    "type": "analyticsReportRequests",
    "attributes": { "accessType": "ONGOING" },
    "relationships": {
      "app": { "data": { "type": "apps", "id": "<app-apple-id>" } }
    }
  }
}
```

Omit `request` to stop importing an app’s analytics. This hides its conversion figures without deleting previous totals or cancelling any shared report request at Apple.

## Check the estimate

Use the same [UTC dates](https://developer.apple.com/help/app-store-connect/measure-app-performance/differences-in-reporting-tools) in both standard reports. Sales summaries use Pacific dates and play no part in the calculation.

- In [App Store Downloads](https://developer.apple.com/documentation/analytics-reports/app-download), sum `Counts` for first-time downloads only.
- In [App Store Discovery and Engagement](https://developer.apple.com/documentation/analytics-reports/app-store-discovery-and-engagement), sum `Counts` for `Impression` events. Page views are excluded.

For each app, include only dates present in both reports. A date containing only updates has zero first-time downloads. A missing date contributes neither downloads nor impressions. Divide the combined downloads by the combined impressions and multiply by 100. A zero denominator leaves the rate unavailable.

For example, 75 first-time downloads and 2,500 impressions give 3%. This ratio can exceed 100% because a download can come from a direct link. It cannot tell you which impression led to a download. [Apple’s conversion rate](https://developer.apple.com/help/glossary/conversion-rate/) includes pre-orders and uses unique device impressions. Summing unique counts across rows could count a device more than once.

Apple’s [privacy thresholds](https://developer.apple.com/documentation/analytics-reports/privacy) for detailed reports can suppress rows involving fewer than five users or devices. The importer uses the standard versions of both reports. It makes no assumptions about missing data.

## Delays and corrections

Apple allows two days for downloads to settle and three for impressions. Later [corrections](https://developer.apple.com/documentation/analytics-reports/data-completeness-corrections) can still replace individual dates. Compare the latest processing date for each source and sum all segments of that instance. Earlier versions of the same date are discarded.

The importer checks file sizes and checksums before publishing totals. Failed instances are eligible for another attempt after six hours. Each instance can contain up to eight segments totalling 1 MiB compressed, with a 4 MiB limit per decompressed segment. Large files can exceed the free Worker CPU allowance sooner. Persistent gaps warrant checking the request status and Worker resource limits. Only daily counts and import metadata are kept in D1.
