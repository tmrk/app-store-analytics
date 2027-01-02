import { render, type ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Settings2,
  Mountain,
  Sun,
  BookOpen,
  Waves,
  Orbit,
  Check,
  X,
  LayoutGrid,
} from 'lucide-preact'
import type { Activity, Report } from '../shared/model'
import { shift, span, today } from '../shared/dates'
import { Chart } from './chart'
import {
  afterTax,
  breakdown,
  change,
  dateRange,
  exchange,
  format,
  labels,
  money,
  number,
  percentage,
  shortDate,
  spanLabel,
  summary,
  type Line,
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
const country = (code: string) => (/^[A-Z]{2}$/.test(code) ? regions.of(code)! : code)
const plural = (n: number, one: string, many: string) => number(n) + ' ' + (n === 1 ? one : many)
const sentence = (text = '') => text.replace(/\.?$/, '.')
const views = { app: 'Apps', product: 'Products', country: 'Countries' }
type View = keyof typeof views
/** An empty start date means everything since the first sale. */
const preset = (days: number, all = false) => ({
  from: all ? '' : shift(today(), -days),
  to: shift(today(), -1),
  days,
  all,
})
const presets = [
  [7, 'Last 7 days', '7D'],
  [30, 'Last 30 days', '30D'],
  [90, 'Last 90 days', '90D'],
  [365, 'Last 12 months', '1Y'],
  [0, 'All time', 'All'],
] as const
const saved = Number(localStorage.getItem('period') ?? 0)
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
  // Open before the first paint so that Escape always reaches the dialog.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={close}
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
function Feed({
  events,
  data,
  zone,
  single,
}: {
  events: Activity[]
  data: Report
  zone: string
  single: boolean
}) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeStyle: 'medium' })
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'medium' })
  const dates = events.map((e) => date.format(new Date(e.at)))
  return (
    <div class="feed">
      {!events.length && <p>No events in this period.</p>}
      {events.map((e, index) => (
        <>
          {dates[index] !== dates[index - 1] && <h3 class="day">{dates[index]}</h3>}
          <div class="row">
            <span class="title">{kinds[e.kind]}</span>
            <span class="value">
              {e.currency && e.amount !== undefined
                ? money(e.amount, e.currency, true) + ' ' + e.currency
                : ''}
            </span>
            <small class="context">
              {[
                !single && (data.apps.find((a) => a.id === e.app)?.name ?? 'Unknown'),
                e.detail,
                e.country,
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <small class="kept">
              {e.signedTime ? 'Signed ' : ''}
              <time dateTime={e.at}>{clock.format(new Date(e.at))}</time>
            </small>
          </div>
        </>
      ))}
    </div>
  )
}
/** Steps from one amount to another, as on a receipt. */
function Receipt({ lines }: { lines: (readonly [string, string, boolean?] | false)[] }) {
  return (
    <dl>
      {lines.map(
        (line) =>
          line && (
            <div class={line[2] ? 'main' : ''}>
              <dt>{line[0]}</dt>
              <dd>{line[1]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}
function SaleReceipt({
  sale,
  data,
  currency,
  tax,
  name,
}: {
  sale: Line
  data: Report | null
  currency: string
  tax: number
  name: (id: string) => string
}) {
  const paid = exchange(sale.paid, sale.charged, currency, data?.rates ?? null)
  const net = sale.value === null ? null : afterTax(sale.value, tax, currency)
  const show = (value: number) => money(value, currency, true)
  return (
    <>
      <p>{[name(sale.app), country(sale.country), shortDate(sale.day, today())].join(' · ')}</p>
      <Receipt
        lines={[
          [
            sale.purchases ? 'Customer paid' : 'Customer refunded',
            money(Math.abs(sale.paid), sale.charged, true) + ' ' + sale.charged,
          ],
          paid !== null && sale.charged !== currency && ['In ' + currency, show(paid)],
          paid !== null && net !== null && ['Commission and sales tax', show(net.before - paid)],
          net !== null && ['Proceeds', show(net.before), true],
          net !== null && !!tax && ['Your tax, ' + number(tax, 2) + '%', show(-net.tax)],
          net !== null && !!tax && ['After tax', show(net.after), true],
        ]}
      />
    </>
  )
}
function TaxRate({ rate, save }: { rate: number; save: (rate: number) => void }) {
  const [text, type] = useState(String(rate))
  const valid = !!text.trim() && percentage(text) !== null
  return (
    <label>
      Tax rate, %
      <input
        inputMode="decimal"
        value={text}
        aria-invalid={!valid}
        onInput={(e) => {
          const next = e.currentTarget.value
          type(next)
          const value = percentage(next)
          if (next.trim() && value !== null) save(value)
        }}
      />
    </label>
  )
}
type Period = ReturnType<typeof preset>
const sum = (lines: Line[], key: 'purchases' | 'downloads') =>
  lines.reduce((total, r) => total + r[key], 0)
function PeriodPicker({ period, apply }: { period: Period; apply: (v: Period) => void }) {
  const [from, start] = useState(period.from || shift(period.to, -29)),
    [to, end] = useState(period.to)
  const count = span(from, to)
  return (
    <>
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
      <small>Reports use Pacific time.</small>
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
  const [view, divide] = useState<View>('app')
  const [full, expand] = useState('')
  const [sale, inspect] = useState<Line | null>(null)
  const [index, focus] = useState<number | null>(null)
  const [theme, paint] = preference('theme', 'system')
  const [zone, setZone] = preference('zone', browserZone)
  const [preferred, setCurrency] = preference('currency', '')
  const [comparison, setCompare] = preference('comparison', 'off')
  const [taxed, setTax] = preference('tax', '')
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
  const reset = () => {
    focus(null)
    expand('')
  }
  const navigate = (feed: boolean) => {
    reset()
    page(feed)
    kind('')
    window.scrollTo(0, 0)
  }
  const selectApp = (id: string) => {
    reset()
    choose(id)
    close()
    window.scrollTo(0, 0)
  }
  const selectPeriod = (v: Period) => {
    reset()
    range(v)
    if (v.days || v.all) localStorage.setItem('period', String(v.days))
    close()
  }
  const events =
    data?.events.filter(
      (x) => (!app || x.app === app) && (!activity || !filter || x.kind === filter),
    ) ?? []
  const current = results?.metric(metric)
  const point =
    index !== null && current && index < current.current.length ? current.current[index] : null
  const before = point && current ? current.previous[index!] : null
  const pairable = !all && comparable(from, to)
  const compare = pairable && comparison === 'on'
  const selectedApp = data?.apps.find((a) => a.id === app)
  const zoneLabel = zone.split('/').at(-1)?.replaceAll('_', ' ')
  const oldest = data?.events.at(-1)
  const tax = taxed === '' ? (data?.tax ?? 0) : Number(taxed)
  const net = (value: number) => afterTax(value, tax, currency)
  const kept = (value: number | null) =>
    tax && value ? money(net(value).after, currency) + ' after tax' : ''
  const byDay = metric === 'conversion'
  const lines = useMemo(
    () =>
      (results?.lines ?? []).filter((r) => !point || (r.day >= point.day && r.day <= point.end)),
    [results, point?.day, point?.end],
  )
  const sales = lines.filter((r) => r.purchases || r.refunds)
  // Conversion uses UTC days, so its breakdown covers the whole period.
  const rates = useMemo(
    () =>
      data && byDay
        ? data.apps.map((a) => ({
            id: a.id,
            value: summary(data, from, to, a.id, currency).metric('conversion').value,
          }))
        : [],
    [data, byDay, from, to, currency],
  )
  const options = (Object.keys(views) as View[]).filter(
    (v) =>
      !(v === 'app' && app) &&
      !(v !== 'app' && byDay) &&
      !(v === 'product' && /downloads/.test(metric)),
  )
  const by = options.includes(view) ? view : options[0]
  const appName = (id: string) => data?.apps.find((a) => a.id === id)?.name ?? 'Unknown'
  const groups = by ? breakdown(lines, by, metric) : []
  const parts =
    by === 'app'
      ? (data?.apps ?? [])
          .map((a, i) => {
            const group = groups.find((g) => g.row.app === a.id)
            return {
              index: i,
              id: a.id,
              title: a.name,
              context: plural(group?.purchases ?? 0, 'sale', 'sales'),
              value: byDay
                ? (rates.find((r) => r.id === a.id)?.value ?? null)
                : (group?.[metric] ?? 0),
            }
          })
          .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
      : groups.map((g) => ({
          index: -1,
          id: '',
          title: by === 'country' ? country(g.row.country) : g.row.product || 'App purchase',
          context: [
            by === 'product' && !app && appName(g.row.app),
            plural(g.purchases, 'sale', 'sales'),
            g.refunds && plural(g.refunds, 'refund', 'refunds'),
          ]
            .filter(Boolean)
            .join(' · '),
          value: g[metric as Exclude<Metric, 'conversion'>],
        }))
  const figure = point ? point.value : (current?.value ?? null)
  const reported = results && sum(lines, 'purchases')
  const unread = results && !byDay && results.coverage < results.count
  const caption =
    results &&
    (point
      ? point.value === null && !byDay
        ? ['No report']
        : byDay
          ? ['UTC']
          : [
              plural(reported!, 'sale', 'sales'),
              plural(sum(lines, 'downloads'), 'download', 'downloads'),
            ]
      : byDay
        ? [results.pairs + ' of ' + results.expected + ' app-days']
        : [
            plural(reported!, 'sale', 'sales'),
            plural(sum(lines, 'downloads'), 'download', 'downloads'),
            unread && results.coverage + ' of ' + results.count + ' days reported',
          ])
  // A new day is briefly outstanding each night, so allow for a few.
  const importing = (data?.sales.requested ?? 365) < 360
  const engaged = !!data?.analytics.rows.length
  const choices = metrics.filter((m) => m !== 'conversion' || engaged)
  const length = (key: string, all: number, short: number) => (full === key ? all : short)
  return (
    <>
      <header class="wrap mast">
        <h1>
          <button onClick={() => open('Choose an app')}>
            <span>{selectedApp?.name ?? 'All apps'}</span>
            <ChevronDown size={16} />
          </button>
        </h1>
        <div class="tools">
          {data?.demo && <span class="demo">Demo</span>}
          <button onClick={() => open('Currency')}>{currency}</button>
          <button aria-label="Preferences" onClick={() => open('Preferences')}>
            <Settings2 size={20} />
          </button>
        </div>
      </header>
      <main class="wrap">
        {failed ? (
          <section role="alert">
            <h2>Reports unavailable</h2>
            <p>Check your connection or reload to sign in again.</p>
            <button class="primary" onClick={() => location.reload()}>
              Reload
            </button>
          </section>
        ) : !data || !results || !current ? (
          <section class="waiting" role="status" aria-label="Loading reports">
            <div />
            <div />
          </section>
        ) : activity ? (
          <section class="activity">
            <button class="link" onClick={() => navigate(false)}>
              <ChevronLeft size={16} />
              Overview
            </button>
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
            <small>
              {zoneLabel}
              {data.events.length === 500 &&
                oldest &&
                ' · Latest 500 since ' +
                  new Date(oldest.at).toLocaleDateString('en-GB', {
                    timeZone: zone,
                    day: 'numeric',
                    month: 'short',
                  })}
            </small>
            <Feed single={!!app} events={events} data={data} zone={zone} />
          </section>
        ) : all && !results.coverage ? (
          <section class="empty">
            <h2>No reports yet</h2>
            <p>Figures appear here as they arrive from Apple.</p>
            {/check/i.test(data.sales.status) && <p>{data.sales.status}</p>}
          </section>
        ) : (
          <>
            <section class="performance">
              <div class="heading">
                <button class="metric" onClick={() => open('Show')}>
                  {labels[metric]}
                  <ChevronDown size={14} />
                </button>
                {compare && (
                  <Delta
                    value={before ? change(figure, before.value) : current.delta}
                    reverse={metric === 'refunds'}
                  />
                )}
                {point && (
                  <button class="link end" onClick={() => focus(null)}>
                    {spanLabel(point)}
                    <X size={14} />
                  </button>
                )}
              </div>
              <strong class="figure">{format(figure, metric, currency)}</strong>
              {metric === 'proceeds' && !!tax && (
                <button class="net" onClick={() => open('After tax')}>
                  {figure === null ? 'N/A' : money(net(figure).after, currency)}
                  <span>after tax</span>
                </button>
              )}
              {importing && (
                <p class="note" role="status">
                  Still importing, {data.sales.requested} of 365 days so far. Older sales and apps
                  will be added.
                </p>
              )}
              <div class="caption">
                <span>{caption?.filter(Boolean).join(' · ')}</span>
                {compare && (
                  <span>
                    {before
                      ? spanLabel(before)
                      : dateRange(current.previous[0].day, current.previous.at(-1)!.end)}
                    {': ' + format(before ? before.value : current.prior, metric, currency)}
                  </span>
                )}
              </div>
              <Chart
                {...current}
                compare={compare}
                metric={metric}
                currency={currency}
                index={point ? index : null}
                focus={focus}
              />
              <div class="periods" role="group" aria-label="Period">
                {presets.map(([length, name, short]) => (
                  <button
                    title={name}
                    aria-pressed={length ? length === days : all}
                    onClick={() => selectPeriod(preset(length, !length))}
                  >
                    {short}
                  </button>
                ))}
                <button
                  aria-label="Choose dates"
                  aria-pressed={!rolling}
                  onClick={() => open('Dates')}
                >
                  <CalendarDays size={17} />
                </button>
              </div>
            </section>
            {by && (
              <section class="parts">
                <div class="tabs" role="group" aria-label="Break down by">
                  {options.map((v) => (
                    <button
                      aria-pressed={v === by}
                      onClick={() => {
                        expand('')
                        divide(v)
                      }}
                    >
                      {views[v]}
                    </button>
                  ))}
                </div>
                {!parts.length && <p>Nothing in this period.</p>}
                {parts.slice(0, length('parts', 300, by === 'app' ? 20 : 5)).map((part) => {
                  const inside = (
                    <>
                      {part.index >= 0 && (
                        <Badge index={part.index} name={part.title} demo={data.demo} />
                      )}
                      <span class="title">{part.title}</span>
                      <strong class="value">{format(part.value, metric, currency)}</strong>
                      {metric === 'proceeds' && (
                        <>
                          <small class="context">{part.context}</small>
                          <small class="kept">{kept(part.value)}</small>
                        </>
                      )}
                    </>
                  )
                  return part.id ? (
                    <button class="row badged" onClick={() => selectApp(part.id)}>
                      {inside}
                    </button>
                  ) : (
                    <div class="row">{inside}</div>
                  )
                })}
                {by !== 'app' && parts.length > 5 && (
                  <button class="link" onClick={() => expand(full === 'parts' ? '' : 'parts')}>
                    {full === 'parts' ? 'Show fewer' : 'All ' + parts.length}
                  </button>
                )}
              </section>
            )}
            {!byDay && (
              <section class="sales">
                <h2>Sales</h2>
                {!sales.length && <p>No sales in this period.</p>}
                {sales.slice(0, length('sales', 200, 5)).map((r) => {
                  const name = r.product || appName(r.app)
                  const count = r.purchases || r.refunds
                  return (
                    <button
                      class="row"
                      onClick={() => {
                        inspect(r)
                        open(name)
                      }}
                    >
                      <span class="title">
                        {r.purchases ? '' : 'Refund · '}
                        {name}
                        {count > 1 && ' × ' + count}
                      </span>
                      <strong class="value">
                        {r.value === null ? 'No rate' : money(r.value, currency, true)}
                      </strong>
                      <small class="context">
                        {[!app && r.product && appName(r.app), country(r.country)]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                      <small class="kept">{shortDate(r.day, to)}</small>
                    </button>
                  )
                })}
                {sales.length > 5 && (
                  <button class="link" onClick={() => expand(full === 'sales' ? '' : 'sales')}>
                    {full === 'sales'
                      ? 'Show fewer'
                      : sales.length > 200
                        ? 'Latest 200'
                        : 'All ' + sales.length}
                  </button>
                )}
              </section>
            )}
            <footer>
              {data.events.length > 0 && (
                <button class="link" onClick={() => navigate(true)}>
                  Activity
                </button>
              )}
              <button class="link" onClick={() => open('About the figures')}>
                About the figures
              </button>
            </footer>
          </>
        )}
      </main>
      {modal && (
        <Dialog
          title={modal}
          close={() => {
            inspect(null)
            close()
          }}
        >
          {sale ? (
            <SaleReceipt sale={sale} data={data} currency={currency} tax={tax} name={appName} />
          ) : modal === 'Show' ? (
            choices.map((m) => (
              <button
                class="option"
                onClick={() => {
                  reset()
                  select(m)
                  close()
                }}
              >
                {labels[m]}
                <span class="end">{results && format(results.metric(m).value, m, currency)}</span>
                <Check size={18} class={metric === m ? '' : 'hidden'} />
              </button>
            ))
          ) : modal === 'After tax' ? (
            <>
              {figure !== null && metric === 'proceeds' && (
                <Receipt
                  lines={[
                    ['Proceeds', money(net(figure).before, currency, true), true],
                    ['Tax', money(-net(figure).tax, currency, true)],
                    ['After tax', money(net(figure).after, currency, true), true],
                  ]}
                />
              )}
              <TaxRate rate={tax} save={(rate) => setTax(String(rate))} />
              <small>A flat estimate without deductions. Enter 0 to hide it.</small>
            </>
          ) : modal === 'Currency' ? (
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
          ) : modal === 'Dates' ? (
            <PeriodPicker period={period} apply={selectPeriod} />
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
              <button class="option" onClick={() => open('After tax')}>
                Tax rate
                <span class="end">{tax ? number(tax, 2) + '%' : 'Off'}</span>
                <ChevronRight size={16} />
              </button>
              <label>
                Compare with the previous period
                <select value={comparison} onChange={(e) => setCompare(e.currentTarget.value)}>
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </label>
              <label>
                Appearance
                <select value={theme} onChange={(e) => paint(e.currentTarget.value)}>
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              {!!data?.events.length && (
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
              )}
              <button
                class="option"
                onClick={() => {
                  refresh(reload + 1)
                  close()
                }}
              >
                Refresh reports
              </button>
              {!data?.demo && (
                <a class="option" href="/cdn-cgi/access/logout">
                  Sign out
                </a>
              )}
            </>
          ) : (
            <>
              <h3>Proceeds</h3>
              <p>
                Your share after Apple’s commission and any sales tax Apple collects. Figures are
                estimates until Apple settles them. {sentence(data?.sales.status)}
              </p>
              <h3>After tax</h3>
              <p>Proceeds less one flat rate. Costs and allowances are not included.</p>
              <h3>Exchange rates</h3>
              <p>
                {data?.rates
                  ? 'Frankfurter reference rates for ' +
                    shortDate(data.rates.day) +
                    ' apply to every date. Apple pays at its own rates.'
                  : 'Rates have not arrived yet. Only ' + currency + ' proceeds are included.'}
                {!!results?.missing.length &&
                  ' No rate for ' + results.missing.join(', ') + ', which the total leaves out.'}
              </p>
              <h3>Sales and downloads</h3>
              <p>
                Days follow Pacific time. Sales are paid units, including subscriptions. Downloads
                are first-time units.
              </p>
              {engaged && (
                <>
                  <h3>Conversion</h3>
                  <p>
                    An estimate from first-time downloads and icon impressions on matching UTC days.
                    It differs from Apple’s unique-device measure.{' '}
                    {sentence(data?.analytics.status)}
                  </p>
                </>
              )}
              {!!data?.events.length && (
                <>
                  <h3>Activity</h3>
                  <p>
                    Customer prices, before commission. The latest 500 events refresh every 30
                    seconds and can arrive late.
                  </p>
                </>
              )}
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
render(<Dashboard />, document.getElementById('root')!)
