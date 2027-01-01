import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { format, labels, number, shortDate, type Point, type Metric } from './metrics'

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
  const raw = (high - low || 4) / 4
  const unit = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = Math.max(
    metric === 'conversion' || metric === 'proceeds' ? 0 : 1,
    ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw) ?? 10) * unit,
  )
  const min = Math.floor(low / step) * step
  const max = Math.max(min + step * 4, Math.ceil(high / step) * step)
  const height = width < 520 ? 176 : 300
  const last = current.length - 1
  const right = width - 38
  const slot = right / current.length
  const dense = slot < 6
  const size = Math.min(slot * 0.58, 44)
  const x = (i: number) => (i + 0.5) * slot
  const y = (n: number) => 10 + (height * (max - n)) / (max - min)
  const interval = Math.ceil(last / (width < 500 ? 3 : 6)) || 1
  const positions = Array.from(
    { length: Math.floor(last / interval) + 1 },
    (_, i) => last - i * interval,
  ).reverse()
  if (positions[0] >= interval * 0.68) positions.unshift(0)
  const selected = index === null ? null : Math.min(index, last)
  const marked = selected === null ? null : current[selected].value
  const text = (p: Point) => shortDate(p.day) + ' · ' + format(p.value, metric, currency)
  const pick = (e: { clientX: number; currentTarget: SVGSVGElement }) => {
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left) / slot
    focus(Math.max(0, Math.min(last, Math.floor(at))))
  }
  return (
    <div ref={ref} class="plot">
      <svg
        width="100%"
        height={height + 36}
        role="slider"
        aria-label={labels[metric] + ' by day'}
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
        {Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + step * i)
          .filter((v) => Math.round(v / step) % 2 === 0)
          .map((v) => (
            <g>
              <line x1={0} x2={right} y1={y(v)} y2={y(v)} stroke="var(--rule)" />
              <text x={width} y={y(v) + 4} text-anchor="end">
                {Math.abs(v) >= 1000 ? number(v / 1000) + 'k' : number(v)}
                {metric === 'conversion' ? '%' : ''}
              </text>
            </g>
          ))}
        {dense ? (
          <>
            {selected !== null && (
              <line x1={x(selected)} x2={x(selected)} y1={10} y2={y(min)} stroke="var(--muted)" />
            )}
            {runs(current).map(({ start, values }) => (
              <path
                class="trend"
                d={
                  `M${x(start)} ${y(values[0])}` +
                  values.map((v, i) => `L${x(start + i)} ${y(v)}`).join('')
                }
              />
            ))}
            {selected !== null && marked !== null && (
              <circle class="marker" cx={x(selected)} cy={y(marked)} r={4.5} />
            )}
          </>
        ) : (
          current.map(({ value }, i) => {
            if (value === null) return null
            const tall = Math.max(1.5, Math.abs(y(value) - y(0)))
            return (
              <rect
                class={selected === null || selected === i ? '' : 'dim'}
                x={x(i) - size / 2}
                y={value < 0 ? y(0) : y(0) - tall}
                width={size}
                height={tall}
                rx={Math.min(size / 4, 3, tall / 2)}
              />
            )
          })
        )}
        {positions.map((at) => {
          const edge = x(at) < 21 ? 'start' : x(at) > right - 21 ? 'end' : 'middle'
          return (
            <text
              x={edge === 'start' ? 0 : edge === 'end' ? right : x(at)}
              y={height + 31}
              text-anchor={edge}
            >
              {shortDate(current[at].day)}
            </text>
          )
        })}
      </svg>
      {!values.length && <div class="blank">No reports for these dates</div>}
    </div>
  )
}
