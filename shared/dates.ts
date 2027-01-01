const pacific = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' })
export const today = (now = new Date()) => pacific.format(now)
export const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
export const span = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000 + 1
export const isDay = (day: string) =>
  /^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && shift(day, 0) === day
