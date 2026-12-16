import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Activity, Clock, Timer, Shield, ShieldAlert, ShieldX, AlertTriangle } from 'lucide-react'

const STATE_CONFIG = {
  SAFE:       { color: '#00FF87', bg: 'state-safe',       icon: Shield,      label: 'SAFE'       },
  SUSPICIOUS: { color: '#F59E0B', bg: 'state-suspicious', icon: AlertTriangle,label: 'SUSPICIOUS' },
  WARNING:    { color: '#F97316', bg: 'state-warning',     icon: ShieldAlert, label: 'WARNING'    },
  CRITICAL:   { color: '#EF4444', bg: 'state-critical',    icon: ShieldX,     label: 'CRITICAL'   },
}

function useTime() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

function formatTripDuration(seconds) {
  if (!seconds && seconds !== 0) return '--:--:--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':')
}

export default function Header({ data }) {
  const now = useTime()
  const state = data?.driver_state || 'SAFE'
  const cfg = STATE_CONFIG[state] || STATE_CONFIG.SAFE
  const StateIcon = cfg.icon
  const isCritical = state === 'CRITICAL'

  return (
    <header className="glass-card-bright px-6 py-4 flex items-center justify-between relative overflow-hidden">
      {/* Background shimmer line */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500/40 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500/10 to-transparent" />
      </div>

      {/* ── Left: Branding ─────────────────────────── */}
      <div className="flex items-center gap-4">
        {/* Logo mark */}
        <div className="relative flex items-center justify-center w-12 h-12">
          <div className="absolute inset-0 rounded-full border border-cyan-500/30 animate-pulse-slow" />
          <div className="absolute inset-1 rounded-full border border-cyan-500/20" />
          <Activity className="w-6 h-6 text-cyan-400 relative z-10" />
        </div>
        <div>
          <div className="flex items-baseline gap-2">
            <h1 className="font-display text-2xl font-bold tracking-widest shimmer-text">SEE</h1>
            <span className="text-text-secondary text-sm tracking-widest font-light">SYSTEM</span>
          </div>
          <p className="text-text-muted text-xs tracking-widest uppercase mt-0.5">Smart Eye Evaluation · Fatigue AI</p>
        </div>
      </div>

      {/* ── Center: Timers ─────────────────────────── */}
      <div className="hidden md:flex items-center gap-8">
        {/* Current Time */}
        <div className="text-center">
          <div className="flex items-center gap-1.5 text-text-muted text-xs tracking-widest uppercase mb-1">
            <Clock className="w-3 h-3" />
            <span>Local Time</span>
          </div>
          <div className="metric-val text-2xl font-semibold text-cyan-400 tabular-nums">
            {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
          </div>
          <div className="text-text-muted text-xs mt-0.5">
            {now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })}
          </div>
        </div>

        <div className="w-px h-10 bg-border" />

        {/* Trip Timer */}
        <div className="text-center">
          <div className="flex items-center gap-1.5 text-text-muted text-xs tracking-widest uppercase mb-1">
            <Timer className="w-3 h-3" />
            <span>Trip Duration</span>
          </div>
          <div className="metric-val text-2xl font-semibold text-text-primary tabular-nums">
            {formatTripDuration(data?.trip_duration)}
          </div>
          <div className="text-text-muted text-xs mt-0.5">HH:MM:SS</div>
        </div>
      </div>

      {/* ── Right: Driver State Badge ───────────────── */}
      <AnimatePresence mode="wait">
        <motion.div
          key={state}
          initial={{ opacity: 0, scale: 0.85, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 8 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className={`
            flex items-center gap-3 px-5 py-3 rounded-xl border text-sm font-semibold tracking-widest uppercase
            ${cfg.bg} ${isCritical ? 'critical-pulse' : ''}
          `}
        >
          {/* Pulsing dot */}
          <div className="relative flex items-center justify-center">
            <div
              className="w-2.5 h-2.5 rounded-full animate-pulse"
              style={{ background: cfg.color, boxShadow: `0 0 8px ${cfg.color}` }}
            />
          </div>
          <StateIcon className="w-4 h-4" style={{ color: cfg.color }} />
          <span style={{ color: cfg.color }}>{cfg.label}</span>
        </motion.div>
      </AnimatePresence>
    </header>
  )
}
