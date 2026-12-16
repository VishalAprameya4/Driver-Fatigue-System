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
import { TrendingUp } from 'lucide-react'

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
    <div className="glass-card p-4 flex flex-col h-full" style={{ minHeight: '230px' }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
            Real-Time Fatigue &amp; Speed Trend
          </h3>
        </div>
        <div className="flex items-center gap-4 text-xs metric-val">
          <span className="text-text-muted">
            AVG: <strong className="text-text-primary">{avg}</strong>
          </span>
          <span className="text-text-muted">
            NOW: <strong className="text-cyan-300">{Math.round(latest)}</strong>
          </span>
        </div>
      </div>

      {formatted.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
          Collecting rolling trend points...
        </div>
      ) : (
        <div className="flex-1 min-h-[150px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={formatted} margin={{ top: 5, right: 12, bottom: 0, left: -18 }}>
              <defs>
                <linearGradient id="fatGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#00D4FF" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#00D4FF" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="spdGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#00FF87" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#00FF87" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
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
                  background: '#080E1E',
                  border: '1px solid rgba(0,212,255,0.3)',
                  borderRadius: '10px',
                  fontSize: '11px',
                }}
              />
              <Area
                type="monotone"
                dataKey="score"
                name="Fatigue Score"
                stroke="#00D4FF"
                strokeWidth={2}
                fill="url(#fatGrad)"
                dot={false}
              />
              <Area
                type="monotone"
                dataKey="speed"
                name="Speed (km/h)"
                stroke="#00FF87"
                strokeWidth={1.5}
                fill="url(#spdGrad)"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
