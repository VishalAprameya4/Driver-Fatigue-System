import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const ZONES = [
  { y: 25, label: 'Caution', color: '#F59E0B' },
  { y: 50, label: 'Warning', color: '#F97316' },
  { y: 75, label: 'Critical', color: '#EF4444' },
]

export default function FatigueTrendChart({ history = [] }) {
  const formatted = history.map((pt) => ({
    ...pt,
    time: pt.timestamp
      ? new Date(pt.timestamp * 1000).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      : '',
  }))

  const latest = formatted.length ? formatted[formatted.length - 1].score : 0
  const avg = formatted.length
    ? Math.round(formatted.reduce((acc, p) => acc + (p.score || 0), 0) / formatted.length)
    : 0

  return (
    <section className="panel data-panel trend-panel" aria-labelledby="trend-title">
      <header className="data-heading">
        <h3 id="trend-title">Fatigue &amp; speed trend</h3>
        <span className="metric-val">Avg {avg} · Now {Math.round(latest)}</span>
      </header>
      <div className="chart-legend" aria-label="Chart legend">
        <span><i /> Fatigue score</span>
        <span><i /> Speed (km/h)</span>
      </div>

      {formatted.length === 0 ? (
        <div className="data-empty">
          Collecting rolling trend points...
        </div>
      ) : (
        <div className="chart-frame">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={formatted} margin={{ top: 5, right: 12, bottom: 0, left: -18 }}>
              <defs>
                <linearGradient id="fatGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ab650f" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#ab650f" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="spdGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#16826a" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#16826a" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(25,43,69,0.09)" vertical={false} />
              {ZONES.map((z) => (
                <ReferenceLine
                  key={z.y}
                  y={z.y}
                  stroke={z.color}
                  strokeDasharray="4 4"
                  strokeOpacity={0.45}
                />
              ))}
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748b', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={25}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={{ fill: '#64748b', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  background: '#ffffff',
                  border: '1px solid #dbe4ef',
                  borderRadius: '10px',
                  fontSize: '11px',
                }}
              />
              <Area
                type="monotone"
                dataKey="score"
                name="Fatigue Score"
                stroke="#ab650f"
                strokeWidth={2}
                fill="url(#fatGrad)"
                dot={false}
              />
              <Area
                type="monotone"
                dataKey="speed"
                name="Speed (km/h)"
                stroke="#16826a"
                strokeWidth={1.5}
                fill="url(#spdGrad)"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}
