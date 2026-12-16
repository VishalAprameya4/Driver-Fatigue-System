import { Brain } from 'lucide-react'

export default function DecisionExplainer({ factors = [] }) {
  return (
    <div className="glass-card p-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">
            Fusion Decision Factors
          </h3>
        </div>
        <span className="text-[10px] text-text-muted metric-val">WEIGHTED CONTRIBUTION</span>
      </div>

      {!factors || factors.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
          Waiting for active driver telemetry...
        </div>
      ) : (
        <div className="space-y-2.5 overflow-y-auto">
          {factors.slice(0, 6).map((f, idx) => {
            const contrib = Number(f.contribution || 0)
            const weightPct = Math.round((Number(f.weight || 0)) * 100)
            const barColor =
              contrib >= 18 ? '#EF4444' : contrib >= 10 ? '#F97316' : contrib >= 4 ? '#F59E0B' : '#00D4FF'

            return (
              <div key={`${f.factor}-${idx}`} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-text-primary">
                    {f.factor} <span className="text-[10px] text-text-muted">({weightPct}% wt)</span>
                  </span>
                  <span className="metric-val text-[11px]" style={{ color: barColor }}>
                    +{contrib.toFixed(1)} pts · {f.detail}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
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
    </div>
  )
}
