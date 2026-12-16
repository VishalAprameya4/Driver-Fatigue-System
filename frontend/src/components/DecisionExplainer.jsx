export default function DecisionExplainer({ factors = [] }) {
  return (
    <section className="panel data-panel decision-panel" aria-labelledby="decision-title">
      <header className="data-heading">
        <h3 id="decision-title">Decision factors</h3>
        <span>Weighted contribution</span>
      </header>

      {!factors || factors.length === 0 ? (
        <div className="data-empty">
          Waiting for active driver telemetry...
        </div>
      ) : (
        <div className="decision-factors">
          {factors.slice(0, 6).map((f, idx) => {
            const contrib = Number(f.contribution || 0)
            const weightPct = Math.round((Number(f.weight || 0)) * 100)
            const barColor =
              contrib >= 18 ? '#b52d40' : contrib >= 10 ? '#a9411b' : contrib >= 4 ? '#93610c' : '#365cc9'

            return (
              <div key={`${f.factor}-${idx}`} className="space-y-1">
                <div className="factor-row">
                  <span className="factor-name">
                    {f.factor} <span className="factor-weight">({weightPct}% wt)</span>
                  </span>
                  <span className="metric-val factor-detail" style={{ color: barColor }}>
                    +{contrib.toFixed(1)} pts · {f.detail}
                  </span>
                </div>
                <div className="metric-track">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, (contrib / Math.max(1, weightPct)) * 100)}%`,
                      background: barColor,
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
