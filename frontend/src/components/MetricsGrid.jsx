import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Clock,
  Compass,
  Eye,
  HandMetal,
  Mic2,
  Repeat,
  RotateCcw,
  Star,
  Zap,
} from 'lucide-react'

function statusColor(key, v) {
  if (v == null) return '#64748b'
  if (key === 'ear') return v < 0.19 ? '#b52d40' : v < 0.23 ? '#a9411b' : '#16826a'
  if (key === 'mar') return v > 0.55 ? '#b52d40' : v > 0.42 ? '#a9411b' : '#16826a'
  if (key === 'perclos') return v > 35 ? '#b52d40' : v > 15 ? '#a9411b' : '#16826a'
  if (key === 'blink_duration_ms') return v > 450 ? '#b52d40' : v > 260 ? '#a9411b' : '#16826a'
  if (key === 'yawn_count') return v >= 5 ? '#b52d40' : v >= 2 ? '#93610c' : '#16826a'
  if (key === 'eye_rub_count') return v >= 3 ? '#b52d40' : v >= 1 ? '#93610c' : '#16826a'
  if (key === 'microsleep_count') return v >= 1 ? '#b52d40' : '#16826a'
  if (key === 'face_quality') return v < 45 ? '#b52d40' : v < 65 ? '#93610c' : '#16826a'
  return '#365cc9'
}

export default function MetricsGrid({ data }) {
  const m = data?.metrics || {}
  const s = data?.sensors || {}

  const items = [
    { key: 'ear', label: 'EAR', val: m.ear, fmt: (v) => v.toFixed(3), unit: '', max: 0.4, icon: Eye },
    { key: 'mar', label: 'MAR', val: m.mar, fmt: (v) => v.toFixed(3), unit: '', max: 0.9, icon: Mic2 },
    { key: 'perclos', label: 'PERCLOS', val: m.perclos, fmt: (v) => v.toFixed(1), unit: '%', max: 60, icon: BarChart3 },
    { key: 'blink_rate', label: 'Blink Rate', val: m.blink_rate, fmt: (v) => v.toFixed(0), unit: '/min', max: 35, icon: Activity },
    { key: 'blink_duration_ms', label: 'Blink Dur.', val: m.blink_duration_ms, fmt: (v) => v.toFixed(0), unit: 'ms', max: 600, icon: Clock },
    { key: 'yawn_count', label: 'Yawns (10m)', val: m.yawn_count, fmt: (v) => v.toFixed(0), unit: '', max: 8, icon: Repeat },
    { key: 'eye_rub_count', label: 'Eye Rubs', val: m.eye_rub_count, fmt: (v) => v.toFixed(0), unit: '', max: 5, icon: HandMetal },
    { key: 'microsleep_count', label: 'Microsleeps', val: m.microsleep_count, fmt: (v) => v.toFixed(0), unit: '', max: 4, icon: Zap },
    { key: 'head_pitch', label: 'Head Pitch', val: m.head_pitch, fmt: (v) => v.toFixed(1), unit: '°', max: 35, icon: ArrowUpDown },
    { key: 'head_yaw', label: 'Head Yaw', val: m.head_yaw, fmt: (v) => v.toFixed(1), unit: '°', max: 45, icon: Compass },
    { key: 'mpu_roll_deg', label: 'MPU Tilt', val: s.mpu_roll_deg, fmt: (v) => v.toFixed(1), unit: '°', max: 35, icon: RotateCcw },
    { key: 'face_quality', label: 'Face Quality', val: m.face_quality, fmt: (v) => v.toFixed(0), unit: '%', max: 100, icon: Star },
  ]

  return (
    <section className="panel data-panel" aria-labelledby="metrics-title">
      <header className="data-heading">
        <h3 id="metrics-title">Biometrics &amp; IMU</h3>
        <span className="metric-val">EAR cutoff {(data?.calibration?.ear_closed_threshold ?? 0.2).toFixed(3)}</span>
      </header>

      <div className="metrics-grid">
        {items.map((it) => {
          const Icon = it.icon
          const num = it.val != null ? Number(it.val) : null
          const color = statusColor(it.key, num)
          const pct = num != null ? Math.min(100, (Math.abs(num) / it.max) * 100) : 0

          return (
            <div
              key={it.key}
              className="metric-tile"
            >
              <div className="metric-label">
                <Icon className="w-3 h-3 flex-shrink-0" style={{ color }} />
                <span>{it.label}</span>
              </div>
              <div className="my-1 flex items-baseline gap-1">
                <span className="metric-val metric-number">
                  {num != null ? it.fmt(num) : '--'}
                </span>
                {it.unit && <span className="metric-unit">{it.unit}</span>}
              </div>
              <div className="metric-track">
                <div className="h-full rounded-full transition-all duration-200" style={{ width: `${pct}%`, background: color }} />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
