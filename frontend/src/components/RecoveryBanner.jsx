import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react'

export default function RecoveryBanner({ recovery, onAcknowledge }) {
  if (!recovery || !recovery.intervention_latched) return null

  const pct = Math.min(100, Math.max(0, recovery.progress_pct || 0))
  const ready = Boolean(recovery.can_acknowledge)

  return (
    <div
      className={`glass-card px-4 py-3 border flex flex-wrap items-center justify-between gap-4 ${
        ready ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-amber-400/45 bg-amber-500/10'
      }`}
    >
      <div className="flex items-center gap-3 min-w-[260px]">
        <div
          className={`p-2 rounded-lg ${
            ready ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
          }`}
        >
          {ready ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>
        <div>
          <div className="text-xs font-display font-bold tracking-wider uppercase text-text-primary">
            Closed-Loop Driver Response Verification
          </div>
          <div className="text-xs text-text-secondary mt-0.5">{recovery.message}</div>
        </div>
      </div>

      {/* Sustained Alertness Progress Bar */}
      <div className="flex-1 min-w-[220px] max-w-md">
        <div className="flex justify-between text-[11px] metric-val mb-1">
          <span className="text-text-secondary">Sustained Alertness Check</span>
          <span className={ready ? 'text-safe font-bold' : 'text-amber-300'}>
            {(recovery.sustained_alert_s ?? 0).toFixed(1)}s / {(recovery.required_alert_s ?? 4).toFixed(1)}s ({pct.toFixed(0)}%)
          </span>
        </div>
        <div className="h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-150"
            style={{
              width: `${pct}%`,
              background: ready
                ? 'linear-gradient(90deg, #00FF87, #00D4FF)'
                : 'linear-gradient(90deg, #F59E0B, #F97316)',
            }}
          />
        </div>
      </div>

      {/* Explicit Acknowledgement Gate */}
      <button
        disabled={!ready}
        onClick={onAcknowledge}
        className={`px-4 py-2 rounded-xl text-xs font-display font-bold tracking-wider flex items-center gap-2 transition-all ${
          ready
            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25 cursor-pointer'
            : 'bg-white/5 text-text-muted border border-white/10 cursor-not-allowed'
        }`}
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>Resume Manual Control</span>
      </button>
    </div>
  )
}
