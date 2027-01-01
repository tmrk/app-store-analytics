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
import type { Activity, Daily, Report } from '../shared/model'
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
  spanLabel,
  summary,
  type Metric,
} from './metrics'
import { comparable, loadReport, feed } from './api'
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
/** An empty start date means everything since the first sale. */
const preset = (days: number, all = false) => ({
  from: all ? '' : shift(today(), -days),
  to: shift(today(), -1),
  days,
  all,
})
const presets = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
  [365, 'Last 12 months'],
  [0, 'All time'],
] as const
const saved = Number(localStorage.getItem('period') ?? 30)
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
  // A change from almost nothing says little, so leave it out.
  if (value === null || value > 999) return null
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
type Line = Daily & { value: number | null }
function Sales({
  lines,
  data,
  currency,
  single,
}: {
  lines: Line[]
  data: Report
  currency: string
  single: boolean
}) {
  const [full, expand] = useState(false)
  const shown = lines.slice(0, full ? 200 : 8)
  return (
    <section class="sales">
      <header>
        <h2>Sales</h2>
        <span class="zone">{number(lines.reduce((n, r) => n + r.purchases, 0))}</span>
      </header>
      {!lines.length && <p>No sales in this period.</p>}
      {shown.map((r) => {
        const i = data.apps.findIndex((a) => a.id === r.app)
        const name = data.apps[i]?.name ?? 'Unknown'
        const count = r.purchases || r.refunds
        return (
          <div class="event">
            {!single && <Badge index={Math.max(i, 0)} name={name} demo={data.demo} />}
            <div>
              <strong>
                {r.purchases ? '' : 'Refund · '}
                {r.product || name}
                {count > 1 && <span class="code"> × {count}</span>}
              </strong>
              <small>
                {[
                  !single && r.product && name,
                  country(r.country),
                  shortDate(r.day).replace(' ', '\u00a0'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            <div>
              <strong>{r.value === null ? 'No rate' : money(r.value, currency, true)}</strong>
              <small>{money(r.paid, r.charged, true)} paid</small>
            </div>
          </div>
        )
      })}
      {lines.length > 8 && (
        <button class="link" onClick={() => expand(!full)}>
          {full ? 'Show fewer' : lines.length > 200 ? 'Latest 200' : 'All ' + lines.length}
        </button>
      )}
    </section>
  )
}
type Period = ReturnType<typeof preset>
function PeriodPicker({ period, apply }: { period: Period; apply: (v: Period) => void }) {
  const [from, start] = useState(period.from || shift(period.to, -29)),
    [to, end] = useState(period.to)
  const count = span(from, to)
  return (
    <>
      {presets.map(([days, name]) => (
        <button class="option" onClick={() => apply(preset(days, !days))}>
          {name}
          {(days ? days === period.days : period.all) && <Check class="end" size={18} />}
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
        disabled={!(count >= 1 && count <= 1100 && to <= today() && from >= '2000-01-01')}
        onClick={() => apply({ from, to, days: 0, all: false })}
      >
        Apply dates
      </button>
    </>
  )
}
function Dashboard() {
  const [period, range] = useState(preset(saved, !saved))
  const [app, choose] = useState('')
  const [metric, select] = useState<Metric>('proceeds')
  const [modal, open] = useState('')
  const [activity, page] = useState(false)
  const [filter, kind] = useState('')
  const [everywhere, expand] = useState(false)
  const [index, focus] = useState<number | null>(null)
  const [theme, paint] = preference('theme', 'system')
  const [zone, setZone] = preference('zone', browserZone)
  const [preferred, setCurrency] = preference('currency', '')
  const [comparison, setCompare] = preference('comparison', 'on')
  const [reload, refresh] = useState(0)
  const [data, setData] = useState<Report | null>(null)
  const [failed, fail] = useState(false)
  const close = () => open('')
  const { to, days, all } = period
  const rolling = all || !!days
  const eventEnd = rolling ? today() : to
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
    const load = () => loadReport(period.from, to, eventEnd)
    load()
      .then((report) => {
        if (active) setData(report)
      })
      .catch(reject)
    let ticks = 0
    const update = async () => {
      if (document.hidden) return
      if (rolling && today() !== eventEnd) {
        range(preset(days, all))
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
        const events = await feed(period.from, eventEnd)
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
  }, [period.from, to, reload, eventEnd, days])
  const from = period.from || data?.sales.since || shift(to, -29)
  const currencies = data?.currencies ?? [preferred || 'USD']
  const currency = currencies.includes(preferred) ? preferred : currencies[0]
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
  const pairable = !all && comparable(from, to)
  const compare = pairable && comparison === 'on'
  const selectedApp = data?.apps.find((a) => a.id === app)
  const dateLabel = all
    ? 'All time'
    : days
      ? days === 365
        ? '12 months'
        : days + ' days'
      : dateRange(from, to)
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
  const sold = results?.metric('purchases')
  const sales = point === null ? sold?.value : sold?.current[point].value
  const lines =
    results && current && point !== null
      ? results.lines.filter(
          (r) => r.day >= current.current[point].day && r.day <= current.current[point].end,
        )
      : (results?.lines ?? [])
  const status =
    results &&
    (byDay
      ? results.pairs + ' / ' + results.expected + ' app-days · UTC'
      : results.coverage === results.count
        ? 'Pacific time'
        : results.coverage + ' / ' + results.count + ' days · PT')
  const engaged = !!data?.analytics.rows.length
  const extras = metrics.slice(2).filter((m) => m !== 'conversion' || engaged)
  const heads: Metric[] = ['proceeds', 'downloads']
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
                          {!byDay && typeof sales === 'number' && (
                            <strong>
                              {number(sales)} {sales === 1 ? 'sale' : 'sales'}
                            </strong>
                          )}
                          <span>{status}</span>
                          <Info size={13} />
                        </button>
                      ) : (
                        <button class="readout" onClick={() => focus(null)}>
                          <strong>{spanLabel(current.current[point])}</strong>
                          <span>
                            {byDay
                              ? 'UTC'
                              : typeof sales === 'number'
                                ? number(sales) + (sales === 1 ? ' sale' : ' sales')
                                : 'No report'}
                          </span>
                        </button>
                      )}
                      {pairable && (
                        <button
                          class="versus"
                          aria-pressed={compare}
                          title="Compare previous period"
                          onClick={() => setCompare(compare ? 'off' : 'on')}
                        >
                          {!compare
                            ? 'Compare'
                            : point !== null
                              ? spanLabel(current.previous[point]) +
                                ' · ' +
                                format(current.previous[point].value, metric, currency)
                              : 'vs ' +
                                dateRange(current.previous[0].day, current.previous.at(-1)!.end)}
                        </button>
                      )}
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
                          const bought = reading(a.stats, 'purchases').value
                          return (
                            <button class={'track ink' + (a.i % 5)} onClick={() => selectApp(a.id)}>
                              <Badge index={a.i} name={a.name} demo={data.demo} />
                              <strong class="title">{a.name}</strong>
                              <strong class="value">{format(trend.value, metric, currency)}</strong>
                              <span class="support">
                                {metric === 'proceeds'
                                  ? number(bought ?? 0) +
                                    (bought === 1 ? ' sale' : ' sales') +
                                    ' · ' +
                                    number(reading(a.stats, 'downloads').value ?? 0) +
                                    ' downloads'
                                  : format(
                                      reading(a.stats, 'proceeds').value,
                                      'proceeds',
                                      currency,
                                    )}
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
                    {app && results.products.length > 0 && (
                      <section class="apps" aria-label="Products">
                        {results.products.map((item) => (
                          <div class="track plain">
                            <strong class="title">{item.name || 'App purchase'}</strong>
                            <strong class="value">{money(item.proceeds, currency)}</strong>
                            <span class="support">
                              {number(item.units)} {item.units === 1 ? 'sale' : 'sales'}
                              {item.refunds > 0 && ' · ' + number(item.refunds) + ' refunded'}
                            </span>
                            <Share value={item.proceeds} of={results.products[0].proceeds} />
                          </div>
                        ))}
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
                    <Sales
                      key={app + period.from + to}
                      lines={lines}
                      data={data}
                      currency={currency}
                      single={!!app}
                    />
                    {data.events.length > 0 && (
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
                    )}
                    <section class="more">
                      <header>
                        <h2>More metrics</h2>
                        <button aria-label="Data sources" onClick={() => open('Data sources')}>
                          <Info size={17} />
                        </button>
                      </header>
                      {extras.map((m) => {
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
                      {engaged && (
                        <small class="note">
                          Conversion · {results.pairs} / {results.expected} app-days (UTC)
                        </small>
                      )}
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
              {currencies.map((c) => (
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
              <small>
                {data?.rates
                  ? 'Converted at reference rates for ' + shortDate(data.rates.day) + '.'
                  : 'Exchange rates have not arrived yet.'}
              </small>
            </>
          ) : modal === 'Date range' ? (
            <PeriodPicker
              period={period}
              apply={(v) => {
                focus(null)
                range(v)
                if (v.days || v.all) localStorage.setItem('period', String(v.days))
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
                  {currencies.map((c) => (
                    <option>{c}</option>
                  ))}
                </select>
              </label>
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
                Downloads count first-time units. Sales are paid units, including subscriptions.
                Missing dates hide comparisons.
              </p>
              <p>Lines show each app relative to the leader.</p>
              <h3>Exchange rates</h3>
              <p>
                {data?.rates
                  ? 'Proceeds in ' +
                    currency +
                    ' use Frankfurter reference rates for ' +
                    shortDate(data.rates.day) +
                    ' on every date. Apple pays at its own rates.'
                  : 'Rates have not arrived yet. Only ' + currency + ' proceeds are included.'}
                {!!results?.missing.length &&
                  ' No rate for ' + results.missing.join(', ') + ', which the total leaves out.'}
              </p>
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
