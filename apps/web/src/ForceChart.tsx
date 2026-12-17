import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { amount } from './callParts.tsx'

export type Series = { name: string; color: string; values: number[] }

const HEIGHT = 200
const TOP = 12
const BOTTOM = 24
const LEFT = 44
// Room for the value at the end of a line.
const RIGHT = 52

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const dayName = (day: string, weekday?: 'short') =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday,
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

// Round steps from zero to at least the highest value.
function scale(highest: number) {
  const rough = highest / 4 || 1
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((times) => times * power).find((size) => size >= rough)!
  return Array.from({ length: Math.ceil(highest / step) + 1 }, (_, index) => index * step)
}

// One or two figures of a group day by day, as lines from zero. Every value is also
// in the table under the chart, for whoever cannot point at it.
export function ForceChart({
  title,
  days,
  series,
  villages,
}: {
  title: string
  days: string[]
  series: Series[]
  // How many villages each day's figures rest on.
  villages: number[]
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [pointed, setPointed] = useState<number | null>(null)

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    watcher.observe(frame.current!)
    return () => watcher.disconnect()
  }, [])

  const steps = scale(Math.max(...series.flatMap(({ values }) => values)))
  const top = steps.at(-1) || 1
  const last = days.length - 1
  const x = (index: number) =>
    last === 0 ? (LEFT + width - RIGHT) / 2 : LEFT + (index / last) * (width - LEFT - RIGHT)
  const y = (value: number) => HEIGHT - BOTTOM - (value / top) * (HEIGHT - TOP - BOTTOM)
  const ends = series.map(({ values }) => y(values[last]!))
  // Two values at the ends of lines that all but meet would be printed over each other.
  const endsApart = ends.every((end, index) => ends.every((other, at) => at === index || Math.abs(end - other) >= 14))
  const labelled = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor((width - LEFT - RIGHT) / 64))))

  function point(event: PointerEvent<SVGSVGElement>) {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left
    const index = last === 0 ? 0 : Math.round(((at - LEFT) / (width - LEFT - RIGHT)) * last)
    setPointed(Math.min(last, Math.max(0, index)))
  }

  function step(event: KeyboardEvent<SVGSVGElement>) {
    const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (by === 0) return
    event.preventDefault()
    setPointed((index) => Math.min(last, Math.max(0, (index ?? last) + by)))
  }

  return (
    <figure className="chart">
      <figcaption className="chart-title">{title}</figcaption>
      {series.length > 1 && (
        <ul className="chart-legend">
          {series.map(({ name, color }) => (
            <li key={name}>
              <i style={{ background: color }} />
              {name}
            </li>
          ))}
        </ul>
      )}
      <div className="chart-frame" ref={frame}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${title}, day by day. The table below has the same figures.`}
            tabIndex={0}
            onPointerMove={point}
            onPointerLeave={() => setPointed(null)}
            onFocus={() => setPointed((index) => index ?? last)}
            onBlur={() => setPointed(null)}
            onKeyDown={step}
          >
            {steps.map((value) => (
              <g key={value}>
                <line className="chart-grid" x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} />
                <text className="chart-tick" x={LEFT - 8} y={y(value)} dy="0.32em" textAnchor="end">
                  {top >= 10_000 ? compact.format(value) : amount(value)}
                </text>
              </g>
            ))}
            {days.map(
              (day, index) =>
                (last - index) % labelled === 0 && (
                  <text
                    key={day}
                    className="chart-tick"
                    x={x(index)}
                    y={HEIGHT - 6}
                    textAnchor={index === last && last > 0 ? 'end' : 'middle'}
                  >
                    {dayName(day)}
                  </text>
                ),
            )}
            {pointed !== null && (
              <line className="chart-cross" x1={x(pointed)} x2={x(pointed)} y1={TOP} y2={HEIGHT - BOTTOM} />
            )}
            {series.map(({ name, color, values }, at) => (
              <g key={name}>
                {series.length === 1 && last > 0 && (
                  <path
                    fill={color}
                    opacity="0.1"
                    d={`M${x(0)} ${y(0)}${values.map((value, index) => `L${x(index)} ${y(value)}`).join('')}L${x(last)} ${y(0)}Z`}
                  />
                )}
                <path
                  className="chart-line"
                  stroke={color}
                  d={values.map((value, index) => `${index ? 'L' : 'M'}${x(index)} ${y(value)}`).join('')}
                />
                <circle className="chart-dot" fill={color} cx={x(pointed ?? last)} cy={y(values[pointed ?? last]!)} r="4" />
                {endsApart && (
                  <text className="chart-end" x={x(last) + 10} y={ends[at]} dy="0.32em">
                    {compact.format(values[last]!)}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
        {pointed !== null && (
          <div
            className="chart-tip"
            style={x(pointed) > width / 2 ? { right: width - x(pointed) + 12 } : { left: x(pointed) + 12 }}
          >
            <span className="chart-tip-day">{dayName(days[pointed]!, 'short')}</span>
            {series.map(({ name, color, values }) => (
              <span key={name} className="chart-tip-row">
                <i style={{ background: color }} />
                <strong>{amount(values[pointed]!)}</strong> {name}
              </span>
            ))}
            <span className="chart-tip-rest">
              from {amount(villages[pointed]!)} {villages[pointed] === 1 ? 'village' : 'villages'}
            </span>
          </div>
        )}
      </div>
      <details className="hint">
        <summary>Show as a table</summary>
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              {series.map(({ name }) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
              <th scope="col">Villages</th>
            </tr>
          </thead>
          <tbody>
            {days
              .map((day, index) => (
                <tr key={day}>
                  <th scope="row">{dayName(day)}</th>
                  {series.map(({ name, values }) => (
                    <td key={name}>{amount(values[index]!)}</td>
                  ))}
                  <td>{amount(villages[index]!)}</td>
                </tr>
              ))
              .reverse()}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
