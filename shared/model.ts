export interface App {
  id: string
  name: string
  sku: string
  bundle: string
  request?: string
}
export interface Daily {
  day: string
  app: string
  /** The title of an In-App Purchase, or empty for the app itself. */
  product: string
  country: string
  currency: string
  /** What customers paid, in their own currency. */
  paid: number
  charged: string
  downloads: number
  redownloads: number
  purchases: number
  refunds: number
  subscriptions: number
  renewals: number
  proceeds: number
}
export interface Engagement {
  day: string
  app: string
  impressions: number | null
  downloads: number | null
}
export interface Activity {
  app: string
  at: string
  kind: 'purchase' | 'renewal' | 'subscription' | 'cancellation' | 'refund' | 'expiry' | 'other'
  detail: string
  signedTime?: boolean
  amount?: number
  currency?: string
  country?: string
}
/** Units of each currency per US dollar. */
export interface Rates {
  day: string
  table: Record<string, number>
}
export interface Report {
  apps: Pick<App, 'id' | 'name'>[]
  sales: {
    rows: Daily[]
    dates: string[]
    status: string
    since?: string
    /** How many of the last 365 days have been requested from Apple. */
    requested?: number
  }
  analytics: { rows: Engagement[]; status: string }
  events: Activity[]
  currencies: string[]
  /** The default estimate of income tax, as a percentage. */
  tax: number
  rates: Rates | null
  demo?: boolean
}
