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
  if (v == null) return '#94B3C8'
  if (key === 'ear') return v < 0.19 ? '#EF4444' : v < 0.23 ? '#F97316' : '#00FF87'
  if (key === 'mar') return v > 0.55 ? '#EF4444' : v > 0.42 ? '#F97316' : '#00FF87'
  if (key === 'perclos') return v > 35 ? '#EF4444' : v > 15 ? '#F97316' : '#00FF87'
  if (key === 'blink_duration_ms') return v > 450 ? '#EF4444' : v > 260 ? '#F97316' : '#00FF87'
  if (key === 'yawn_count') return v >= 5 ? '#EF4444' : v >= 2 ? '#F59E0B' : '#00FF87'
  if (key === 'eye_rub_count') return v >= 3 ? '#EF4444' : v >= 1 ? '#F59E0B' : '#00FF87'
  if (key === 'microsleep_count') return v >= 1 ? '#EF4444' : '#00FF87'
  if (key === 'face_quality') return v < 45 ? '#EF4444' : v < 65 ? '#F59E0B' : '#00FF87'
  return '#00D4FF'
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
    <div className="glass-card p-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
          Biometric &amp; IMU Telemetry
        </h3>
        <span className="text-[10px] metric-val text-text-muted">
          EAR Thresh: {(data?.calibration?.ear_closed_threshold ?? 0.2).toFixed(3)}
        </span>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 flex-1">
        {items.map((it) => {
          const Icon = it.icon
          const num = it.val != null ? Number(it.val) : null
          const color = statusColor(it.key, num)
          const pct = num != null ? Math.min(100, (Math.abs(num) / it.max) * 100) : 0

          return (
            <div
              key={it.key}
              className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-2.5 flex flex-col justify-between"
            >
              <div className="flex items-center gap-1.5 text-[10px] text-text-muted uppercase tracking-wider">
                <Icon className="w-3 h-3 flex-shrink-0" style={{ color }} />
                <span className="truncate">{it.label}</span>
              </div>
              <div className="my-1 flex items-baseline gap-1">
                <span className="metric-val text-base font-bold tabular-nums" style={{ color }}>
                  {num != null ? it.fmt(num) : '--'}
                </span>
                {it.unit && <span className="text-[10px] text-text-muted">{it.unit}</span>}
              </div>
              <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-200" style={{ width: `${pct}%`, background: color }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
