# App Store Analytics

A self-hosted dashboard for a portfolio of iOS apps. See which apps drove a change in downloads or estimated proceeds. Open an app to check its territories and recent purchases. No analytics SDK is required.

![Portfolio overview with synthetic data, showing downloads by day and a ranked list of apps](docs/overview.png)

[Private installation](docs/install.md) · [Data sources and limits](docs/architecture.md) · [Security](SECURITY.md)

## Try the demo

Run locally with Node.js 22.19 or later.

```sh
git clone https://github.com/tmrk/app-store-analytics.git
cd app-store-analytics
npm ci
npm run dev
```

Open the local address printed by Vite. The sample portfolio runs entirely in the browser. Touch or drag across the chart to read one day for every app.

<img src="docs/phone.png" width="300" alt="The same synthetic portfolio on a phone in dark mode with one day selected" />

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tmrk/app-store-analytics)

The button publishes a **public synthetic demo**. Keep production credentials and private bindings out of this project’s public build settings. To connect your own apps, follow the [private installation guide](docs/install.md) using a separate Worker.

## Reading the numbers

| Source                                    | What it tells you                                                                                                       | Timing                                         |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [Sales and Trends](docs/sales.md)         | First downloads, purchases and estimated proceeds in the reported currency. Also covers refunds and subscription units. | Daily, Pacific time                            |
| [Server Notifications V2](docs/events.md) | Purchases and subscription changes, including when a customer turns off renewal                                         | Timestamped events, subject to delivery delays |
| [Analytics Reports](docs/analytics.md)    | Estimated first-time downloads per impression for matched report dates                                                  | UTC, normally several days behind              |

A notification never increases a daily total. Missing report dates stay blank. Proceeds are estimates until Apple settles them. Changing currency selects a different set of reported proceeds without applying exchange rates.

## Run privately

Each deployment belongs to one Cloudflare account. The dashboard checks one authorised email through Cloudflare Access. A scheduled Worker holds the dedicated Sales and Reports key. The optional notification endpoint has no reporting key. D1 stores the results. After deployment, your computer can be switched off.

[Install an instance](docs/install.md) or [review the design and free tier limits](docs/architecture.md). The project is under active development. See the [verification record](ROADMAP.md) before relying on live figures.

## Contributing

Read [AGENTS.md](AGENTS.md). Use synthetic data for every test and screenshot. Run `npm run release -- --dry-run` and `npm run browser`. The latter requires Chromium. Submit changes without deployment settings.

[MIT licence](LICENSE). The build includes third-party notices at `/notices.txt`.
