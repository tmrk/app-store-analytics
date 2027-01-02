import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  format,
  labels,
  money,
  number,
  shortDate,
  spanLabel,
  type Point,
  type Metric,
} from './metrics'

// Split a series at missing reports so that gaps stay visible.
function runs(points: Point[]) {
  const found: { start: number; values: number[] }[] = []
  points.forEach(({ value }, i) => {
    if (value === null) return
    const run = found.at(-1)
    if (run && run.start + run.values.length === i) run.values.push(value)
    else found.push({ start: i, values: [value] })
  })
  return found
}
export function Chart({
  current,
  previous,
  metric,
  currency,
  compare,
  index,
  focus,
}: {
  current: Point[]
  previous: Point[]
  metric: Metric
  currency: string
  compare: boolean
  index: number | null
  focus: (v: number | null) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const pointed = useRef(false)
  const [width, resize] = useState(350)

  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      if (el.clientWidth) resize(el.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const values = (compare ? [...current, ...previous] : current).flatMap((p) =>
    p.value === null ? [] : [p.value],
  )
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  // A round figure just above the tallest bar is enough to read the scale.
  const unit = Math.pow(10, Math.floor(Math.log10(high || 1)))
  const mark = high && [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= high)! * unit
  const top = mark || (low ? 0 : 1)
  const height = width < 520 ? 140 : 200
  const last = current.length - 1
  const slot = width / current.length
  const size = Math.min(slot * 0.58, 44)
  const x = (i: number) => (i + 0.5) * slot
  const y = (n: number) => 18 + (height * (top - n)) / (top - low)
  const selected = index === null ? null : Math.min(index, last)
  const text = (p: Point) => spanLabel(p) + ' · ' + format(p.value, metric, currency)
  const pick = (e: { clientX: number; currentTarget: SVGSVGElement }) => {
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left) / slot
    focus(Math.max(0, Math.min(last, Math.floor(at))))
  }
  return (
    <div ref={ref} class="plot">
      <svg
        width="100%"
        height={height + 42}
        role="slider"
        aria-label={labels[metric] + ' over time'}
        tabIndex={0}
        aria-valuemin={1}
        aria-valuemax={current.length}
        aria-valuenow={(selected ?? 0) + 1}
        aria-valuetext={text(current[selected ?? 0])}
        onKeyDown={(e) => {
          pointed.current = false
          e.currentTarget.classList.remove('pointed')
          if (e.key === 'Escape') focus(null)
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            focus(Math.max(0, Math.min(last, (selected ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))))
          }
        }}
        onFocus={() => {
          // Touch moves focus after the day has been chosen.
          if (!pointed.current) focus(selected ?? 0)
        }}
        onBlur={(e) => {
          pointed.current = false
          e.currentTarget.classList.remove('pointed')
          focus(null)
        }}
        onPointerMove={pick}
        onPointerDown={(e) => {
          pointed.current = true
          e.currentTarget.classList.add('pointed')
          pick(e)
        }}
        onPointerCancel={() => focus(null)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') focus(null)
        }}
      >
        {compare &&
          runs(previous).map(({ start, values }) => (
            <path
              fill="var(--ghost)"
              d={
                `M${start * slot} ${y(0)}` +
                values.map((v, i) => `V${y(v)}H${(start + i + 1) * slot}`).join('') +
                `V${y(0)}Z`
              }
            />
          ))}
        {[0, mark].map((v, i) => (
          <line x1={0} x2={width} y1={y(v)} y2={y(v)} class={i ? 'mark' : ''} />
        ))}
        {current.map(({ value }, i) => {
          if (value === null) return null
          const tall = Math.max(1.5, Math.abs(y(value) - y(0)))
          return (
            <rect
              class={!value ? 'zero' : selected === null || selected === i ? '' : 'dim'}
              x={x(i) - size / 2}
              y={value < 0 ? y(0) : y(0) - tall}
              width={size}
              height={tall}
              rx={Math.min(size / 4, 3, tall / 2)}
            />
          )
        })}
        {!!mark && (
          <text x={width} y={y(mark) - 5} text-anchor="end">
            {metric === 'proceeds' ? money(mark, currency).replace('.00', '') : number(mark, 2)}
            {metric === 'conversion' ? '%' : ''}
          </text>
        )}
        <text x={0} y={height + 38}>
          {shortDate(current[0].day, current[last].end)}
        </text>
        {last > 0 && (
          <text x={width} y={height + 38} text-anchor="end">
            {shortDate(current[last].end, current[0].day)}
          </text>
        )}
      </svg>
      {!values.length && <div class="blank">No reports for these dates</div>}
    </div>
  )
}
