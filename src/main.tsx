import { render, type ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  ChevronDown,
  ChevronRight,
  Settings2,
  RefreshCw,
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
} from 'lucide-preact'
import type { Activity, Report } from '../shared/model'
import { shift, span, today } from '../shared/dates'
import { Chart } from './chart'
import {
  change,
  dateRange,
  format,
  labels,
  money,
  number,
  shortDate,
  summary,
  type Metric,
} from './metrics'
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
  return (
    <span class={'delta ' + (value === 0 ? '' : value < 0 !== reverse ? 'loss' : 'gain')}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {number(Math.abs(value))}%
    </span>
  )
}
function Share({ value, of }: { value: number | null; of: number | null }) {
  const part = value && of && of > 0 ? Math.max(0, Math.min(1, value / of)) : 0
  return (
    <span class="share" aria-hidden="true">
      <i style={{ width: 100 * part + '%' }} />
    </span>
  )
}
function Feed({
  events,
  data,
  zone,
  full = false,
  single = false,
}: {
  events: Activity[]
  data: Report
  zone: string
  full?: boolean
  single?: boolean
}) {
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: full ? '2-digit' : undefined,
  })
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    year: full ? 'numeric' : undefined,
  })
  const dates = events.map((e) => date.format(new Date(e.at)))
  return (
    <div class={full ? 'feed full' : 'feed'}>
      {!events.length && <p>No events in this period.</p>}
      {events.map((e, index) => {
        const i = data.apps.findIndex((a) => a.id === e.app)
        const name = data.apps[i]?.name ?? 'Unknown'
        return (
          <>
            {full && dates[index] !== dates[index - 1] && <h3 class="day">{dates[index]}</h3>}
            <div class="event">
              {!single && <Badge index={Math.max(i, 0)} name={name} demo={data.demo} />}
              <div>
                <strong>{kinds[e.kind]}</strong>
                <small>
                  {[!single && name, (full || single) && e.detail, e.country]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <div>
                {e.currency && e.amount !== undefined ? (
                  <strong>
                    {money(e.amount, e.currency, true)} <span class="code">{e.currency}</span>
                  </strong>
                ) : e.kind === 'refund' ? (
                  <small>Amount unavailable</small>
                ) : null}
                <small>
                  {e.signedTime ? 'Signed ' : ''}
                  <time dateTime={e.at}>
                    {!full && dates[index] + ', '}
                    {clock.format(new Date(e.at))}
                  </time>
                </small>
              </div>
            </div>
          </>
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
          Last {days} days{days === period.days && <Check class="end" size={18} />}
        </button>
      ))}
      <p>Presets end yesterday (PT). Activity includes today.</p>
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
      <small>Up to 183 days.</small>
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
  const [everywhere, expand] = useState(false)
  const [index, focus] = useState<number | null>(null)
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
    const hide = () => {
      if (document.hidden) {
        close()
        document.body.classList.add('away')
      } else {
        document.body.classList.remove('away')
        if (active) {
          setData(null)
          refresh((n) => n + 1)
        }
      }
    }
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    window.addEventListener('pageshow', reset)
    const timer = setInterval(update, 30000)
    document.addEventListener('visibilitychange', hide)
    return () => {
      active = false
      window.removeEventListener('pageshow', reset)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hide)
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
    focus(null)
    page(full)
    kind('')
    window.scrollTo(0, 0)
  }
  const selectApp = (id: string) => {
    focus(null)
    choose(id)
    close()
    window.scrollTo(0, 0)
  }
  const events =
    data?.events.filter(
      (x) => (!app || x.app === app) && (!activity || !filter || x.kind === filter),
    ) ?? []
  const current = results?.metric(metric)
  const point = index !== null && current && index < current.current.length ? index : null
  const compare = comparison === 'on'
  const selectedApp = data?.apps.find((a) => a.id === app)
  const dateLabel = days ? days + ' days' : dateRange(from, to)
  const zoneLabel = zone.split('/').at(-1)?.replaceAll('_', ' ')
  const oldest = data?.events.at(-1)
  const ranking = useMemo(
    () =>
      data?.apps
        .map((a, i) => ({ ...a, i, stats: summary(data, from, to, a.id, currency) }))
        .sort(
          (a, b) =>
            (b.stats.metric(metric).value ?? -Infinity) -
            (a.stats.metric(metric).value ?? -Infinity),
        ),
    [data, from, to, currency, metric],
  )
  const byDay = metric === 'conversion'
  const mean =
    current?.value !== null && current && results?.coverage
      ? current.value / results.coverage
      : null
  const status =
    results &&
    (byDay
      ? results.pairs + ' / ' + results.expected + ' app-days · UTC'
      : results.coverage === results.count
        ? 'Pacific time'
        : results.coverage + ' / ' + results.count + ' days · PT')
  const heads: Metric[] = ['downloads', 'proceeds']
  if (!heads.includes(metric)) heads.push(metric)
  const reading = (stats: ReturnType<typeof summary>, m: Metric) => {
    const stat = stats.metric(m)
    // Conversion uses UTC days, so sales figures keep their period totals.
    if (point === null || (byDay && m !== metric)) return stat
    const value = stat.current[point].value
    return { ...stat, value, delta: change(value, stat.previous[point].value) }
  }
  const leader = ranking && Math.max(0, ...ranking.map((a) => reading(a.stats, metric).value ?? 0))
  return (
    <>
      <div class="mast">
        <header class="wrap">
          <h1>
            <button onClick={() => open('Choose an app')}>
              {selectedApp && data && (
                <Badge
                  index={data.apps.indexOf(selectedApp)}
                  name={selectedApp.name}
                  demo={data.demo}
                />
              )}
              <span>{selectedApp?.name ?? 'All apps'}</span>
              <ChevronDown size={16} />
            </button>
          </h1>
          <div class="dock">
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
            <button
              class="range"
              aria-label={days ? 'Last ' + dateLabel : dateLabel}
              onClick={() => open('Date range')}
            >
              <span>{dateLabel}</span>
              <ChevronDown size={14} />
            </button>
          </div>
          <div class="tools">
            {data?.demo && <span class="demo">Demo</span>}
            {!activity && (
              <button class="currency" onClick={() => open('Proceeds currency')}>
                {currency}
              </button>
            )}
            <button aria-label="Preferences" onClick={() => open('Preferences')}>
              <Settings2 size={20} />
            </button>
          </div>
        </header>
      </div>
      <main
        class={
          'wrap' + (selectedApp && data ? ' hue ink' + (data.apps.indexOf(selectedApp) % 5) : '')
        }
      >
        {failed ? (
          <section role="alert">
            <h2>Reports unavailable</h2>
            <p>Check your connection or reload to sign in again.</p>
            <button class="control" onClick={() => location.reload()}>
              Reload
            </button>
          </section>
        ) : !data || !results || !current ? (
          <section
            class={activity ? 'waiting' : 'waiting performance'}
            role="status"
            aria-label="Loading reports"
          >
            <div class="metrics" />
            <div class="chart" />
          </section>
        ) : (
          <>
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
                <button class="scope" onClick={() => open('Data sources')}>
                  {zoneLabel} ·{' '}
                  {data.events.length === 500 && oldest
                    ? 'Latest 500 since ' +
                      new Date(oldest.at).toLocaleDateString('en-GB', {
                        timeZone: zone,
                        day: 'numeric',
                        month: 'short',
                      })
                    : data.demo
                      ? 'Demo events'
                      : 'Verified events'}
                </button>
                <Feed single={!!app} events={events} data={data} zone={zone} full />
              </section>
            ) : (
              <>
                <section class="performance">
                  <div class="metrics">
                    {heads.map((m) => {
                      const stat = reading(results, m)
                      const total = format(results.metric(m).value, m, currency)
                      return (
                        <button
                          aria-pressed={metric === m}
                          style={{ '--n': Math.max(7, total.length) }}
                          onClick={() => {
                            focus(null)
                            select(m)
                          }}
                        >
                          <span class="name">
                            {m === 'proceeds' ? 'Est. proceeds' : labels[m]}
                            {m === 'conversion' ? ' (est.)' : ''}
                          </span>
                          {compare && <Delta value={stat.delta} reverse={m === 'refunds'} />}
                          <strong class="figure">{format(stat.value, m, currency)}</strong>
                        </button>
                      )
                    })}
                  </div>
                  <div class="chart">
                    <div class="caption">
                      {point === null ? (
                        <button class="readout" onClick={() => open('Data sources')}>
                          {!byDay && mean !== null && (
                            <strong>
                              {metric === 'proceeds'
                                ? money(mean, currency, true)
                                : mean.toLocaleString('en-GB', {
                                    maximumFractionDigits: mean < 1 ? 3 : mean < 100 ? 1 : 0,
                                  })}{' '}
                              a day
                            </strong>
                          )}
                          <span>{status}</span>
                          <Info size={13} />
                        </button>
                      ) : (
                        <button class="readout" onClick={() => focus(null)}>
                          <strong>{shortDate(current.current[point].day)}</strong>
                          <span>{byDay ? 'UTC' : 'PT'}</span>
                        </button>
                      )}
                      <button
                        class="versus"
                        aria-pressed={compare}
                        title="Compare previous period"
                        onClick={() => setCompare(compare ? 'off' : 'on')}
                      >
                        {!compare
                          ? 'Compare'
                          : point !== null
                            ? shortDate(current.previous[point].day) +
                              ' · ' +
                              format(current.previous[point].value, metric, currency)
                            : 'vs ' +
                              dateRange(current.previous[0].day, current.previous.at(-1)!.day)}
                      </button>
                    </div>
                    <Chart
                      {...current}
                      compare={compare}
                      metric={metric}
                      currency={currency}
                      index={point}
                      focus={focus}
                    />
                  </div>
                </section>
                <div class="columns">
                  <div>
                    {!app && (
                      <section class="apps" aria-label="Apps">
                        {ranking?.map((a) => {
                          const trend = reading(a.stats, metric)
                          const secondary = metric === 'proceeds' ? 'downloads' : 'proceeds'
                          return (
                            <button class={'track ink' + (a.i % 5)} onClick={() => selectApp(a.id)}>
                              <Badge index={a.i} name={a.name} demo={data.demo} />
                              <strong class="title">{a.name}</strong>
                              <strong class="value">{format(trend.value, metric, currency)}</strong>
                              <span class="support">
                                {format(reading(a.stats, secondary).value, secondary, currency)}
                                {secondary === 'downloads' ? ' downloads' : ''}
                              </span>
                              {compare && (
                                <Delta value={trend.delta} reverse={metric === 'refunds'} />
                              )}
                              <Share value={trend.value} of={leader ?? 0} />
                            </button>
                          )
                        })}
                      </section>
                    )}
                    <section class="territories">
                      <header>
                        <h2>Downloads by territory</h2>
                      </header>
                      {!results.countries.length && <p>No downloads reported.</p>}
                      {results.countries.slice(0, everywhere ? undefined : 8).map(([code, n]) => (
                        <div class="territory">
                          <span>{country(code)}</span>
                          <strong>{number(n)}</strong>
                          <Share value={n} of={results.countries[0][1]} />
                        </div>
                      ))}
                      {results.countries.length > 8 && (
                        <button class="link" onClick={() => expand(!everywhere)}>
                          {everywhere ? 'Show fewer' : 'All ' + results.countries.length}
                        </button>
                      )}
                    </section>
                  </div>
                  <div>
                    <section class="recent">
                      <header>
                        <h2>Recent activity</h2>
                        <button class="zone" onClick={() => open('Preferences')}>
                          {zoneLabel}
                        </button>
                        <button class="link" onClick={() => navigate(true)}>
                          View all
                        </button>
                      </header>
                      <Feed single={!!app} events={events.slice(0, 5)} data={data} zone={zone} />
                    </section>
                    <section class="more">
                      <header>
                        <h2>More metrics</h2>
                        <button aria-label="Data sources" onClick={() => open('Data sources')}>
                          <Info size={17} />
                        </button>
                      </header>
                      {metrics.slice(2).map((m) => {
                        const stat = results.metric(m)
                        return (
                          <button
                            class="extra"
                            aria-pressed={metric === m}
                            onClick={() => {
                              focus(null)
                              select(m)
                              window.scrollTo(0, 0)
                            }}
                          >
                            {labels[m]}
                            {m === 'conversion' ? ' (est.)' : ''}
                            {compare && <Delta value={stat.delta} reverse={m === 'refunds'} />}
                            <strong>{format(stat.value, m, currency)}</strong>
                          </button>
                        )
                      })}
                      <small class="note">
                        Conversion · {results.pairs} / {results.expected} app-days (UTC)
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
          {modal === 'Proceeds currency' ? (
            <>
              {(currencies.length ? currencies : [preferred]).map((c) => (
                <button
                  class="option"
                  onClick={() => {
                    setCurrency(c)
                    close()
                  }}
                >
                  {c}
                  {currency === c && <Check class="end" size={18} />}
                </button>
              ))}
              <small>Reported currency only. No conversion.</small>
            </>
          ) : modal === 'Date range' ? (
            <PeriodPicker
              period={period}
              apply={(v) => {
                focus(null)
                range(v)
                close()
              }}
            />
          ) : modal === 'Choose an app' ? (
            <>
              <button class="option" onClick={() => selectApp('')}>
                <LayoutGrid size={21} />
                All apps{!app && <Check class="end" size={18} />}
              </button>
              {data?.apps.map((a, i) => (
                <button class="option" onClick={() => selectApp(a.id)}>
                  <Badge index={i} name={a.name} demo={data.demo} />
                  {a.name}
                  {a.id === app && <Check class="end" size={18} />}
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
              <p>{currency} reports only. No conversion.</p>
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
              <button
                class="option"
                onClick={() => {
                  refresh(reload + 1)
                  close()
                }}
              >
                <RefreshCw size={17} />
                Refresh reports
              </button>
              <button class="option" onClick={() => open('Data sources')}>
                <Pulse size={17} />
                Data sources
                <ChevronRight class="end" size={16} />
              </button>
              {!data?.demo && <a href="/cdn-cgi/access/logout">Sign out</a>}
            </>
          ) : (
            <>
              <h3>Sales and Trends</h3>
              <p>{data?.sales.status}</p>
              <p>
                Downloads count first-time units. Purchases include paid subscriptions. Estimated
                proceeds use {currency} reports only. Missing dates hide comparisons.
              </p>
              <p>Lines show each app relative to the leader.</p>
              <h3>Conversion estimate</h3>
              <p>{data?.analytics.status}</p>
              <p>
                First-time downloads divided by icon impressions across matching UTC app-days. This
                differs from Apple’s unique-device measure.
              </p>
              <h3>Notifications</h3>
              <p>
                Customer prices, before commission. Signed times are from Apple’s signature. The
                latest 500 portfolio events refresh every 30 seconds. Delivery may lag.
              </p>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
render(<Dashboard />, document.getElementById('root')!)
