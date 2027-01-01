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
  country: string
  currency: string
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
export interface Report {
  apps: Pick<App, 'id' | 'name'>[]
  sales: { rows: Daily[]; dates: string[]; status: string }
  analytics: { rows: Engagement[]; status: string }
  events: Activity[]
  demo?: boolean
}
