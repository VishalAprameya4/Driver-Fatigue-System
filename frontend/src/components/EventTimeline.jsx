const LEVEL_STYLES = {
  INFO:     { color: '#365cc9', bg: 'rgba(0,212,255,0.08)', border: 'rgba(0,212,255,0.2)' },
  CAUTION:  { color: '#93610c', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)' },
  WARNING:  { color: '#a9411b', bg: 'rgba(249,115,22,0.10)', border: 'rgba(249,115,22,0.3)' },
  CRITICAL: { color: '#b52d40', bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.35)' },
}

export default function EventTimeline({ timeline = [] }) {
  const reversed = [...timeline].reverse()

  return (
    <section className="panel data-panel events-panel" aria-labelledby="event-title">
      <header className="data-heading">
        <h3 id="event-title">Black-box event log</h3>
        <span className="metric-val">{timeline.length} events</span>
      </header>

      {reversed.length === 0 ? (
        <div className="data-empty">
          No trip events logged yet
        </div>
      ) : (
        <div className="event-list">
          {reversed.map((ev, i) => {
            const st = LEVEL_STYLES[ev.type] || LEVEL_STYLES.INFO
            return (
              <div
                key={`${ev.timestamp}-${i}`}
                className="event-row"
                style={{ borderLeftColor: st.border }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="event-tag"
                    style={{ color: st.color, background: st.bg }}
                  >
                    {ev.type || 'INFO'}
                  </span>
                  <span className="event-text">{ev.event}</span>
                </div>
                <span className="metric-val event-time">
                  {ev.time_str || '--:--:--'}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
