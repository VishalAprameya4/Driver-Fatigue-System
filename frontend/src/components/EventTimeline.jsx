import { Clock } from 'lucide-react'

const LEVEL_STYLES = {
  INFO:     { color: '#00D4FF', bg: 'rgba(0,212,255,0.08)', border: 'rgba(0,212,255,0.2)' },
  CAUTION:  { color: '#F59E0B', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)' },
  WARNING:  { color: '#F97316', bg: 'rgba(249,115,22,0.10)', border: 'rgba(249,115,22,0.3)' },
  CRITICAL: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.35)' },
}

export default function EventTimeline({ timeline = [] }) {
  const reversed = [...timeline].reverse()

  return (
    <div className="glass-card p-4 flex flex-col h-full" style={{ minHeight: '230px', maxHeight: '280px' }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
            Black-Box Event Log
          </h3>
        </div>
        <span className="text-[10px] metric-val text-text-muted">{timeline.length} events</span>
      </div>

      {reversed.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
          No trip events logged yet
        </div>
      ) : (
        <div className="space-y-2 overflow-y-auto pr-1 flex-1">
          {reversed.map((ev, i) => {
            const st = LEVEL_STYLES[ev.type] || LEVEL_STYLES.INFO
            return (
              <div
                key={`${ev.timestamp}-${i}`}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs"
                style={{ background: st.bg, borderColor: st.border }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase flex-shrink-0"
                    style={{ color: st.color, background: `${st.color}22` }}
                  >
                    {ev.type || 'INFO'}
                  </span>
                  <span className="text-text-primary truncate">{ev.event}</span>
                </div>
                <span className="metric-val text-[10px] text-text-muted flex-shrink-0">
                  {ev.time_str || '--:--:--'}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
