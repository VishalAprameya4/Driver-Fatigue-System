import MetricCard from './MetricCard'
import {
  Eye, Mic2, Activity, BarChart3, Repeat, Compass,
  ArrowUpDown, RotateCcw, Sun, Scan, Star, MessageSquare, Timer
} from 'lucide-react'

const METRIC_DEFS = [
  { key: 'EAR',          label: 'EAR',         unit: '',    icon: Eye,           barMax: 0.5,   desc: 'Eye Aspect Ratio',        path: 'metrics' },
  { key: 'MAR',          label: 'MAR',         unit: '',    icon: Mic2,          barMax: 1.0,   desc: 'Mouth Aspect Ratio',      path: 'metrics' },
  { key: 'blink_rate',   label: 'Blink Rate',  unit: '/min',icon: Activity,      barMax: 40,    desc: 'Blinks per minute',       path: 'metrics' },
  { key: 'perclos',      label: 'PERCLOS',     unit: '',    icon: BarChart3,     barMax: 0.5,   desc: 'Percent Eyelid Closure',  path: 'metrics' },
  { key: 'yawns',        label: 'Yawn Count',  unit: '',    icon: Repeat,        barMax: 15,    desc: 'Total yawns this session',path: 'metrics' },
  { key: 'yaw',          label: 'Head Yaw',    unit: '°',   icon: Compass,       barMax: 45,    desc: 'Horizontal head rotation',path: 'metrics' },
  { key: 'pitch',        label: 'Head Pitch',  unit: '°',   icon: ArrowUpDown,   barMax: 30,    desc: 'Vertical head tilt',      path: 'metrics' },
  { key: 'roll',         label: 'Head Roll',   unit: '°',   icon: RotateCcw,     barMax: 20,    desc: 'Head side tilt',          path: 'metrics' },
  { key: 'brightness',   label: 'Brightness',  unit: '',    icon: Sun,           barMax: 255,   desc: 'Frame brightness value',  path: 'camera' },
  { key: 'blur_score',   label: 'Blur Score',  unit: '%',   icon: Scan,          barMax: 100,   desc: 'Image sharpness quality', path: 'camera' },
  { key: 'face_quality', label: 'Face Quality',unit: '%',   icon: Star,          barMax: 100,   desc: 'Detection confidence',    path: 'camera' },
  { key: 'trip_duration',label: 'Trip Time',   unit: 's',   icon: Timer,         barMax: 14400, desc: 'Session duration (seconds)', path: 'root' },
]

function formatTripDuration(seconds) {
  if (!seconds && seconds !== 0) return '–'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':')
}

export default function RightPanel({ data }) {
  const metrics = data?.metrics || {}

  return (
    <div className="flex flex-col gap-4 h-full">
      <div className="flex items-center gap-2 flex-shrink-0">
        <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Live Metrics</h2>
        <div className="h-px flex-1 bg-gradient-to-r from-cyan-500/20 to-transparent" />
        <div className="w-1.5 h-1.5 rounded-full bg-safe animate-pulse" style={{ boxShadow: '0 0 6px #00FF87' }} />
      </div>

      <div className="grid grid-cols-2 gap-2 overflow-y-auto flex-1" style={{ maxHeight: '100%' }}>
        {METRIC_DEFS.map((def, i) => {
          let val = null;
          if (def.path === 'metrics') val = data?.metrics?.[def.key]
          else if (def.path === 'camera') val = data?.camera?.[def.key]
          else if (def.path === 'root') val = data?.trip_duration

          // Special display for trip_duration: show formatted HH:MM:SS
          if (def.key === 'trip_duration') {
            return (
              <div key={def.key} className="glass-card p-3 flex flex-col gap-2 hover:border-cyan-500/25 transition-all duration-300">
                <div className="flex items-center gap-1.5">
                  <def.icon className="w-3 h-3 text-cyan-400" />
                  <span className="text-[10px] text-text-muted uppercase tracking-wider font-medium">{def.label}</span>
                </div>
                <span className="metric-val text-sm font-bold text-cyan-400 tabular-nums">
                  {formatTripDuration(val)}
                </span>
                <div className="h-0.5 rounded-full bg-white/5" />
              </div>
            )
          }
          return (
            <MetricCard
              key={def.key}
              label={def.label}
              value={val}
              unit={def.unit}
              metricKey={def.key}
              icon={def.icon}
              barMax={def.barMax}
              index={i}
            />
          )
        })}
      </div>
    </div>
  )
}
