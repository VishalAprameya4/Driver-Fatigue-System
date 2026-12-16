import { AlertTriangle, CheckCircle, Clock, OctagonX, ShieldOff, UserX } from 'lucide-react'

const STATE_META = {
  NO_DRIVER: { color: '#94A3B8', icon: UserX, rec: 'Standby — No Driver', sub: 'Waiting for driver seat presence or facial lock.' },
  SAFE:      { color: '#00FF87', icon: CheckCircle, rec: 'Continue Driving', sub: 'All visual & physical metrics within safe margins.' },
  CAUTION:   { color: '#F59E0B', icon: AlertTriangle, rec: 'Stay Alert — Early Fatigue', sub: 'Mild drowsiness signals rising; maintain road focus.' },
  WARNING:   { color: '#F97316', icon: Clock, rec: 'Take a Break Soon', sub: 'LKA & speed cap engaged. Plan a rest stop shortly.' },
  CRITICAL:  { color: '#EF4444', icon: OctagonX, rec: 'AUTONOMOUS SAFE-PARK', sub: 'Severe drowsiness detected — safe roadside stop active.' },
  DEGRADED:  { color: '#A855F7', icon: ShieldOff, rec: 'Check Sensor Health', sub: 'Sensor/camera fault — degraded safety assist engaged.' },
}

function polarArc(cx, cy, r, startDeg, endDeg) {
  const rad = (d) => (d * Math.PI) / 180
  const x1 = cx + r * Math.cos(rad(startDeg))
  const y1 = cy + r * Math.sin(rad(startDeg))
  const x2 = cx + r * Math.cos(rad(endDeg))
  const y2 = cy + r * Math.sin(rad(endDeg))
  const large = endDeg - startDeg > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
}

export default function FatigueGauge({ score = 0, state = 'SAFE' }) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0))
  const meta = STATE_META[state] || STATE_META.SAFE
  const Icon = meta.icon

  const start = 135
  const sweep = (clamped / 100) * 270
  const cx = 110
  const cy = 105
  const r = 78

  return (
    <div className="glass-card p-4 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Fatigue Index</h3>
        <span className="text-[10px] metric-val text-text-muted">0–100 SCALE</span>
      </div>

      <div className="flex flex-col items-center my-1">
        <svg viewBox="0 0 220 175" className="w-full max-w-[220px]">
          <path
            d={polarArc(cx, cy, r, start, start + 270)}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          {clamped > 0.5 && (
            <path
              d={polarArc(cx, cy, r, start, start + Math.max(1, sweep))}
              fill="none"
              stroke={meta.color}
              strokeWidth="12"
              strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 8px ${meta.color})` }}
            />
          )}
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={meta.color}
            fontSize="36"
            fontWeight="700"
            fontFamily="Orbitron, sans-serif"
          >
            {Math.round(clamped)}
          </text>
          <text
            x={cx}
            y={cy + 22}
            textAnchor="middle"
            fill="#94B3C8"
            fontSize="9"
            letterSpacing="2"
            fontFamily="Inter, sans-serif"
          >
            FATIGUE SCORE
          </text>
        </svg>
      </div>

      {/* Recommendation Card */}
      <div
        className="rounded-xl p-3 border"
        style={{ background: `${meta.color}12`, borderColor: `${meta.color}40` }}
      >
        <div className="flex items-start gap-2.5">
          <Icon className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: meta.color }} />
          <div>
            <div className="font-display text-xs font-bold tracking-wide" style={{ color: meta.color }}>
              {meta.rec}
            </div>
            <p className="text-[11px] text-text-secondary mt-0.5 leading-snug">{meta.sub}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
