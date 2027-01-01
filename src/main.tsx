import { render, type ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Settings2,
  RefreshCw,
  Download,
  ShoppingBag,
  Wallet,
  Repeat2,
  Mountain,
  Sun,
  BookOpen,
  Waves,
  Orbit,
  Check,
  X,
  LayoutGrid,
  Activity as Pulse,
  Info,
  Globe,
  Clock3,
} from 'lucide-preact'
import type { Activity, Report } from '../shared/model'
import { shift, span, today } from '../shared/dates'
import { Chart, Spark } from './chart'
import { summary, labels, type Metric, shortDate, money, format, number } from './metrics'
import { loadReport, feed } from './api'
import './style.css'

const kinds = {
  purchase: 'Purchase',
  renewal: 'Renewal',
  subscription: 'New subscription',
  refund: 'Refund',
  cancellation: 'Auto-renewal off',
  expiry: 'Expired',
  other: 'Update',
}
const metrics = Object.keys(labels) as Metric[]
const regions = new Intl.DisplayNames('en-GB', { type: 'region' })
const country = (code: string) => (/^[A-Z]{2}$/.test(code) ? regions.of(code) : code)
const preset = (n: number) => ({ from: shift(today(), -n), to: shift(today(), -1), days: n })
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
function preference(key: string, fallback: string) {
  const [v, set] = useState(localStorage.getItem(key) || fallback)
  return [
    v,
    (value: string) => {
      localStorage.setItem(key, value)
      set(value)
    },
  ] as const
}
function Dialog({
  close,
  title,
  children,
}: {
  close: () => void
  title: string
  children: ComponentChildren
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
function Badge({ index, name, demo }: { index: number; name: string; demo?: boolean }) {
  const Icon = [Mountain, Sun, BookOpen, Waves, Orbit][index % 5]
  return (
    <span aria-hidden="true" class={'badge b' + (index % 5)}>
      {demo ? <Icon size={21} /> : name.slice(0, 1)}
    </span>
  )
}
function Delta({ value, reverse = false }: { value: number | null; reverse?: boolean }) {
  if (value === null) return null
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span class={'delta ' + (value === 0 ? 'neutral' : value < 0 !== reverse ? 'loss' : 'gain')}>
      {value !== 0 && <Icon aria-hidden="true" size={14} strokeWidth={2.5} />}
      <span class="sr">{value < 0 ? 'Down ' : value > 0 ? 'Up ' : ''}</span>
      {number(Math.abs(value))}%
    </span>
  )
}
function Feed({
  events,
  data,
  zone,
  full = false,
}: {
  events: Activity[]
  data: Report
  zone: string
  full?: boolean
}) {
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: full ? '2-digit' : undefined,
    year: full ? 'numeric' : undefined,
  })
  return (
    <div>
      {events.length === 0 && <p>No notifications in this period.</p>}
      {events.map((e) => {
        const i = data.apps.findIndex((a) => a.id === e.app)
        const name = data.apps[i]?.name ?? 'Unknown'
        return (
          <div class="event">
            <Badge index={Math.max(i, 0)} name={name} demo={data.demo} />
            <div>
              <strong>{kinds[e.kind]}</strong>
              <small>
                {name}
                {full && ' · ' + e.detail}
                {e.country && ' · ' + e.country}
              </small>
            </div>
            <div>
              {e.currency && e.amount !== undefined && (
                <strong>
                  {money(e.amount, e.currency, true)} {e.currency}
                </strong>
              )}
              <small>
                {e.signedTime ? 'Signed ' : ''}
                <time dateTime={e.at}>{clock.format(new Date(e.at))}</time>
              </small>
            </div>
          </div>
        )
      })}
    </div>
  )
}
type Period = ReturnType<typeof preset>
function PeriodPicker({ period, apply }: { period: Period; apply: (v: Period) => void }) {
  const [from, start] = useState(period.from),
    [to, end] = useState(period.to)
  const count = span(from, to)
  return (
    <>
      {[7, 14, 30, 90, 180].map((days) => (
        <button class="option" onClick={() => apply(preset(days))}>
          Last {days} days{days === period.days && <Check size={18} />}
        </button>
      ))}
      <p>
        Sales days end at midnight Pacific Time. Presets end yesterday and include today’s
        notifications.
      </p>
      <div class="dates">
        <label>
          From
          <input
            type="date"
            min="2000-01-01"
            value={from}
            max={to}
            onInput={(e) => start(e.currentTarget.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            min={from}
            max={today()}
            onInput={(e) => end(e.currentTarget.value)}
          />
        </label>
      </div>
      <button
        class="primary"
        disabled={!(count >= 1 && count <= 183 && to <= today() && from >= '2000-01-01')}
        onClick={() => apply({ from, to, days: 0 })}
      >
        Apply dates
      </button>
      <small>Select up to 183 days.</small>
    </>
  )
}
function Dashboard() {
  const [period, range] = useState(preset(30))
  const [app, choose] = useState('')
  const [metric, select] = useState<Metric>('downloads')
  const [modal, open] = useState('')
  const [activity, page] = useState(false)
  const [filter, kind] = useState('')
  const [sort, order] = useState<Metric>('downloads')
  const [theme, paint] = preference('theme', 'system')
  const [zone, setZone] = preference('zone', browserZone)
  const [preferred, setCurrency] = preference('currency', 'USD')
  const [comparison, setCompare] = preference('comparison', 'on')
  const [reload, refresh] = useState(0)
  const [data, setData] = useState<Report | null>(null)
  const [failed, fail] = useState(false)
  const close = () => open('')
  const { from, to, days } = period
  const eventEnd = days ? today() : to
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    let active = true
    fail(false)
    setData(null)
    const reject = () => {
      if (active) {
        fail(true)
        setData(null)
      }
    }
    const load = () => loadReport(from, to, eventEnd)
    load()
      .then((report) => {
        if (active) setData(report)
      })
      .catch(reject)
    let ticks = 0
    const update = async () => {
      if (document.hidden) return
      if (days && today() !== eventEnd) {
        range(preset(days))
        return
      }
      if (++ticks % 20 === 0) {
        load()
          .then((report) => {
            if (active) setData(report)
          })
          .catch(reject)
        return
      }
      try {
        const events = await feed(from, eventEnd)
        if (active) setData((old) => old && { ...old, events })
      } catch {
        reject()
      }
    }
    const timer = setInterval(update, 30000)
    document.addEventListener('visibilitychange', update)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [from, to, reload, eventEnd, days])
  const currencies = useMemo(
    () => [...new Set(data?.sales.rows.filter((r) => r.proceeds).map((r) => r.currency))].sort(),
    [data],
  )
  const currency = currencies.includes(preferred) ? preferred : (currencies[0] ?? preferred)
  const results = useMemo(
    () => data && summary(data, from, to, app, currency),
    [data, from, to, app, currency],
  )
  const navigate = (full: boolean) => {
    page(full)
    kind('')
    window.scrollTo(0, 0)
  }
  const selectApp = (id: string) => {
    choose(id)
    close()
    window.scrollTo(0, 0)
  }
  const events =
    data?.events.filter(
      (x) => (!app || x.app === app) && (!activity || !filter || x.kind === filter),
    ) ?? []
  const current = results?.metric(metric)
  const compare = comparison === 'on'
  const selectedApp = data?.apps.find((a) => a.id === app)
  const dateLabel = days ? 'Last ' + days + ' days' : shortDate(from) + ' to ' + shortDate(to)
  const ranking = data?.apps
    .map((a, i) => ({ ...a, i, stats: summary(data, from, to, a.id, currency) }))
    .sort(
      (a, b) =>
        (b.stats.metric(sort).value ?? -Infinity) - (a.stats.metric(sort).value ?? -Infinity),
    )
  const byDay = metric === 'conversion'
  const status =
    results &&
    (byDay
      ? results.pairs + ' of ' + results.expected + ' app-days · UTC'
      : results.coverage + ' of ' + results.count + ' days · Pacific Time')
  return (
    <>
      <div class="mast">
        <header class="wrap">
          <button
            class="brand"
            onClick={() => {
              choose('')
              navigate(false)
            }}
          >
            <img src="/mark.svg" width="32" height="32" alt="" />
            App Store Analytics
          </button>
          <nav>
            {['Overview', 'Activity'].map((name, i) => (
              <button
                aria-current={activity === !!i ? 'page' : undefined}
                onClick={() => navigate(!!i)}
              >
                {name}
              </button>
            ))}
          </nav>
          <div class="tools">
            {data?.demo && <span class="demo">Demo</span>}
            <button aria-label="Refresh reports" onClick={() => refresh(reload + 1)}>
              <RefreshCw size={17} />
            </button>
            <button aria-label="Preferences" onClick={() => open('Preferences')}>
              <Settings2 size={20} />
            </button>
          </div>
        </header>
      </div>
      <main class="wrap">
        {failed ? (
          <section role="alert">
            <h2>Reports unavailable</h2>
            <p>Check your connection or reload to sign in again.</p>
            <button class="control" onClick={() => location.reload()}>
              Reload
            </button>
          </section>
        ) : !data || !results || !current ? (
          <p role="status">Loading reports…</p>
        ) : (
          <>
            <div class="toolbar">
              <h1>
                <button onClick={() => open('Choose an app')}>
                  {selectedApp && (
                    <Badge
                      index={data.apps.indexOf(selectedApp)}
                      name={selectedApp.name}
                      demo={data.demo}
                    />
                  )}
                  <span>{selectedApp?.name ?? 'Portfolio'}</span>
                  <ChevronDown size={21} />
                </button>
              </h1>
              <div class="controls">
                {!activity && (
                  <button class="control currency" onClick={() => open('Preferences')}>
                    {currency}
                    <ChevronDown size={14} />
                  </button>
                )}
                <button class="control" onClick={() => open('Date range')}>
                  <CalendarDays size={16} />
                  {dateLabel}
                  <ChevronDown size={14} />
                </button>
              </div>
            </div>
            {activity ? (
              <section>
                <header>
                  <h2>Activity</h2>
                  <select
                    aria-label="Filter activity"
                    value={filter}
                    onChange={(e) => kind(e.currentTarget.value)}
                  >
                    <option value="">All events</option>
                    {Object.entries(kinds).map(([v, name]) => (
                      <option value={v}>{name}</option>
                    ))}
                  </select>
                </header>
                <p>
                  {data.demo ? 'Synthetic events' : 'Verified notifications'} · {zone}. Prices are
                  customer charges. Signed times refer to Apple’s signature.
                </p>
                {data.events.length === 500 && (
                  <p>Filters apply to the latest 500 portfolio events.</p>
                )}
                <Feed events={events} data={data} zone={zone} full />
              </section>
            ) : (
              <>
                <section class="performance">
                  <div class="metrics">
                    {metrics.slice(0, 4).map((m, i) => {
                      const stat = results.metric(m),
                        Icon = [Download, Wallet, ShoppingBag, Repeat2][i]
                      return (
                        <button aria-pressed={metric === m} onClick={() => select(m)}>
                          <span class="name">
                            <Icon size={16} />
                            {labels[m]}
                            {m === 'proceeds' && ' · ' + currency + ' est.'}
                          </span>
                          <div class="figure">
                            {format(stat.value, m, currency)}
                            {compare && <Delta value={stat.delta} />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                  <div class="chart">
                    <header>
                      <select
                        aria-label="Chart metric"
                        value={metric}
                        onChange={(e) => select(e.currentTarget.value as Metric)}
                      >
                        {metrics.map((m) => (
                          <option value={m}>{labels[m]}</option>
                        ))}
                      </select>
                      <div class="legend">
                        <span>
                          {shortDate(from)} – {shortDate(to)}
                        </span>
                        <button
                          aria-pressed={compare}
                          onClick={() => setCompare(compare ? 'off' : 'on')}
                        >
                          Previous period
                        </button>
                      </div>
                    </header>
                    <Chart {...current} compare={compare} metric={metric} currency={currency} />
                    <footer>
                      <button onClick={() => open('Data sources')}>
                        <Info size={14} />
                        {status}
                      </button>
                      <span>
                        {byDay
                          ? 'Estimated ratio'
                          : metric === 'proceeds'
                            ? 'Estimated · ' + currency + ' only'
                            : 'Daily reports'}
                      </span>
                    </footer>
                  </div>
                </section>
                <div class="columns">
                  <div>
                    {!app && (
                      <section class="apps">
                        <header>
                          <h2>Apps</h2>
                          <select
                            aria-label="Rank apps by"
                            value={sort}
                            onChange={(e) => order(e.currentTarget.value as Metric)}
                          >
                            <option value="downloads">By downloads</option>
                            <option value="proceeds">By proceeds</option>
                            <option value="purchases">By purchases</option>
                          </select>
                        </header>
                        <div class="row heading">
                          <span>App</span>
                          <span>Trend</span>
                          <span>{sort === 'proceeds' ? 'Downloads' : labels[sort]}</span>
                          <span>Proceeds · {currency}</span>
                          <span />
                        </div>
                        {ranking?.map((a) => {
                          const trend = a.stats.metric(sort)
                          const secondary = sort === 'proceeds' ? 'downloads' : sort
                          return (
                            <button class="row" onClick={() => selectApp(a.id)}>
                              <span>
                                <Badge index={a.i} name={a.name} demo={data.demo} />
                                <strong>{a.name}</strong>
                              </span>
                              <Spark points={trend.current} />
                              <span>
                                {format(a.stats.metric(secondary).value, secondary, currency)}
                              </span>
                              <span>
                                {format(a.stats.metric('proceeds').value, 'proceeds', currency)}
                              </span>
                              <ChevronRight size={16} />
                            </button>
                          )
                        })}
                      </section>
                    )}
                    <section>
                      <header>
                        <h2>Downloads by territory</h2>
                        <Globe size={18} />
                      </header>
                      {!results.countries.length && <p>No downloads reported.</p>}
                      {results.countries.map(([code, n]) => (
                        <div class="territory">
                          <span>{country(code)}</span>
                          <div>
                            <div style={{ width: (100 * n) / results.countries[0][1] + '%' }} />
                          </div>
                          <strong>{number(n)}</strong>
                        </div>
                      ))}
                    </section>
                  </div>
                  <div>
                    <section>
                      <header>
                        <h2>Recent activity</h2>
                        <button class="link" onClick={() => navigate(true)}>
                          View all <ArrowRight size={15} />
                        </button>
                      </header>
                      <Feed events={events.slice(0, 5)} data={data} zone={zone} />
                      <small class="note">
                        <Clock3 size={14} />
                        {data.demo ? 'Synthetic events' : 'Notifications'} · {zone}
                      </small>
                    </section>
                    <section>
                      <header>
                        <h2>More metrics</h2>
                        <button aria-label="Data sources" onClick={() => open('Data sources')}>
                          <Info size={17} />
                        </button>
                      </header>
                      {metrics.slice(4).map((m) => {
                        const stat = results.metric(m)
                        return (
                          <button
                            class="extra"
                            onClick={() => {
                              select(m)
                              window.scrollTo(0, 0)
                            }}
                          >
                            {labels[m]}
                            {m === 'conversion' ? ' (est.)' : ''}
                            <strong>{format(stat.value, m, currency)}</strong>
                            {compare && <Delta value={stat.delta} reverse={m === 'refunds'} />}
                            <ChevronRight size={15} />
                          </button>
                        )
                      })}
                      <small class="note">
                        Conversion covers {results.pairs} of {results.expected} UTC app-days.
                      </small>
                    </section>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>
      {modal && (
        <Dialog close={close} title={modal}>
          {modal === 'Date range' ? (
            <PeriodPicker
              period={period}
              apply={(v) => {
                range(v)
                close()
              }}
            />
          ) : modal === 'Choose an app' ? (
            <>
              <button class="option" onClick={() => selectApp('')}>
                <LayoutGrid size={21} />
                Portfolio{!app && <Check size={18} />}
              </button>
              {data?.apps.map((a, i) => (
                <button class="option" onClick={() => selectApp(a.id)}>
                  <Badge index={i} name={a.name} demo={data.demo} />
                  {a.name}
                  {a.id === app && <Check size={18} />}
                </button>
              ))}
            </>
          ) : modal === 'Preferences' ? (
            <>
              <label>
                Appearance
                <select value={theme} onChange={(e) => paint(e.currentTarget.value)}>
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <label>
                Proceeds currency
                <select value={currency} onChange={(e) => setCurrency(e.currentTarget.value)}>
                  {(currencies.length ? currencies : [preferred]).map((c) => (
                    <option>{c}</option>
                  ))}
                </select>
              </label>
              <p>
                Only proceeds reported in {currency} are included. Counts include every currency.
              </p>
              <label>
                Activity time zone
                <select value={zone} onChange={(e) => setZone(e.currentTarget.value)}>
                  {[
                    ...new Set([
                      browserZone,
                      'UTC',
                      'America/Los_Angeles',
                      ...Intl.supportedValuesOf('timeZone'),
                    ]),
                  ].map((z) => (
                    <option>{z}</option>
                  ))}
                </select>
              </label>
              <button class="option" onClick={() => open('Data sources')}>
                <Pulse size={17} />
                Data sources
                <ChevronRight size={16} />
              </button>
              {!data?.demo && <a href="/cdn-cgi/access/logout">Sign out</a>}
            </>
          ) : (
            <>
              <h3>Sales and Trends</h3>
              <p>{data?.sales.status}</p>
              <p>
                Downloads count first-time units. Purchases include paid subscriptions. Proceeds are
                estimates in {currency} only. No currency conversion is applied. Missing reports
                leave gaps and suppress comparisons.
              </p>
              <h3>Conversion estimate</h3>
              <p>{data?.analytics.status}</p>
              <p>
                First-time downloads divided by icon impressions across matching UTC app-days. This
                differs from Apple’s unique-device measure.
              </p>
              <h3>Notifications</h3>
              <p>
                Recent events can arrive late. We check every 30 seconds while this tab is visible.
                Events never increase daily totals.
              </p>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
render(<Dashboard />, document.getElementById('root')!)
