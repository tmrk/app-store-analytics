import { useEffect, useRef, useState } from 'preact/hooks'
import { format, labels, number, shortDate, type Point, type Metric } from './metrics'

function line(points: Point[], x: (i: number) => number, y: (v: number) => number, floor?: number) {
  let d = ''
  for (let i = 0; i < points.length; i++) {
    if (points[i].value === null) continue
    const start = i
    d += 'M' + x(i) + ' ' + y(points[i].value!)
    while (i + 1 < points.length && points[i + 1].value !== null) {
      d += ' L' + x(i + 1) + ' ' + y(points[i + 1].value!)
      i++
    }
    if (floor !== undefined) d += ' L' + x(i) + ' ' + floor + ' H' + x(start) + ' Z'
  }
  return d
}
export function Spark({ points }: { points: Point[] }) {
  const values = points.map((p) => p.value ?? 0)
  const min = Math.min(...values),
    range = Math.max(...values) - min
  return (
    <svg class="spark" viewBox="0 0 88 30" aria-hidden="true">
      <path
        d={line(
          points,
          (i) => (i * 86) / (points.length - 1 || 1) + 1,
          (v) => 26 - ((v - min) * 22) / (range || 1),
        )}
        stroke="currentColor"
        fill="none"
        stroke-width="1.8"
      />
    </svg>
  )
}
export function Chart({
  current,
  previous,
  metric,
  currency,
  compare,
}: {
  current: Point[]
  previous: Point[]
  metric: Metric
  currency: string
  compare: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(800)
  const [index, focus] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      requestAnimationFrame(() => resize(Math.max(e.contentRect.width, 210))),
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const values = (compare ? [...current, ...previous] : current).flatMap((p) =>
    p.value === null ? [] : [p.value],
  )
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  const raw = (high - low || 4) / 4
  const unit = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = Math.max(
    metric === 'conversion' || metric === 'proceeds' ? 0 : 1,
    ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw) ?? 10) * unit,
  )
  const min = Math.floor(low / step) * step
  const max = Math.max(min + step * 4, Math.ceil(high / step) * step)
  const height = width < 520 ? 180 : 218
  const left = width < 520 ? 40 : 54,
    right = width - 12
  const x = (i: number) =>
    left + (right - left) * (current.length === 1 ? 0.5 : i / (current.length - 1))
  const y = (n: number) => 12 + (height * (max - n)) / (max - min)
  const interval = Math.ceil((current.length - 1) / (width < 500 ? 3 : 7)) || 1
  const positions = Array.from(
    { length: Math.floor((current.length - 1) / interval) + 1 },
    (_, i) => current.length - 1 - i * interval,
  ).reverse()
  if (positions[0] >= interval * 0.68) positions.unshift(0)
  const ticks = positions.length
  const selected = index === null ? null : Math.min(index, current.length - 1)
  const text = (p: Point) => shortDate(p.day) + ' · ' + format(p.value, metric, currency)
  return (
    <div ref={ref} class="plot">
      <svg
        width="100%"
        height={height + 51}
        role="slider"
        aria-label={labels[metric] + ' by day'}
        tabIndex={0}
        aria-valuemin={1}
        aria-valuemax={current.length}
        aria-valuenow={(selected ?? 0) + 1}
        aria-valuetext={text(current[selected ?? 0])}
        onKeyDown={(e) => {
          if (e.key === 'Escape') focus(null)
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            focus(
              Math.max(
                0,
                Math.min(current.length - 1, (selected ?? 0) + (e.key === 'ArrowRight' ? 1 : -1)),
              ),
            )
          }
        }}
        onFocus={() => focus(selected ?? 0)}
        onBlur={() => focus(null)}
        onPointerMove={(e) =>
          focus(
            Math.max(
              0,
              Math.min(
                current.length - 1,
                Math.round(
                  ((e.clientX - e.currentTarget.getBoundingClientRect().left - left) /
                    (right - left)) *
                    (current.length - 1),
                ),
              ),
            ),
          )
        }
        onPointerDown={(e) =>
          focus(
            Math.max(
              0,
              Math.min(
                current.length - 1,
                Math.round(
                  ((e.clientX - e.currentTarget.getBoundingClientRect().left - left) /
                    (right - left)) *
                    (current.length - 1),
                ),
              ),
            ),
          )
        }
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') focus(null)
        }}
      >
        <defs>
          <linearGradient id="wash" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop stop-color="var(--line)" stop-opacity=".14" />
            <stop offset="100%" stop-color="var(--line)" stop-opacity=".01" />
          </linearGradient>
        </defs>
        {Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => {
          const v = min + step * i
          return (
            <g>
              <line
                x1={left}
                x2={right}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--edge)"
                stroke-dasharray={v === 0 ? '' : '3 4'}
              />
              <text x={left - 12} y={y(v) + 4} text-anchor="end">
                {Math.abs(v) >= 1000 ? number(v / 1000) + 'k' : number(v)}
                {metric === 'conversion' ? '%' : ''}
              </text>
            </g>
          )
        })}
        {Array.from({ length: ticks }, (_, i) => {
          const at = positions[i]
          return (
            <text
              x={x(at)}
              y={height + 40}
              text-anchor={
                ticks > 1 && i === ticks - 1 ? 'end' : i === 0 && ticks > 1 ? 'start' : 'middle'
              }
            >
              {shortDate(current[at].day)}
            </text>
          )
        })}
        <path d={line(current, x, y, y(0))} fill="url(#wash)" />
        {(compare ? [previous, current] : [current]).map((series) => {
          const primary = series === current,
            colour = primary ? 'var(--line)' : 'var(--ghost)'
          return (
            <g>
              <path
                d={line(series, x, y)}
                stroke={colour}
                stroke-linejoin="round"
                stroke-linecap="round"
                stroke-width={primary ? 2.7 : 1.9}
                stroke-dasharray={primary ? '' : '5 5'}
                fill="none"
              />
              {series.map((p, i) =>
                p.value !== null &&
                (selected === i ||
                  (series[i - 1]?.value == null && series[i + 1]?.value == null) ||
                  (primary && i === series.length - 1)) ? (
                  <circle
                    cx={x(i)}
                    cy={y(p.value)}
                    r={4.5}
                    fill={colour}
                    stroke="var(--card)"
                    stroke-width="2"
                  />
                ) : null,
              )}
            </g>
          )
        })}
        {selected !== null && (
          <line
            x1={x(selected)}
            x2={x(selected)}
            y1={10}
            y2={height + 12}
            stroke="var(--ghost)"
            stroke-dasharray="3 3"
          />
        )}
      </svg>
      {!values.length && <div class="blank">No reports for these dates</div>}
      {selected !== null && (
        <div class="tip" style={{ left: Math.max(0, Math.min(width - 175, x(selected) - 84)) }}>
          <strong>{text(current[selected])}</strong>
          {compare && <div>{text(previous[selected])}</div>}
        </div>
      )}
    </div>
  )
}
