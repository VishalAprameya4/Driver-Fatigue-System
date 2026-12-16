import { AlertOctagon, Bell, CheckCircle2 } from 'lucide-react'

export default function AlertBanner({ alerts = [] }) {
  if (!alerts || alerts.length === 0) {
    return (
      <div className="advisory advisory-clear">
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>No active advisories</span>
      </div>
    )
  }

  return (
    <div className="advisory advisory-active">
      <strong><Bell size={16} aria-hidden="true" /> Active advisories</strong>
      <ul>
        {alerts.map((msg, i) => {
          const isCrit = msg.startsWith('CRITICAL') || msg.startsWith('DEGRADED')
          return (
            <li key={i} className={isCrit ? 'advisory-critical' : undefined}>
              {isCrit && <AlertOctagon size={15} aria-hidden="true" />}
              {msg}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
