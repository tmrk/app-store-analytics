# Data flow and operating limits

[HiwiKInsight](https://github.com/RedHiwiK/HiwiKInsight) combines server reports with an optional Swift integration and hosts its own SQLite service. [Yield](https://github.com/chen2he/Yield) receives subscription events through a Cloudflare Worker. A notification alone cannot establish daily first downloads or net proceeds. This design keeps the event stream separate from Apple’s daily reports. No code change in an existing app is required.

| Component | Entry point | Data access |
| --- | --- | --- |
| Public demo | Static assets | Synthetic data created in the browser |
| Dashboard | Access on a custom hostname | D1 queries, optional app list and Access settings |
| Importer | Cron only | Apple reporting key, public exchange rates and D1 updates |
| Optional inbox | Public POST on a separate hostname | App allow-list and D1 event inserts |

Preact renders a static client. The private dashboard uses [Worker-first routing](https://developers.cloudflare.com/workers/static-assets/binding/) so every asset passes the same check as the JSON endpoints. Chart navigation and comparisons run in the browser. The client requests batches of up to 31 sales dates, four at a time for long periods, and retrieves up to 500 notifications from the last six months of the period. The browser also calculates the after-tax estimate. Periods longer than 62 days are grouped into weeks. Those longer than 400 days use four-week groups. A visible tab polls the feed every 30 seconds and refreshes daily figures roughly every ten minutes. It stores display preferences only.

[Sales reports](sales.md) replace a day’s totals atomically. Daily counts retain Pacific dates across daylight saving changes. [Analytics Reports](analytics.md) use UTC dates and have a separate completeness measure. [Server notifications](events.md) retain a timestamp. The chosen time zone changes the displayed time. Event filters use Pacific dates so that an event's reporting day stays fixed. Relative ranges include activity since midnight today. Totals exclude notifications to avoid counting the same transaction twice.

## Costs

On [Workers Free](https://developers.cloudflare.com/workers/platform/limits/), the account limit is 100,000 requests per day. Each request and scheduled run has a 10 ms CPU budget. Network waits do not count as CPU time. Allow up to 2,880 feed requests for one continuously visible tab per day. The sales schedule runs every minute, or 1,440 times daily, and the optional analytics schedule 144 times. A sales run without due work reads roughly 1,100 rows. After the first import only one run in ten looks for work, and the others read a single row. A normal day then reads about 0.2 million rows. Check existing cron usage before adding schedules.

[D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) allows five million rows read and 100,000 rows written per day across the account. A continuously open feed returning 500 events reads at least 1.44 million event rows per day. Index maintenance also counts towards writes. Monitor usage in Cloudflare, especially with several tabs or many removed apps. The [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) include a per-database size cap. D1 retains past data until deleted. No paid fallback is configured.

The importer handles one sales day or one analytics instance at a time. This limits bursts but does not guarantee completion under the free CPU ceiling. Measure actual report sizes and inspect CPU errors on the deployed instance. A failed import leaves gaps or previous figures in place. The notifications endpoint may miss events after Apple exhausts its retries.
