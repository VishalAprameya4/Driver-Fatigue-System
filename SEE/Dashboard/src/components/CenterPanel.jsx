import { motion, AnimatePresence } from 'framer-motion'
import { CheckCircle, AlertTriangle, Clock, OctagonX, ChevronRight } from 'lucide-react'
import FatigueGauge from './FatigueGauge'

const STATE_META = {
  SAFE: {
    color:   '#00FF87',
    border:  'rgba(0,255,135,0.3)',
    bg:      'rgba(0,255,135,0.05)',
    icon:    CheckCircle,
    rec:     'Continue Driving',
    recSub:  'Driver alertness within safe limits.',
    badgeClass: 'state-safe',
  },
  SUSPICIOUS: {
    color:   '#F59E0B',
    border:  'rgba(245,158,11,0.3)',
    bg:      'rgba(245,158,11,0.05)',
    icon:    AlertTriangle,
    rec:     'Fatigue Increasing',
    recSub:  'Monitor closely — fatigue indicators rising.',
    badgeClass: 'state-suspicious',
  },
  WARNING: {
    color:   '#F97316',
    border:  'rgba(249,115,22,0.35)',
    bg:      'rgba(249,115,22,0.06)',
    icon:    Clock,
    rec:     'Take a Break Soon',
    recSub:  'Plan a rest stop within the next 20 minutes.',
    badgeClass: 'state-warning',
  },
  CRITICAL: {
    color:   '#EF4444',
    border:  'rgba(239,68,68,0.5)',
    bg:      'rgba(239,68,68,0.08)',
    icon:    OctagonX,
    rec:     'STOP VEHICLE IMMEDIATELY',
    recSub:  'Critical fatigue detected — pull over safely now.',
    badgeClass: 'state-critical',
  },
}

export default function CenterPanel({ data }) {
  const state = data?.driver_state || 'SAFE'
  const score = data?.fatigue_score ?? 0
  const meta  = STATE_META[state] || STATE_META.SAFE
  const Icon  = meta.icon
  const isCritical = state === 'CRITICAL'

  return (
    <div className="flex flex-col items-center gap-4 h-full">

      {/* ── Gauge Card ───────────────────────────────── */}
      <div className="glass-card-bright corner-bracket p-6 w-full flex flex-col items-center relative overflow-hidden">
        {/* Top label */}
        <div className="flex items-center gap-2 mb-2">
          <div className="h-px w-8 bg-gradient-to-r from-transparent to-cyan-500/40" />
          <span className="text-[10px] tracking-widest uppercase text-cyan-400/70 font-semibold">Fatigue Index</span>
          <div className="h-px w-8 bg-gradient-to-l from-transparent to-cyan-500/40" />
        </div>

        <FatigueGauge score={score} />

        {/* Score zones legend */}
        <div className="flex items-center gap-3 mt-1 flex-wrap justify-center">
          {[
            { label: 'Safe',       color: '#00FF87', range: '0–24'   },
            { label: 'Suspicious', color: '#F59E0B', range: '25–49'  },
            { label: 'Warning',    color: '#F97316', range: '50–74'  },
            { label: 'Critical',   color: '#EF4444', range: '75–100' },
          ].map(z => (
            <div key={z.label} className="flex items-center gap-1">
              <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: z.color, boxShadow: `0 0 4px ${z.color}` }} />
              <span className="text-[9px] text-text-muted tracking-wide">{z.label} <span className="text-text-muted/50">{z.range}</span></span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Driver State Chip ────────────────────────── */}
      <AnimatePresence mode="wait">
        <motion.div
          key={state}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
          className={`w-full flex items-center justify-center gap-3 py-3 px-5 rounded-xl border font-display text-sm font-bold tracking-widest uppercase ${meta.badgeClass} ${isCritical ? 'critical-pulse' : ''}`}
          style={{ borderColor: meta.border, background: meta.bg }}
        >
          <div
            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
            style={{ background: meta.color, boxShadow: `0 0 8px ${meta.color}`, animation: isCritical ? 'pulse 0.6s infinite' : 'pulse 2s infinite' }}
          />
          <Icon className="w-4 h-4 flex-shrink-0" style={{ color: meta.color }} />
          <span style={{ color: meta.color }}>{state}</span>
        </motion.div>
      </AnimatePresence>

      {/* ── Recommendation Card ──────────────────────── */}
      <AnimatePresence mode="wait">
        <motion.div
          key={state + '_rec'}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="glass-card w-full p-5 relative overflow-hidden"
          style={{ borderColor: meta.border }}
        >
          {/* Glow bar at top */}
          <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-xl"
            style={{ background: `linear-gradient(90deg, transparent, ${meta.color}88, transparent)` }} />

          <div className="flex items-start gap-4">
            <div className="flex-shrink-0 p-2.5 rounded-lg" style={{ background: meta.bg, border: `1px solid ${meta.border}` }}>
              <Icon className="w-5 h-5" style={{ color: meta.color }} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] tracking-widest uppercase text-text-muted mb-1.5 font-semibold">Recommendation</div>
              <div
                className={`font-display font-bold text-base leading-tight tracking-wide ${isCritical ? 'animate-pulse' : ''}`}
                style={{ color: meta.color }}
              >
                {meta.rec}
              </div>
              <p className="text-text-secondary text-xs mt-1.5 leading-relaxed">{meta.recSub}</p>
            </div>
            <ChevronRight className="w-4 h-4 text-text-muted flex-shrink-0 mt-1" />
          </div>
        </motion.div>
      </AnimatePresence>

      {/* ── Questionnaire Score ──────────────────────── */}
      {data?.Questionnaire && (
        <div className="glass-card w-full p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] tracking-widest uppercase text-text-muted mb-1">Karolinska / KSS Score</div>
              <div className="text-text-secondary text-sm">{data.Questionnaire}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
