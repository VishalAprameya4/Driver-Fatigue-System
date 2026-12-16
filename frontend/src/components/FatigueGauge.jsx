import { AlertTriangle, CheckCircle, Clock, OctagonX, ShieldOff, UserX } from 'lucide-react'

const STATE_META = {
  NO_DRIVER: { color: '#526079', icon: UserX, rec: 'Standby — No Driver', sub: 'Waiting for driver seat presence or facial lock.' },
  SAFE:      { color: '#10715a', icon: CheckCircle, rec: 'Continue Driving', sub: 'All visual & physical metrics within safe margins.' },
  CAUTION:   { color: '#8a5a11', icon: AlertTriangle, rec: 'Stay Alert — Early Fatigue', sub: 'Mild drowsiness signals rising; maintain road focus.' },
  WARNING:   { color: '#a54117', icon: Clock, rec: 'Take a Break Soon', sub: 'LKA & speed cap engaged. Plan a rest stop shortly.' },
  CRITICAL:  { color: '#ae293b', icon: OctagonX, rec: 'AUTONOMOUS SAFE-PARK', sub: 'Severe drowsiness detected — safe roadside stop active.' },
  DEGRADED:  { color: '#7043ab', icon: ShieldOff, rec: 'Check Sensor Health', sub: 'Sensor/camera fault — degraded safety assist engaged.' },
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

  return (
    <section className="panel fatigue-panel" aria-labelledby="fatigue-title">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="panel-icon"><Icon size={18} aria-hidden="true" /></span>
          <h2 id="fatigue-title">Fatigue index</h2>
        </div>
        <span className="fatigue-state" style={{ color: meta.color, background: `${meta.color}12` }}>
          <span className="status-dot" aria-hidden="true" />
          {(state || 'NO_DRIVER').replaceAll('_', ' ').toLowerCase()}
        </span>
      </header>

      <div className="fatigue-body">
        <div className="fatigue-dial" role="img" aria-label={`Fatigue score ${Math.round(clamped)} out of 100`}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <path d={polarArc(50, 53, 42, start, start + 270)} fill="none" stroke="#e6ecf5" strokeWidth="6" strokeLinecap="round" />
            {clamped > 0.5 && (
              <path d={polarArc(50, 53, 42, start, start + Math.max(1, sweep))} fill="none"
                stroke={meta.color} strokeWidth="6" strokeLinecap="round" />
            )}
          </svg>
          <span className="fatigue-number metric-val" aria-hidden="true">{Math.round(clamped)}</span>
          <span className="fatigue-scale metric-val" aria-hidden="true">/ 100</span>
        </div>

        <div className="fatigue-message">
          <strong style={{ color: meta.color }}>{meta.rec}</strong>
          <p>{meta.sub}</p>
        </div>
      </div>
    </section>
  )
}
