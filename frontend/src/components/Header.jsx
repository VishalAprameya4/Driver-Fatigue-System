import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ClipboardList,
  Clock,
  FileDown,
  PhoneCall,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldOff,
  ShieldX,
  Sliders,
  Timer,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react'

const STATE_STYLE = {
  NO_DRIVER: { color: '#94A3B8', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.35)', icon: UserX, label: 'NO DRIVER' },
  SAFE:      { color: '#00FF87', bg: 'rgba(0,255,135,0.10)',  border: 'rgba(0,255,135,0.40)',  icon: Shield, label: 'SAFE' },
  CAUTION:   { color: '#F59E0B', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.45)', icon: AlertTriangle, label: 'CAUTION' },
  WARNING:   { color: '#F97316', bg: 'rgba(249,115,22,0.14)', border: 'rgba(249,115,22,0.50)', icon: ShieldAlert, label: 'WARNING' },
  CRITICAL:  { color: '#EF4444', bg: 'rgba(239,68,68,0.18)',  border: 'rgba(239,68,68,0.60)',  icon: ShieldX, label: 'CRITICAL' },
  DEGRADED:  { color: '#A855F7', bg: 'rgba(168,85,247,0.16)', border: 'rgba(168,85,247,0.55)', icon: ShieldOff, label: 'DEGRADED' },
}

function formatDuration(sec) {
  if (sec == null) return '00:00:00'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

export default function Header({
  data,
  wsConnected,
  muted,
  onToggleMute,
  onOpenCalibration,
  onOpenQuestionnaire,
  onOpenTripModal,
  onOpenSosConfig,
  onResetTrip,
}) {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const riskState = data?.driver_state || 'NO_DRIVER'
  const cfg = STATE_STYLE[riskState] || STATE_STYLE.SAFE
  const StateIcon = cfg.icon

  return (
    <header className="glass-card-bright px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      {/* Brand */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center">
          <Activity className="w-5 h-5 text-cyan-400" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-lg font-bold tracking-widest text-cyan-300">SEE · CPS</h1>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wider border ${
                wsConnected
                  ? 'text-safe bg-safe/10 border-safe/30'
                  : 'text-critical bg-critical/10 border-critical/30'
              }`}
            >
              {wsConnected ? 'WS LIVE' : 'RECONNECTING'}
            </span>
          </div>
          <p className="text-[11px] text-text-muted tracking-wider uppercase">
            Closed-Loop Driver Safety · Autonomous Safe-Parking &amp; eCall
          </p>
        </div>
      </div>

      {/* Timers + Toolbar Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="hidden xl:flex items-center gap-4 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/10 mr-1">
          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span className="metric-val text-text-primary">
              {now.toLocaleTimeString('en-IN', { hour12: false })}
            </span>
          </div>
          <div className="w-px h-4 bg-white/10" />
          <div className="flex items-center gap-1.5 text-xs">
            <Timer className="w-3.5 h-3.5 text-cyan-400" />
            <span className="metric-val text-text-secondary">{formatDuration(data?.trip_duration_s)}</span>
          </div>
        </div>

        <button
          onClick={onOpenCalibration}
          className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-xs font-medium text-cyan-200 flex items-center gap-1.5 transition-colors"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Calibrate</span>
        </button>

        <button
          onClick={onOpenQuestionnaire}
          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-text-primary flex items-center gap-1.5 transition-colors"
        >
          <ClipboardList className="w-3.5 h-3.5 text-cyan-400" />
          <span>KSS ({data?.questionnaire?.kss ?? 3}/9)</span>
        </button>

        <button
          onClick={onOpenTripModal}
          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-text-primary flex items-center gap-1.5 transition-colors"
        >
          <FileDown className="w-3.5 h-3.5 text-safe" />
          <span>Black-Box</span>
        </button>

        <button
          onClick={onOpenSosConfig}
          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-text-primary flex items-center gap-1.5 transition-colors"
        >
          <PhoneCall className="w-3.5 h-3.5 text-amber-400" />
          <span>SOS Setup</span>
        </button>

        <button
          onClick={onToggleMute}
          title={muted ? 'Unmute Voice Alerts' : 'Mute Voice Alerts'}
          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-text-secondary"
        >
          {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
        </button>

        <button
          onClick={onResetTrip}
          title="Reset Trip Session"
          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-text-secondary"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        {/* Risk State Pill */}
        <div
          className={`px-4 py-2 rounded-xl border flex items-center gap-2 font-display text-xs font-bold tracking-widest ${
            riskState === 'CRITICAL' ? 'critical-pulse' : ''
          }`}
          style={{ color: cfg.color, background: cfg.bg, borderColor: cfg.border }}
        >
          <StateIcon className="w-4 h-4" />
          <span>{cfg.label}</span>
        </div>
      </div>
    </header>
  )
}
