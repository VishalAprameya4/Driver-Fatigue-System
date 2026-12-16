import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'

function useAnimatedNumber(target, decimals = 2) {
  const [display, setDisplay] = useState(target)
  const animRef = useRef(null)
  const startVal = useRef(target)
  const startTime = useRef(null)
  const duration = 600 // ms

  useEffect(() => {
    const from = display
    startVal.current = from
    startTime.current = null

    if (animRef.current) cancelAnimationFrame(animRef.current)

    function step(ts) {
      if (!startTime.current) startTime.current = ts
      const elapsed = ts - startTime.current
      const progress = Math.min(elapsed / duration, 1)
      // easeOutCubic
      const ease = 1 - Math.pow(1 - progress, 3)
      const value = from + (target - from) * ease
      setDisplay(parseFloat(value.toFixed(decimals)))
      if (progress < 1) animRef.current = requestAnimationFrame(step)
    }

    animRef.current = requestAnimationFrame(step)
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current) }
  }, [target])

  return display
}

// Status coloring based on metric key and value
function getMetricStatus(key, value) {
  if (value == null) return 'neutral'
  const v = parseFloat(value)
  switch (key) {
    case 'ear':         return v < 0.20 ? 'critical' : v < 0.25 ? 'warning' : 'safe'
    case 'mar':         return v > 0.6  ? 'critical' : v > 0.45 ? 'warning' : 'safe'
    case 'blink_rate':  return v > 30   ? 'critical' : v > 20   ? 'warning' : 'safe'
    case 'perclos':     return v > 0.30 ? 'critical' : v > 0.15 ? 'warning' : 'safe'
    case 'yawn_count':  return v > 10   ? 'critical' : v > 5    ? 'warning' : 'safe'
    case 'face_quality':return v < 50   ? 'critical' : v < 70   ? 'warning' : 'safe'
    case 'blur_score':  return v < 40   ? 'critical' : v < 60   ? 'warning' : 'safe'
    case 'brightness':  return v < 50 || v > 220 ? 'warning' : 'safe'
    default:            return 'neutral'
  }
}

const STATUS_COLORS = {
  safe:     { text: '#00FF87', bar: '#00FF87', glow: 'rgba(0,255,135,0.3)',   label: 'OK'   },
  warning:  { text: '#F97316', bar: '#F97316', glow: 'rgba(249,115,22,0.3)',  label: 'WARN' },
  critical: { text: '#EF4444', bar: '#EF4444', glow: 'rgba(239,68,68,0.3)',   label: 'CRIT' },
  neutral:  { text: '#8BAABF', bar: '#00D4FF', glow: 'rgba(0,212,255,0.15)',  label: ''     },
}

export default function MetricCard({ label, value, unit = '', metricKey = '', icon: Icon, barMax = 100, index = 0 }) {
  const numericVal = parseFloat(value) || 0
  const animated = useAnimatedNumber(numericVal, unit === '' ? 0 : 3)
  const status = getMetricStatus(metricKey, numericVal)
  const cfg = STATUS_COLORS[status]
  const barPct = Math.min(100, Math.abs(numericVal) / barMax * 100)

  // Format display value
  const displayVal = Number.isInteger(numericVal) && unit !== '%'
    ? animated.toFixed(0)
    : animated.toFixed(unit === '%' ? 1 : (numericVal < 10 ? 3 : 1))

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03, duration: 0.35, ease: 'easeOut' }}
      className="glass-card p-3 flex flex-col gap-2 hover:border-cyan-500/25 transition-all duration-300 group relative overflow-hidden"
    >
      {/* Subtle top glow on hover */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500/0 to-transparent group-hover:via-cyan-500/30 transition-all duration-500" />

      <div className="flex items-start justify-between gap-1">
        <div className="flex items-center gap-1.5 min-w-0">
          {Icon && <Icon className="w-3 h-3 flex-shrink-0" style={{ color: cfg.text }} />}
          <span className="text-[10px] text-text-muted uppercase tracking-wider truncate font-medium">{label}</span>
        </div>
        {cfg.label && (
          <span className="text-[8px] font-bold tracking-widest px-1.5 py-0.5 rounded flex-shrink-0"
            style={{ color: cfg.text, background: `${cfg.glow}`, border: `1px solid ${cfg.text}33` }}>
            {cfg.label}
          </span>
        )}
      </div>

      <div className="flex items-baseline gap-1">
        <span
          className="metric-val text-xl font-bold tabular-nums leading-none"
          style={{ color: cfg.text, textShadow: `0 0 12px ${cfg.glow}` }}
        >
          {value == null ? '–––' : displayVal}
        </span>
        {unit && <span className="text-[10px] text-text-muted">{unit}</span>}
      </div>

      {/* Progress bar */}
      <div className="h-0.5 rounded-full bg-white/5 overflow-hidden">
        <motion.div
          className="h-full rounded-full"
          style={{ background: `linear-gradient(90deg, ${cfg.bar}88, ${cfg.bar})` }}
          animate={{ width: `${barPct}%` }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
        />
      </div>
    </motion.div>
  )
}
