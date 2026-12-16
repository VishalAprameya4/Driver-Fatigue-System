import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react'

export default function RecoveryBanner({ recovery, onAcknowledge }) {
  if (!recovery || !recovery.intervention_latched) return null

  const pct = Math.min(100, Math.max(0, recovery.progress_pct || 0))
  const ready = Boolean(recovery.can_acknowledge)

  return (
    <div
      className={`panel recovery-panel flex flex-wrap items-center justify-between gap-3 ${ready ? 'is-ready' : ''}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`p-2 rounded-lg ${
            ready ? 'bg-emerald-500/15' : 'bg-amber-500/15'
          }`}
        >
          {ready ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>
        <div>
          <div className="text-sm font-display font-bold">
            Driver response verification
          </div>
          <div className="text-xs recovery-copy mt-0.5">{recovery.message}</div>
        </div>
      </div>

      {/* Sustained Alertness Progress Bar */}
      <div className="flex-1 min-w-[min(100%,220px)] max-w-md">
        <div className="flex flex-wrap justify-between gap-x-2 text-xs mb-1">
          <span className="recovery-copy">Sustained alertness</span>
          <span className="metric-val font-semibold">
            {(recovery.sustained_alert_s ?? 0).toFixed(1)}s / {(recovery.required_alert_s ?? 4).toFixed(1)}s ({pct.toFixed(0)}%)
          </span>
        </div>
        <div className="h-2 rounded-full recovery-track overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-150"
            style={{
              width: `${pct}%`,
              background: ready
                ? '#16826a'
                : '#b67a1a',
            }}
          />
        </div>
      </div>

      {/* Explicit Acknowledgement Gate */}
      <button
        disabled={!ready}
        onClick={onAcknowledge}
        type="button"
        className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors ${
          ready
            ? 'bg-emerald-700 text-white hover:bg-emerald-800'
            : 'bg-white/60 text-slate-600 border border-slate-300 cursor-not-allowed'
        }`}
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>Resume Manual Control</span>
      </button>
    </div>
  )
}
