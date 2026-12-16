import { motion } from 'framer-motion'
import { Clock } from 'lucide-react'

const TYPE_STYLES = {
  INFO:       { dot: 'tl-info',       text: '#00D4FF', bg: 'rgba(0,212,255,0.06)',  border: 'rgba(0,212,255,0.15)' },
  SUSPICIOUS: { dot: 'tl-suspicious', text: '#F59E0B', bg: 'rgba(245,158,11,0.06)', border: 'rgba(245,158,11,0.15)' },
  WARNING:    { dot: 'tl-warning',    text: '#F97316', bg: 'rgba(249,115,22,0.06)',  border: 'rgba(249,115,22,0.15)' },
  CRITICAL:   { dot: 'tl-critical',   text: '#EF4444', bg: 'rgba(239,68,68,0.08)',   border: 'rgba(239,68,68,0.2)'  },
}

export default function EventTimeline({ timeline = [] }) {
  if (!timeline || timeline.length === 0) return (
    <div className="glass-card p-5 flex items-center justify-center">
      <span className="text-text-muted text-sm">No events recorded</span>
    </div>
  )

  const reversed = [...timeline].reverse()

  return (
    <div className="glass-card p-5">
      <div className="flex items-center gap-2 mb-5">
        <Clock className="w-4 h-4 text-cyan-400" />
        <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Event Timeline</h2>
        <div className="h-px flex-1 bg-gradient-to-r from-cyan-500/20 to-transparent" />
        <span className="text-[10px] text-text-muted metric-val">{timeline.length} events</span>
      </div>

      <div className="relative">
        {/* Vertical line */}
        <div className="absolute left-[7px] top-0 bottom-0 w-px bg-gradient-to-b from-cyan-500/30 via-cyan-500/10 to-transparent" />

        <div className="space-y-3 overflow-y-auto" style={{ maxHeight: '180px' }}>
          {reversed.map((event, i) => {
            const type = event.state || 'INFO'
            const cfg = TYPE_STYLES[type] || TYPE_STYLES.INFO
            
            const timeStr = event.timestamp
              ? new Date(event.timestamp * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
              : '--:--:--'
              
            const eventText = event.factors ? event.factors.join(', ') : 'Event recorded'

            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.04, duration: 0.3 }}
                className="flex items-start gap-4 relative pl-1"
              >
                {/* Dot */}
                <div className={`w-3.5 h-3.5 rounded-full flex-shrink-0 mt-0.5 ${cfg.dot}`} />

                {/* Content */}
                <div
                  className="flex-1 flex items-start justify-between gap-2 px-3 py-2 rounded-lg border text-xs"
                  style={{ background: cfg.bg, borderColor: cfg.border }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="text-[9px] font-bold tracking-widest uppercase flex-shrink-0 px-1.5 py-0.5 rounded"
                      style={{ color: cfg.text, background: `${cfg.border}` }}
                    >
                      {type}
                    </span>
                    <span className="text-text-secondary truncate">{eventText}</span>
                  </div>
                  <span className="metric-val text-[10px] text-text-muted flex-shrink-0">{timeStr}</span>
                </div>
              </motion.div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
