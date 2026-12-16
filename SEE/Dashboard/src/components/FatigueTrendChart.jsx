import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine
} from 'recharts'
import { TrendingUp } from 'lucide-react'

const ZONE_LINES = [
  { value: 25, label: 'Suspicious', color: '#F59E0B' },
  { value: 50, label: 'Warning',    color: '#F97316' },
  { value: 75, label: 'Critical',   color: '#EF4444' },
]

function scoreColor(score) {
  if (score >= 75) return '#EF4444'
  if (score >= 50) return '#F97316'
  if (score >= 25) return '#F59E0B'
  return '#00FF87'
}

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  const score = payload[0]?.value ?? 0
  return (
    <div className="glass-card px-3 py-2 text-xs border border-cyan-500/20">
      <div className="text-text-muted mb-1 tracking-wider">{label}</div>
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full" style={{ background: scoreColor(score), boxShadow: `0 0 4px ${scoreColor(score)}` }} />
        <span className="metric-val font-bold text-sm" style={{ color: scoreColor(score) }}>{score}</span>
        <span className="text-text-muted">/ 100</span>
      </div>
    </div>
  )
}

export default function FatigueTrendChart({ history = [] }) {
  if (!history || history.length === 0) return (
    <div className="glass-card p-5 flex items-center justify-center h-full">
      <span className="text-text-muted text-sm">No trend data available</span>
    </div>
  )

  const formattedHistory = history.map(h => ({
    ...h,
    time: h.timestamp ? new Date(h.timestamp * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  }))

  const latest = formattedHistory[formattedHistory.length - 1]?.score ?? 0
  const avgScore = Math.round(formattedHistory.reduce((a, b) => a + (b.score || 0), 0) / formattedHistory.length)
  const trend = formattedHistory.length > 1 ? (latest - formattedHistory[0].score) : 0

  return (
    <div className="glass-card p-5 h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-shrink-0">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-cyan-400" />
          <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Fatigue Trend</h2>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-[9px] text-text-muted uppercase tracking-wider">Avg</div>
            <div className="metric-val text-sm font-bold text-text-primary">{avgScore}</div>
          </div>
          <div className="text-right">
            <div className="text-[9px] text-text-muted uppercase tracking-wider">Trend</div>
            <div className="metric-val text-sm font-bold" style={{ color: trend > 0 ? '#EF4444' : '#00FF87' }}>
              {trend > 0 ? '+' : ''}{trend}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[9px] text-text-muted uppercase tracking-wider">Current</div>
            <div className="metric-val text-sm font-bold" style={{ color: scoreColor(latest) }}>{latest}</div>
          </div>
        </div>
      </div>

      {/* Chart */}
      <div className="flex-1 min-h-0" style={{ minHeight: '120px' }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={formattedHistory} margin={{ top: 5, right: 5, bottom: 0, left: -20 }}>
            <defs>
              <linearGradient id="fatigueFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#00D4FF" stopOpacity={0.25} />
                <stop offset="95%" stopColor="#00D4FF" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              strokeDasharray="3 3"
              stroke="rgba(255,255,255,0.04)"
              vertical={false}
            />

            {/* Zone reference lines */}
            {ZONE_LINES.map(z => (
              <ReferenceLine
                key={z.value}
                y={z.value}
                stroke={z.color}
                strokeDasharray="4 4"
                strokeOpacity={0.4}
                label={{
                  value: z.label,
                  position: 'right',
                  fill: z.color,
                  fontSize: 8,
                  fontFamily: 'Inter, sans-serif',
                }}
              />
            ))}

            <XAxis
              dataKey="time"
              tick={{ fill: 'rgba(255,255,255,0.3)', fontSize: 9, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              domain={[0, 100]}
              tick={{ fill: 'rgba(255,255,255,0.3)', fontSize: 9, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              ticks={[0, 25, 50, 75, 100]}
            />

            <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(0,212,255,0.2)', strokeWidth: 1 }} />

            <Area
              type="monotoneX"
              dataKey="score"
              stroke="#00D4FF"
              strokeWidth={2}
              fill="url(#fatigueFill)"
              dot={false}
              activeDot={{ r: 4, fill: '#00D4FF', stroke: '#040710', strokeWidth: 2 }}
              animationDuration={800}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Zone legend */}
      <div className="flex items-center gap-4 mt-3 flex-shrink-0">
        {ZONE_LINES.map(z => (
          <div key={z.value} className="flex items-center gap-1.5">
            <div className="w-3 h-px" style={{ background: z.color }} />
            <span className="text-[9px] text-text-muted">{z.label}</span>
          </div>
        ))}
        <div className="flex items-center gap-1.5 ml-auto">
          <div className="w-3 h-px bg-cyan-400" />
          <span className="text-[9px] text-text-muted">Fatigue Score</span>
        </div>
      </div>
    </div>
  )
}
