import { AlertOctagon, Bell, CheckCircle2 } from 'lucide-react'

export default function AlertBanner({ alerts = [], driverState }) {
  if (!alerts || alerts.length === 0) {
    return (
      <div className="glass-card px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-safe" />
          <span className="text-xs font-semibold tracking-wider uppercase text-safe">
            System Nominal — Closed-Loop Safety Active
          </span>
        </div>
        <span className="text-[11px] text-text-muted metric-val">STATE: {driverState || 'SAFE'}</span>
      </div>
    )
  }

  return (
    <div className="glass-card px-4 py-2.5 border-amber-500/30 bg-amber-500/[0.06] flex items-center gap-3 overflow-x-auto">
      <div className="flex items-center gap-1.5 text-amber-300 flex-shrink-0">
        <Bell className="w-4 h-4 animate-pulse" />
        <span className="text-[10px] font-bold uppercase tracking-widest">Active Advisories</span>
      </div>
      <div className="flex items-center gap-2 overflow-x-auto">
        {alerts.map((msg, i) => {
          const isCrit = msg.startsWith('CRITICAL') || msg.startsWith('DEGRADED')
          return (
            <span
              key={i}
              className={`px-3 py-1 rounded-lg border text-xs whitespace-nowrap flex items-center gap-1.5 ${
                isCrit
                  ? 'bg-red-500/15 border-red-400/40 text-red-200 font-semibold'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
              }`}
            >
              {isCrit && <AlertOctagon className="w-3.5 h-3.5 text-red-400" />}
              {msg}
            </span>
          )
        })}
      </div>
    </div>
  )
}
